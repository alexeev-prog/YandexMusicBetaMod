export type PlayerQuality = "high_quality" | "balanced" | "efficient";
export type EqualizerPresetId =
  | "DEFAULT"
  | "CLASSICAL"
  | "CLUB"
  | "DANCE"
  | "BASS_BOOST"
  | "BASS_AND_TREBLE_BOOST"
  | "TREBLE_BOOST"
  | "SPEAKERS"
  | "LARGE_HALL"
  | "CONCERT"
  | "PARTY"
  | "POP"
  | "REGGAE"
  | "ROCK"
  | "SKA"
  | "SOFT"
  | "SOFT_ROCK"
  | "TECHNO";

export const PLAYER_QUALITY_KEY = "ymPlayerQuality";
export const EQUALIZER_CONFIG_KEY = "EqualizerConfig";
export const VALID_PLAYER_QUALITIES: PlayerQuality[] = ["high_quality", "balanced", "efficient"];
export const EQUALIZER_PRESETS: Array<{ id: EqualizerPresetId; label: string }> = [
  { id: "DEFAULT", label: "По умолчанию" },
  { id: "BASS_BOOST", label: "Усиление басов" },
  { id: "BASS_AND_TREBLE_BOOST", label: "Усиление басов и высоких" },
  { id: "ROCK", label: "Рок" },
  { id: "POP", label: "Поп" },
  { id: "CLUB", label: "Клуб" },
  { id: "DANCE", label: "Танцы" },
  { id: "CONCERT", label: "Концерт" },
  { id: "LARGE_HALL", label: "Большой зал" },
  { id: "CLASSICAL", label: "Классика" },
  { id: "SOFT", label: "Мягкая" },
  { id: "SOFT_ROCK", label: "Софт-рок" },
  { id: "PARTY", label: "Вечеринка" },
  { id: "TECHNO", label: "Техно" },
  { id: "TREBLE_BOOST", label: "Усиление высоких" },
  { id: "REGGAE", label: "Регги" },
  { id: "SKA", label: "Ска" },
  { id: "SPEAKERS", label: "Колонки" },
];

function parseStoredValue(raw: string | null): unknown {
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

function readCookie(name: string): string | null {
  try {
    if (typeof document === "undefined" || typeof document.cookie !== "string") return null;
    for (const part of document.cookie.split(";")) {
      const separator = part.indexOf("=");
      if (separator < 0) continue;
      if (part.slice(0, separator).trim() !== name) continue;
      const value = part.slice(separator + 1).trim();
      try {
        return decodeURIComponent(value);
      } catch {
        return value;
      }
    }
  } catch {
    // ignore
  }
  return null;
}

export function writeCookie(name: string, value: string, expires = "Wed, 01 Jan 2077 00:00:00 GMT"): void {
  try {
    if (typeof document === "undefined") return;
    document.cookie = `${encodeURIComponent(name)}=${encodeURIComponent(value)}; Path=/; Expires=${expires}`;
  } catch {
    // ignore
  }
}

function normalizeQualityValue(value: unknown): PlayerQuality | null {
  if (typeof value !== "string") return null;
  if ((VALID_PLAYER_QUALITIES as string[]).includes(value)) return value as PlayerQuality;
  const legacyMap: Record<string, PlayerQuality> = {
    hqPlus: "high_quality",
    hq: "balanced",
    nq: "efficient",
    lq: "efficient",
  };
  return legacyMap[value] ?? null;
}

function readStoredQualityPayload(raw: string | null): PlayerQuality | null {
  const parsed = parseStoredValue(raw);
  if (parsed && typeof parsed === "object" && "value" in (parsed as any)) {
    return normalizeQualityValue((parsed as any).value);
  }
  return normalizeQualityValue(parsed);
}

export function readPlayerQualityFromCookie(): PlayerQuality | null {
  return readStoredQualityPayload(readCookie(PLAYER_QUALITY_KEY));
}

export function readPlayerQuality(): PlayerQuality | null {
  const fromCookie = readPlayerQualityFromCookie();
  if (fromCookie) return fromCookie;
  try {
    return readStoredQualityPayload(localStorage.getItem(PLAYER_QUALITY_KEY));
  } catch {
    return null;
  }
}

export function writePlayerQuality(quality: PlayerQuality): void {
  const payload = JSON.stringify({ value: quality, expires: "2077-01-01T11:29:20.427Z" });
  writeCookie(PLAYER_QUALITY_KEY, payload);
  try {
    localStorage.setItem(PLAYER_QUALITY_KEY, payload);
  } catch {
    // ignore
  }
}

export interface StoredEqualizerConfig {
  version: string;
  isEnabled: boolean;
  lastPresetId?: string;
  customPreset?: unknown;
  [key: string]: unknown;
}

export function readEqualizerConfig(): StoredEqualizerConfig | null {
  try {
    const parsed = parseStoredValue(localStorage.getItem(EQUALIZER_CONFIG_KEY));
    if (!parsed || typeof parsed !== "object") return null;
    const value = "value" in (parsed as any) ? (parsed as any).value : parsed;
    if (!value || typeof value !== "object") return null;
    return value as StoredEqualizerConfig;
  } catch {
    return null;
  }
}

export function writeEqualizerConfig(preset: EqualizerPresetId | null): void {
  try {
    const existing = readEqualizerConfig() ?? { version: "6", isEnabled: false };
    const next: StoredEqualizerConfig = {
      ...existing,
      version: "6",
      isEnabled: preset !== null,
    };
    if (preset) next.lastPresetId = preset;
    localStorage.setItem(EQUALIZER_CONFIG_KEY, JSON.stringify({ value: next }));
  } catch (error) {
    console.warn("[audio] Failed to write equalizer config", error);
  }
}

async function updateQuality() {
  const enabled = (await window.yandexMusicMod.getStorageValue("autoBestQuality/enabled")) !== false;
  if (!enabled) return;

  // Важно проверять именно cookie: именно её читает клиент 5.132+.
  if (readPlayerQualityFromCookie() === "high_quality") return;

  writePlayerQuality("high_quality");
  console.log("[auto-best-quality] set high_quality");
  window.location.reload();
}

window.yandexMusicMod.onStorageChanged((key: string, value: unknown) => {
  if (key === "autoBestQuality/enabled") {
    if (value === true) void updateQuality();
  }
});

void updateQuality();
