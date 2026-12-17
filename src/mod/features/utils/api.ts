import axios from "axios";
import { ok, err, Result } from "neverthrow";

const API_BASE = "https://api.music.yandex.net";

const PLATFORM_SECRET_KEYS: Record<string, string> = {
  win32: "kzqU4XhfCaY6B6JTHODeq5",
  darwin: "uz0zSpaYCLmgk6C7YLdo5F",
  linux: "uVNvVMAvdrvjtwN0VlhEt2",
  web: "7tvSmFbyf5hJnIHhCimDDD",
};

const CLIENT_NAMES: Record<string, string> = {
  win32: "YandexMusicDesktopAppWindows",
  darwin: "YandexMusicDesktopAppMacOS",
  linux: "YandexMusicDesktopAppLinux",
  web: "YandexMusicWebNext",
};

const FULL_CODECS = ["flac", "aac", "he-aac", "mp3", "flac-mp4", "aac-mp4", "he-aac-mp4"];
const MP4_CODEC_MAP: Record<string, string> = {
  "aac-mp4": "mp4a.40.2",
  "he-aac-mp4": "mp4a.40.5",
  "flac-mp4": "flac",
};

export enum QualityEnum {
  LOSSLESS = "lossless",
  NQ = "nq",
  LQ = "lq",
}

export type DownloadFormat = "flac" | "mp3";

export interface DownloadInfo {
  urls?: string[];
  url?: string;
  key?: string;
  codec?: string;
  transport?: string;
  quality?: string;
  trackId?: string;
  bitrate?: number;
  targetFormat?: DownloadFormat;
  targetBitrate?: number;
  error?: string;
  [key: string]: unknown;
}

function getPlatform(): string {
  const desktopPlatform = (window as any).musicDesktop?.runtime?.platform;
  if (typeof desktopPlatform === "string" && desktopPlatform) return desktopPlatform;
  if (typeof window.yandexMusicMod?.platform === "string" && window.yandexMusicMod.platform) {
    return window.yandexMusicMod.platform;
  }

  const userAgent = navigator.userAgent || "";
  if (/mac/i.test(userAgent)) return "darwin";
  if (/linux/i.test(userAgent) && !/android/i.test(userAgent)) return "linux";
  return "win32";
}

export function getRuntimeInfo(): { platform: string; version: string } {
  const runtime = (window as any).musicDesktop?.runtime;
  const platform = getPlatform();
  const version =
    (typeof runtime?.version === "string" && runtime.version) ||
    (typeof (window as any).VERSION === "string" && (window as any).VERSION) ||
    "5.132.0";

  return { platform, version };
}

export function getClientHeader(): string {
  const { platform, version } = getRuntimeInfo();
  const clientName = CLIENT_NAMES[platform] ?? CLIENT_NAMES.win32!;
  return `${clientName}/${version}`;
}

export function getSecretKey(): string {
  const { platform } = getRuntimeInfo();
  return PLATFORM_SECRET_KEYS[platform] ?? PLATFORM_SECRET_KEYS.win32!;
}

function readCookie(name: string): string | null {
  try {
    const cookies = typeof document !== "undefined" && typeof document.cookie === "string" ? document.cookie : "";
    if (!cookies) return null;
    for (const part of cookies.split(";")) {
      const separator = part.indexOf("=");
      if (separator < 0) continue;
      const key = part.slice(0, separator).trim();
      if (key !== name) continue;
      let value = part.slice(separator + 1).trim();
      try {
        value = decodeURIComponent(value);
      } catch {
        return null;
      }
      return value;
    }
  } catch {
    // ignore
  }
  return null;
}

export function extractOAuthToken(raw: unknown): string | null {
  if (typeof raw !== "string") {
    if (raw && typeof raw === "object") {
      const record = raw as Record<string, unknown>;
      for (const key of ["value", "token", "accessToken", "access_token"]) {
        const candidate = record[key];
        if (candidate !== undefined && candidate !== null) {
          const token = extractOAuthToken(candidate);
          if (token) return token;
        }
      }
    }
    return null;
  }

  let value = raw.trim();
  if (!value) return null;

  if (value.startsWith("{") || value.startsWith("\"") || value.startsWith("'")) {
    try {
      const parsed = JSON.parse(value);
      return extractOAuthToken(parsed);
    } catch {
      // значение не JSON — обрабатываем как токен
    }
  }

  if (value.startsWith("OAuth ")) value = value.slice(6).trim();
  return value.length > 0 ? value : null;
}

