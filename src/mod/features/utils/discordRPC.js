const { BrowserWindow } = require("electron");
const { Client } = require("@xhayper/discord-rpc");

const CLIENT_ID = "1283109459463377011";
const REPO_URL = "https://github.com/alexeev-prog/YandexMusicBetaMod";
const POLL_INTERVAL_MS = 3_000;
const BASE_RECONNECT_DELAY_MS = 3_000;
const MAX_RECONNECT_DELAY_MS = 30_000;

let client = null;
let connecting = false;
let reconnectTimer = null;
let reconnectDelay = BASE_RECONNECT_DELAY_MS;
let lastActivityKey = null;
let isUpdating = false;

function scheduleReconnect() {
  if (reconnectTimer) return;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    initRpc();
  }, reconnectDelay);
  reconnectDelay = Math.min(reconnectDelay * 2, MAX_RECONNECT_DELAY_MS);
}

function resetClient(instance) {
  if (client !== instance) return;
  client = null;
  lastActivityKey = null;
  try {
    instance?.destroy?.();
  } catch {
    // ignore
  }
  scheduleReconnect();
}

function initRpc() {
  if (connecting || (client && client.user)) return;
  connecting = true;

  try {
    const nextClient = new Client({ clientId: CLIENT_ID });
    client = nextClient;

    nextClient.on("ready", () => {
      console.log("[DISCORD RPC] Hooked!", nextClient.user?.username ?? "");
      connecting = false;
      reconnectDelay = BASE_RECONNECT_DELAY_MS;
      lastActivityKey = null;
    });

    nextClient.on("disconnected", () => {
      console.log("[DISCORD RPC] Disconnected");
      connecting = false;
      resetClient(nextClient);
    });

    nextClient.on("close", () => {
      console.log("[DISCORD RPC] Closed");
      connecting = false;
      resetClient(nextClient);
    });

    nextClient.on("error", (error) => {
      console.warn("[DISCORD RPC] Error:", error && error.message ? error.message : error);
      connecting = false;
      if (!nextClient.user) resetClient(nextClient);
    });

    Promise.resolve(nextClient.login()).catch((error) => {
      console.warn("[DISCORD RPC] Login failed:", error && error.message ? error.message : error);
      connecting = false;
      resetClient(nextClient);
    });
  } catch (error) {
    console.warn("[DISCORD RPC] Initialization failed:", error);
    connecting = false;
    scheduleReconnect();
  }
}

function getMainWindow() {
  const windows = BrowserWindow.getAllWindows().filter((window) => window && !window.isDestroyed());
  const focused = BrowserWindow.getFocusedWindow();
  if (focused && windows.includes(focused)) return focused;
  return windows.find((window) => window.isVisible()) ?? windows[0] ?? null;
}

async function getAppPlayerState() {
  const window = getMainWindow();
  if (!window) return null;

  try {
    return await window.webContents.executeJavaScript(
      "typeof window.__getPlayerState === 'function' ? window.__getPlayerState() : null",
      true,
    );
  } catch (error) {
    console.warn("[DISCORD RPC] Failed to read player state:", error && error.message ? error.message : error);
    return null;
  }
}

function normalizeCoverUrl(coverUri, size) {
  if (typeof coverUri !== "string" || coverUri.trim().length === 0) return undefined;
  let url = coverUri.trim();
  if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
  return url.replaceAll("%%", size);
}

function formatTrackTitle(meta) {
  const title = String(meta.title ?? "").trim();
  const version = String(meta.version ?? meta.versionTitle ?? "").trim();
  if (version && !title.toLowerCase().includes(version.toLowerCase())) return `${title} (${version})`;
  return title;
}

function formatArtists(meta) {
  if (!Array.isArray(meta.artists)) return "";
  return meta.artists
    .map((artist) => (typeof artist === "string" ? artist : artist && artist.name))
    .filter(Boolean)
    .join(", ");
}

async function clearActivity() {
  if (!client || !client.user) return;
  if (lastActivityKey === "cleared") return;
  try {
    await client.user.clearActivity();
    lastActivityKey = "cleared";
  } catch (error) {
    console.warn("[DISCORD RPC] Failed to clear activity:", error && error.message ? error.message : error);
  }
}

async function updateActivity() {
  if (isUpdating || !client || !client.user) return;
  isUpdating = true;

  try {
    const playerState = await getAppPlayerState();
    if (!playerState || !playerState.enabled || !playerState.data) {
      await clearActivity();
      return;
    }

    const { trackMeta, playback, isPlaying } = playerState.data;
    if (!trackMeta || trackMeta.id === undefined || trackMeta.id === null) {
      await clearActivity();
      return;
    }

    const position = Number(playback && playback.position) || 0;
    const duration = Number(playback && playback.duration) || 0;
    const playing = Boolean(isPlaying);
    const title = formatTrackTitle(trackMeta);
    const artists = formatArtists(trackMeta);
    const coverUrl = normalizeCoverUrl(trackMeta.coverUri, "300x300");
    const showModButton = Boolean(playerState.showModButton);
    const timeBucket = Math.floor(position / 15);

    const activityKey = [
      trackMeta.id,
      trackMeta.title,
      trackMeta.version || "",
      playing,
      showModButton,
      timeBucket,
    ].join("|");

    if (activityKey === lastActivityKey) return;

    const buttons = [
      {
        label: "Открыть в Яндекс Музыке",
        url: `https://music.yandex.ru/track/${trackMeta.id}`,
      },
    ];

    if (showModButton) {
      buttons.push({
        label: "Yandex Music Mod",
        url: REPO_URL,
      });
    }

    const activity = {
      type: 2,
      details: title || "Яндекс Музыка",
      state: playing ? artists : `${artists}${artists ? " • " : ""}Пауза`,
      largeImageKey: coverUrl,
      largeImageText: [artists, title].filter(Boolean).join(" — "),
      buttons,
      instance: false,
    };

    if (playing) {
      const now = Date.now();
      activity.startTimestamp = Math.round(now - position * 1000);
      if (duration > 0) {
        activity.endTimestamp = Math.round(now + Math.max(0, duration - position) * 1000);
      }
    }

    await client.user.setActivity(activity);
    lastActivityKey = activityKey;
  } catch (error) {
    console.warn("[DISCORD RPC] Failed to update activity:", error && error.message ? error.message : error);
  } finally {
    isUpdating = false;
  }
}

initRpc();
setInterval(() => {
  updateActivity();
}, POLL_INTERVAL_MS);
