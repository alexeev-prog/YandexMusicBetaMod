import {
  searchFirstProperty,
  searchFirstPropertyInSubtree,
  searchPropertyInSubtree,
} from "./react-fiber-search.js";
import { err, ok, Result } from "neverthrow";
import * as Sentry from "@sentry/react";

const PLAYER_SELECTORS = [
  'section[data-test-id="PLAYERBAR_DESKTOP"]',
  '[data-test-id="PLAYERBAR_DESKTOP"]',
  '[data-test-id="MOBILE_PLAYERBAR"]',
];

const PLAY_BUTTON_SELECTOR = 'button[data-test-id="PLAY_BUTTON"]';
const PAUSE_BUTTON_SELECTOR = 'button[data-test-id="PAUSE_BUTTON"]';

let hasAdsInPlayer = false;

function getPlayerElement(): Element | null {
  for (const selector of PLAYER_SELECTORS) {
    const element = document.querySelector(selector);
    if (element) return element;
  }
  return null;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export function isPlaying(): Result<boolean, string> {
  const player = getPlayerElement();
  if (!player) {
    return err("Player element not found in DOM");
  }

  const playButton = player.querySelector(PLAY_BUTTON_SELECTOR) ?? document.querySelector(PLAY_BUTTON_SELECTOR);
  const pauseButton = player.querySelector(PAUSE_BUTTON_SELECTOR) ?? document.querySelector(PAUSE_BUTTON_SELECTOR);

  if (pauseButton || playButton) {
    return ok(Boolean(pauseButton));
  }

  const props =
    searchFirstPropertyInSubtree(player, ["isPlaying", "playing"]) ??
    searchFirstProperty(player, ["isPlaying", "playing"]);
  if (props && typeof props.isPlaying === "boolean") return ok(props.isPlaying);
  if (props && typeof props.playing === "boolean") return ok(props.playing);

  return err("Player state not found in DOM");
}

export function getProgress(): Result<{ duration: number; progress: number; position: number }, string> {
  const player = getPlayerElement();
  if (!player) {
    return err("Player element not found in DOM");
  }

  const props =
    searchFirstPropertyInSubtree(player, [
      "timecodeClassName",
      "currentTimecodeClassName",
      "shouldHoldTimecode",
    ]) ??
    searchPropertyInSubtree(player, "duration") ??
    searchFirstProperty(player, ["timecodeClassName", "currentTimecodeClassName", "shouldHoldTimecode"]);

  if (!props) {
    return err("Player progress props not found");
  }

  let { duration, position, progress } = props;

  if (!isFiniteNumber(duration) || !isFiniteNumber(position)) {
    return err("Player progress values are missing");
  }

  if (!isFiniteNumber(progress)) {
    progress = duration > 0 ? (position / duration) * 100 : 0;
  }

  return ok({
    duration: Math.max(0, duration),
    progress: Math.max(0, Math.min(100, progress)),
    position: Math.max(0, position),
  });
}

function normalizeArtists(meta: any): Array<{ id: string; name: string }> {
  if (!Array.isArray(meta?.artists)) return [];

  return meta.artists
    .map((artist: any) => {
      if (typeof artist === "string") return { id: "", name: artist };
      if (!artist || typeof artist !== "object") return null;
      const name = artist.name ?? artist.artist?.name;
      if (typeof name !== "string" || name.trim().length === 0) return null;
      return {
        id: String(artist.id ?? artist.artist?.id ?? ""),
        name,
      };
    })
    .filter((artist: any): artist is { id: string; name: string } => artist !== null);
}

function normalizeAlbums(meta: any): any[] {
  if (!Array.isArray(meta?.albums)) return [];

  return meta.albums
    .filter((album: any) => album && typeof album === "object")
    .map((album: any) => ({
      ...album,
      id: album.id,
      title: String(album.title ?? ""),
      genre: album.genre,
      year: album.year,
      releaseDate: album.releaseDate,
      trackPosition: album.trackPosition,
      coverUri: album.coverUri ?? album.cover?.uri,
    }));
}

export function getTrackMeta(): Result<any, string> {
  const player = getPlayerElement();
  if (!player) {
    return err("Player element not found in DOM");
  }

  const props =
    searchFirstPropertyInSubtree(player, ["entityMeta", "currentTrack", "trackMeta"]) ??
    searchFirstProperty(player, ["entityMeta", "currentTrack", "trackMeta"]);
  if (!props) {
    return err("Player metadata props not found");
  }

  const meta = props.entityMeta ?? props.currentTrack ?? props.trackMeta;
  if (!meta) {
    return err("entityMeta not found");
  }

  if (meta.title === "Промокод Upgrade") {
    if (!hasAdsInPlayer) {
      console.warn("[getTrackMeta] Обнаружена реклама в плеере");
      Sentry.captureMessage("upgrade_promocode", { extra: { track: String(meta.id ?? "") } });
    }
    hasAdsInPlayer = true;
    return err("upgrade_promocode");
  }
  hasAdsInPlayer = false;

  const rawId = meta.id ?? meta.realId ?? meta.entityId;
  const title = meta.title;
  if ((typeof rawId !== "string" && typeof rawId !== "number") || typeof title !== "string") {
    return err("Invalid player metadata: missing id or title");
  }

  const artists = normalizeArtists(meta);
  const albums = normalizeAlbums(meta);
  const version = meta.version ?? meta.versionTitle;
  const coverUri = meta.coverUri ?? meta.cover?.uri ?? albums[0]?.coverUri;
  const durationMs = Number(meta.durationMs ?? meta.duration ?? 0);
  const available = meta.available ?? meta.isAvailable ?? true;

  return ok({
    id: String(rawId),
    realId: meta.realId !== undefined && meta.realId !== null ? String(meta.realId) : String(rawId),
    title,
    version: typeof version === "string" ? version : undefined,
    durationMs: Number.isFinite(durationMs) ? durationMs : 0,
    coverUri: typeof coverUri === "string" ? coverUri : undefined,
    artists,
    albums,
    albumId: meta.albumId ?? albums[0]?.id,
    type: meta.type ?? "music",
    genre: meta.genre ?? albums[0]?.genre,
    isAvailable: Boolean(available),
    available: Boolean(available),
    trackSource: meta.trackSource,
    lyricsInfo: meta.lyricsInfo,
  });
}