export function getOAuthToken(): string | null {
  const sources: unknown[] = [];

  // В актуальных версиях клиента токен хранится в cookie-хранилище (V8),
  // в старых версиях — в localStorage.
  const cookieValue = readCookie("oauth");
  if (cookieValue) sources.push(cookieValue);
  if (cookieValue) {
    try {
      sources.push(decodeURIComponent(cookieValue));
    } catch {
      // ignore
    }
  }

  try {
    const rawLocalStorage = localStorage.getItem("oauth");
    if (rawLocalStorage) sources.push(rawLocalStorage);
  } catch {
    // ignore
  }

  for (const source of sources) {
    const token = extractOAuthToken(source);
    if (token) return `OAuth ${token}`;
  }

  return null;
}

function buildHeaders(skipAuth = false): Record<string, string> {
  const headers: Record<string, string> = {
    "X-Yandex-Music-Client": getClientHeader(),
    "X-Yandex-Music-Frontend": "new",
    "X-Yandex-Music-Without-Invocation-Info": "1",
    "Accept-Language": "ru",
  };

  const token = getOAuthToken();
  if (!skipAuth && token) {
    headers.Authorization = token;
  }

  return headers;
}

// HMAC sign function
export async function getSign(params: { secretKey: string; data: string }): Promise<Result<string, string>> {
  try {
    const { secretKey, data } = params;
    const encoder = new TextEncoder();
    const keyData = encoder.encode(secretKey);

    const cryptoKey = await crypto.subtle.importKey(
      "raw",
      keyData,
      { name: "HMAC", hash: { name: "SHA-256" } },
      true,
      ["sign", "verify"],
    );

    const messageData = encoder.encode(data);
    const signature = await crypto.subtle.sign("HMAC", cryptoKey, messageData);
    const base64Signature = btoa(String.fromCharCode(...new Uint8Array(signature))).slice(0, -1);

    return ok(base64Signature);
  } catch (error) {
    return err(`Failed to generate HMAC signature: ${error}`);
  }
}

function unwrapResult<T = any>(data: any): T {
  if (data && typeof data === "object" && !Array.isArray(data) && "result" in data) {
    return data.result as T;
  }
  return data as T;
}

function pickCodecCandidates(format: DownloadFormat, quality: QualityEnum): string[][] {
  const candidates: string[][] = [];

  if (format === "flac" || quality === QualityEnum.LOSSLESS) {
    candidates.push(["flac"], ["flac", "flac-mp4"], FULL_CODECS);
  } else {
    candidates.push(["mp3"], FULL_CODECS);
  }

  const unique = new Map<string, string[]>();
  for (const codecs of candidates) {
    unique.set(codecs.join(","), codecs);
  }
  return [...unique.values()];
}

function extractDownloadInfo(data: any): any | null {
  if (!data || typeof data !== "object") return null;
  if (data.downloadInfo && typeof data.downloadInfo === "object") return data.downloadInfo;
  const unwrapped = unwrapResult(data);
  if (unwrapped && typeof unwrapped === "object") {
    if (unwrapped.downloadInfo && typeof unwrapped.downloadInfo === "object") return unwrapped.downloadInfo;
    if ("urls" in unwrapped || "url" in unwrapped || "error" in unwrapped || "codec" in unwrapped) return unwrapped;
  }
  if ("urls" in data || "url" in data || "error" in data || "codec" in data) return data;
  return null;
}

function normalizeDownloadInfo(downloadInfo: any): DownloadInfo | null {
  if (!downloadInfo || typeof downloadInfo !== "object") return null;

  const urls = Array.isArray(downloadInfo.urls)
    ? downloadInfo.urls.filter((url: unknown): url is string => typeof url === "string" && url.length > 0)
    : [];
  if (typeof downloadInfo.url === "string" && downloadInfo.url.length > 0 && !urls.includes(downloadInfo.url)) {
    urls.unshift(downloadInfo.url);
  }
  if (urls.length === 0) return null;

  const normalized: DownloadInfo = { ...downloadInfo, urls, url: urls[0] };
  const codec = typeof normalized.codec === "string" ? normalized.codec : "";

  if (codec.includes("mp4")) {
    const codecParam = MP4_CODEC_MAP[codec];
    if (codecParam) {
      try {
        const streamUrl = new URL(normalized.url!);
        if (!streamUrl.searchParams.has("container")) streamUrl.searchParams.set("container", "mp4");
        if (!streamUrl.searchParams.has("codec")) streamUrl.searchParams.set("codec", codecParam);
        normalized.url = streamUrl.toString();
        normalized.urls = [normalized.url, ...urls.slice(1)];
      } catch {
        // оставляем исходный URL
      }
    }
  }

  return normalized;
}

