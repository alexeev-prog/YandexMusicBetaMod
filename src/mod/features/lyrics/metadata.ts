import { getSettings } from "./settings";
import { isTrackLike, readTrackInfo, rememberTrack } from "./track-cache";

const MAX_DEPTH = 64;
const MAX_NODES = 50_000;

interface PatchTarget {
  track: Record<string, unknown>;
  info: ReturnType<typeof readTrackInfo>;
}

interface VisitState {
  preferSynced: boolean;
  unlockNonMusic: boolean;
  visited: WeakSet<object>;
  nodes: number;
  aborted: boolean;
  targets: PatchTarget[];
  patched: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function visit(value: unknown, depth: number, state: VisitState): void {
  if (state.aborted) return;
  state.nodes += 1;

  if (state.nodes > MAX_NODES) {
    state.aborted = true;
    console.warn(`[Lyrics] Response is too large, metadata patching skipped (${MAX_NODES} nodes)`);
    return;
  }

  if (depth > MAX_DEPTH) {
    state.aborted = true;
    console.warn(`[Lyrics] Response is too deep, metadata patching skipped (${MAX_DEPTH} levels)`);
    return;
  }

  try {
    if (Array.isArray(value)) {
      if (state.visited.has(value)) return;
      state.visited.add(value);
      for (const item of value) visit(item, depth + 1, state);
      return;
    }

    if (!isRecord(value)) return;
    if (state.visited.has(value)) return;
    state.visited.add(value);

    if (isTrackLike(value)) {
      const info = readTrackInfo(value);
      if (info) state.targets.push({ track: value, info });
    }

    for (const child of Object.values(value)) {
      visit(child, depth + 1, state);
    }
  } catch (error) {
    state.aborted = true;
    console.error("[Lyrics] Failed to traverse track metadata:", error);
  }
}

export function patchTracksInResponse(data: unknown): unknown {
  let state: VisitState | null = null;
  try {
    const settings = getSettings();
    if (!settings.enabled) return data;

    state = {
      preferSynced: settings.preferSynced,
      unlockNonMusic: settings.unlockNonMusic,
      visited: new WeakSet<object>(),
      nodes: 0,
      aborted: false,
      targets: [],
      patched: false,
    };

    visit(data, 0, state);
    if (state.aborted) return data;

    for (const { track, info } of state.targets) {
      if (!info) continue;
      try {
        rememberTrack(info);
        if (!state.unlockNonMusic && !info.isMusic) continue;

        const lyricsInfo = isRecord(track.lyricsInfo) ? track.lyricsInfo : {};
        track.lyricsInfo = {
          ...lyricsInfo,
          hasAvailableTextLyrics: true,
          hasAvailableSyncLyrics: state.preferSynced,
        };
        track.lyricsAvailable = true;
        track.lyricsAvailability = state.preferSynced ? "SYNC" : "TEXT";
        track.hasLyrics = true;
        track.hasSyncLyrics = true;
        state.patched = true;
      } catch (error) {
        console.error("[Lyrics] Failed to patch track:", error);
      }
    }
  } catch (error) {
    console.error("[Lyrics] Failed to patch track metadata:", error);
  }

  if (!state?.patched) return data;
  if (Array.isArray(data)) return [...data];
  if (isRecord(data)) return { ...data };
  return data;
}
