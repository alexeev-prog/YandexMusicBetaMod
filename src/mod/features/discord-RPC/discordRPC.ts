import { getTrackMeta, getProgress, isPlaying } from "~/mod/features/utils/player";
import * as Sentry from "@sentry/react";

let isRpcEnabled = true;
let showModButton = true;
let lastLoggedError = "";
let lastLoggedAt = 0;

function logPlayerError(message: string, error: string) {
  const now = Date.now();
  if (lastLoggedError === error && now - lastLoggedAt < 15_000) return;
  lastLoggedError = error;
  lastLoggedAt = now;

  if (error === "upgrade_promocode") return;

  console.warn(`[DiscordRPC] ${message}:`, error);
  Sentry.captureException(message, { extra: { error } });
}

// Функция для получения состояния плеера из окна приложения. Её вызывает main процесс - src\mod\main.js
window.__getPlayerState = () => {
  const trackMetaRequest = getTrackMeta();
  const playbackRequest = getProgress();
  const isPlayingRequest = isPlaying();

  if (trackMetaRequest.isErr()) {
    logPlayerError("Error getting track meta", trackMetaRequest.error);
    return { enabled: isRpcEnabled, showModButton, data: null };
  }

  if (playbackRequest.isErr()) {
    logPlayerError("Error getting player progress", playbackRequest.error);
    return { enabled: isRpcEnabled, showModButton, data: null };
  }

  if (isPlayingRequest.isErr()) {
    logPlayerError("Error getting isPlaying", isPlayingRequest.error);
    return { enabled: isRpcEnabled, showModButton, data: null };
  }

  return {
    enabled: isRpcEnabled,
    showModButton,
    data: {
      trackMeta: trackMetaRequest.value,
      playback: playbackRequest.value,
      isPlaying: isPlayingRequest.value,
    },
  };
};

window.yandexMusicMod.onStorageChanged((key: string, value: any) => {
  if (key === "discordRPC/enabled") isRpcEnabled = value !== false;
  if (key === "discordRPC/showModButton") showModButton = value !== false;
});

(async () => {
  isRpcEnabled = (await window.yandexMusicMod.getStorageValue("discordRPC/enabled")) !== false;
  showModButton = (await window.yandexMusicMod.getStorageValue("discordRPC/showModButton")) !== false;
})();