function buildAttemptPlan(quality: QualityEnum, format: DownloadFormat): Array<{ quality: QualityEnum; format: DownloadFormat }> {
  const attempts: Array<{ quality: QualityEnum; format: DownloadFormat }> = [{ quality, format }];
  const append = (nextQuality: QualityEnum, nextFormat: DownloadFormat) => {
    if (!attempts.some((attempt) => attempt.quality === nextQuality && attempt.format === nextFormat)) {
      attempts.push({ quality: nextQuality, format: nextFormat });
    }
  };

  if (format === "flac" || quality === QualityEnum.LOSSLESS) {
    append(QualityEnum.NQ, "mp3");
    append(QualityEnum.LQ, "mp3");
  } else if (quality === QualityEnum.NQ) {
    append(QualityEnum.LQ, "mp3");
  }

  return attempts;
}

function bitrateForQuality(quality: QualityEnum): number | undefined {
  if (quality === QualityEnum.NQ) return 320_000;
  if (quality === QualityEnum.LQ) return 128_000;
  return undefined;
}

const FILE_INFO_ENDPOINTS = ["/resources/v2/file-info", "/get-file-info"] as const;

export async function getTrackUrl(
  trackId: string,
  quality: QualityEnum,
  options: { format?: DownloadFormat } = {},
): Promise<Result<DownloadInfo, string>> {
  try {
    const requestedFormat: DownloadFormat =
      options.format ?? (quality === QualityEnum.LOSSLESS ? "flac" : "mp3");
    const plan = buildAttemptPlan(quality, requestedFormat);
    let lastError = "Не удалось получить ссылку на аудио";

    for (const attempt of plan) {
      const targetBitrate = bitrateForQuality(attempt.quality);
      const codecCandidates = pickCodecCandidates(attempt.format, attempt.quality);

      for (const codecs of codecCandidates) {
        const codecString = codecs.join("");
        let candidateFailed = false;

        for (let attemptIndex = 0; attemptIndex < 10; attemptIndex++) {
          const ts = Math.floor(Date.now() / 1000);
          const transports = "encraw";
          const signResult = await getSign({
            data: `${ts}${trackId}${attempt.quality}${codecString}${transports}`,
            secretKey: getSecretKey(),
          });

          if (signResult.isErr()) return err(signResult.error);

          const searchParams = new URLSearchParams({
            ts: String(ts),
            trackId: String(trackId),
            quality: attempt.quality,
            codecs: codecs.join(","),
            transports,
            sign: signResult.value,
          });

          let receivedResponse = false;
          let retrySameCandidate = false;

          for (const endpoint of FILE_INFO_ENDPOINTS) {
            const response = await axios.get(`${API_BASE}${endpoint}?${searchParams.toString()}`, {
              headers: buildHeaders(),
              timeout: 20_000,
              validateStatus: () => true,
            });

            receivedResponse = true;

            if (response.status === 401) {
              return err("Требуется авторизация в Яндекс Музыке. Войдите в аккаунт и повторите загрузку.");
            }

            if (response.status === 403) {
              lastError = attempt.format === "flac"
                ? "FLAC недоступен для этого аккаунта или трека"
                : "Нет доступа к запрошенному качеству трека";
              candidateFailed = true;
              break;
            }

            if (response.status !== 200) {
              lastError = `HTTP ${response.status}: ${response.statusText}`;
              if (endpoint !== FILE_INFO_ENDPOINTS[FILE_INFO_ENDPOINTS.length - 1]) continue;
              candidateFailed = true;
              break;
            }

            const data = response.data;
            const rawDownloadInfo = extractDownloadInfo(data);
            if (!rawDownloadInfo) {
              lastError = "В ответе сервера нет данных о загрузке";
              candidateFailed = true;
              break;
            }

            if (rawDownloadInfo.error) {
              lastError = String(rawDownloadInfo.error);
              candidateFailed = true;
              break;
            }

            const normalized = normalizeDownloadInfo(rawDownloadInfo);
            if (!normalized) {
              lastError = "В ответе сервера нет ссылки на аудио";
              candidateFailed = true;
              break;
            }

            if (
              normalized.trackId !== undefined &&
              normalized.trackId !== null &&
              String(normalized.trackId) !== String(trackId)
            ) {
              console.warn("[downloader] Track id mismatch (рекламная вставка):", normalized.trackId, trackId);
              retrySameCandidate = true;
              break;
            }

            normalized.targetFormat = attempt.format;
            if (targetBitrate) normalized.targetBitrate = targetBitrate;
            if (normalized.quality === "preview" && attemptIndex === 0) {
              console.warn("[downloader] Сервер вернул preview вместо полного трека");
            }
            return ok(normalized);
          }

          if (retrySameCandidate) {
            await new Promise((resolve) => setTimeout(resolve, 150));
            continue;
          }
          if (candidateFailed || receivedResponse) break;
        }
      }
    }

    return err(lastError);
  } catch (error) {
    return err(`Не удалось получить ссылку для загрузки: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function extractTrackArray(data: any): any[] | null {
  const unwrapped = unwrapResult(data);
  if (Array.isArray(unwrapped)) return unwrapped;
  if (Array.isArray(unwrapped?.tracks)) return unwrapped.tracks;
  if (Array.isArray(data)) return data;
  return null;
}

// Получить треки по айди
export async function getTracksInfo(trackIds: string[], skipAuth = false): Promise<Result<Array<any>, string>> {
  if (trackIds.length === 0) return ok([]);

  try {
    const form = new FormData();
    for (const trackId of trackIds) {
      form.append("trackIds", String(trackId));
    }
    form.append("removeDuplicates", "false");
    form.append("withProgress", "true");

    const response = await axios.post(`${API_BASE}/tracks`, form, {
      headers: buildHeaders(skipAuth),
      timeout: 25_000,
      validateStatus: () => true,
    });

    if (response.status === 200) {
      const tracks = extractTrackArray(response.data);
      if (tracks) return ok(tracks);
      return err("Invalid response format: expected array");
    }

    if (response.status === 401 || response.status === 403) {
      return err(`HTTP ${response.status}: ${response.statusText}`);
    }

    const fallback = await axios.get(
      `${API_BASE}/tracks?trackIds=${encodeURIComponent(trackIds.join(","))}&removeDuplicates=false&withProgress=true`,
      {
        headers: buildHeaders(skipAuth),
        timeout: 25_000,
        validateStatus: () => true,
      },
    );

    if (fallback.status !== 200) {
      return err(`HTTP ${fallback.status}: ${fallback.statusText}`);
    }

    const tracks = extractTrackArray(fallback.data);
    if (!tracks) return err("Invalid response format: expected array");

    return ok(tracks);
  } catch (error) {
    return err(`Failed to get tracks info: ${error}`);
  }
}

// Получить треки из альбома
export async function getAlbumTracks(id: string): Promise<Result<string[], string>> {
  try {
    const response = await axios.get(
      `${API_BASE}/albums/${encodeURIComponent(id)}/with-tracks?resumeStream=false&richTracks=false&withListeningFinished=false`,
      { headers: buildHeaders(), timeout: 20_000, validateStatus: () => true },
    );

    if (response.status !== 200) {
      return err(`HTTP ${response.status}: ${response.statusText}`);
    }

    const album = unwrapResult(response.data);
    if (!album?.volumes) {
      return err("Invalid response format: missing volumes");
    }

    const trackIds = album.volumes
      .flatMap((volume: any[]) => volume)
      .map((track: any) => (track && typeof track === "object" ? track.id : track))
      .filter((trackId: any) => trackId !== undefined && trackId !== null)
      .map(String);

    return ok(trackIds);
  } catch (error) {
    return err(`Failed to get album tracks: ${error}`);
  }
}

// Получить треки из плейлиста
export async function getPlaylistTracks(id: string): Promise<Result<string[], string>> {
  try {
    const response = await axios.get(
      `${API_BASE}/playlist/${encodeURIComponent(id)}?resumeStream=false&richTracks=false`,
      { headers: buildHeaders(), timeout: 20_000, validateStatus: () => true },
    );

    if (response.status !== 200) {
      return err(`HTTP ${response.status}: ${response.statusText}`);
    }

    const playlist = unwrapResult(response.data);
    if (!playlist?.tracks) {
      return err("Invalid response format: missing tracks");
    }

    const trackIds = playlist.tracks
      .map((entry: any) => {
        if (entry && typeof entry === "object") return entry.id ?? entry.track?.id;
        return entry;
      })
      .filter((trackId: any) => trackId !== undefined && trackId !== null)
      .map(String);

    return ok(trackIds);
  } catch (error) {
    return err(`Failed to get playlist tracks: ${error}`);
  }
}

// Получить треки артиста
export async function getArtistTracks(id: string): Promise<Result<string[], string>> {
  try {
    const response = await axios.get(`${API_BASE}/artists/${encodeURIComponent(id)}/track-ids`, {
      headers: buildHeaders(),
      timeout: 20_000,
      validateStatus: () => true,
    });

    if (response.status !== 200) {
      return err(`HTTP ${response.status}: ${response.statusText}`);
    }

    const data = unwrapResult(response.data);
    if (!data || !Array.isArray(data)) {
      return err("Invalid response format: missing tracks");
    }

    return ok(data.map(String));
  } catch (error) {
    return err(`Failed to get artist tracks: ${error}`);
  }
}

// Добавить трек в лайки пользователя
export async function likeTrack(userId: number, trackId: string): Promise<Result<any, string>> {
  try {
    const request = (paramName: string) =>
      axios.post(
        `${API_BASE}/users/${userId}/likes/tracks/add?${paramName}=${encodeURIComponent(trackId)}`,
        {},
        {
          headers: { ...buildHeaders(), "Content-Type": "application/json" },
          timeout: 15_000,
          validateStatus: () => true,
        },
      );

    let response = await request("track-id");
    if (response.status === 400 || response.status === 404) {
      response = await request("trackId");
    }

    if (response.status !== 200 && response.status !== 201) {
      return err(`HTTP ${response.status}: ${response.statusText}`);
    }

    return ok(response.data);
  } catch (error) {
    return err(`Failed to add track to likes: ${error}`);
  }
}

// Получить информацию об аккаунте
export async function getAccountInfo(): Promise<Result<{ uid: number }, string>> {
  try {
    const response = await axios.get(`${API_BASE}/account/about`, {
      headers: buildHeaders(),
      timeout: 15_000,
      validateStatus: () => true,
    });

    if (response.status !== 200) {
      return err(`HTTP ${response.status}: ${response.statusText}`);
    }

    const data = unwrapResult(response.data);
    if (!data) {
      return err("Invalid response format: missing data");
    }

    return ok(data);
  } catch (error) {
    return err(`Failed to get account info: ${error}`);
  }
}

export async function getLikesAndHistory(): Promise<
  Result<{ favorites: { playlistUuid: string }; count: number }, string>
> {
  try {
    const response = await axios.get(`${API_BASE}/landing-blocks/likes-and-history`, {
      headers: buildHeaders(),
      timeout: 15_000,
      validateStatus: () => true,
    });

    if (response.status !== 200) {
      return err(`HTTP ${response.status}: ${response.statusText}`);
    }

    const data = unwrapResult(response.data);
    if (!data) {
      return err("Invalid response format: missing data");
    }

    return ok(data);
  } catch (error) {
    return err(`Failed to get likes and history: ${error}`);
  }
}

// Получить настройки аккаунта
export async function getAccountSettings(): Promise<
  Result<{ adsDisabled: boolean; userMusicVisibility: string }, string>
> {
  try {
    const response = await axios.get(`${API_BASE}/account/settings`, {
      headers: buildHeaders(),
      timeout: 15_000,
      validateStatus: () => true,
    });

    if (response.status !== 200) {
      return err(`HTTP ${response.status}: ${response.statusText}`);
    }

    const data = unwrapResult(response.data);
    if (!data) {
      return err("Invalid response format: missing data");
    }

    return ok(data);
  } catch (error) {
    return err(`Failed to get account settings: ${error}`);
  }
}

// Обновить настройки аккаунта (по ключу и значению)
export async function updateAccountSettings(
  key: string,
  value: string | number | boolean,
): Promise<Result<any, string>> {
  try {
    const response = await axios.post(
      `${API_BASE}/account/settings?${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`,
      {},
      {
        headers: buildHeaders(),
        timeout: 15_000,
        validateStatus: () => true,
      },
    );

    if (response.status !== 200) {
      return err(`HTTP ${response.status}: ${response.statusText}`);
    }

    return ok(response.data);
  } catch (error) {
    return err(`Failed to update account settings: ${error}`);
  }
}

// Получить экспериментальные настройки аккаунта
export async function getAccountExperiments(): Promise<Result<any, string>> {
  try {
    const response = await axios.get(`${API_BASE}/account/experiments/details`, {
      headers: buildHeaders(),
      timeout: 15_000,
      validateStatus: () => true,
    });

    if (response.status !== 200) {
      return err(`HTTP ${response.status}: ${response.statusText}`);
    }

    return ok(unwrapResult(response.data));
  } catch (error) {
    return err(`Failed to get account experiments: ${error}`);
  }
}
