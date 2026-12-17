export type BackgroundFit = "cover" | "contain" | "stretch" | "tile";
export type BackgroundPresetId =
  | "none"
  | "aurora"
  | "ocean"
  | "sunset"
  | "graphite"
  | "violet"
  | "emerald"
  | "custom";

export interface BackgroundSettings {
  enabled: boolean;
  preset: BackgroundPresetId;
  blur: number;
  dim: number;
  fit: BackgroundFit;
}

export interface BackgroundPreset {
  id: BackgroundPresetId;
  label: string;
  preview: string;
  background: string;
}

export const BACKGROUND_PRESETS: BackgroundPreset[] = [
  {
    id: "aurora",
    label: "Аврора",
    preview: "linear-gradient(135deg, #0f2027 0%, #203a43 45%, #2c5364 100%)",
    background:
      "radial-gradient(circle at 15% 20%, rgba(72, 187, 190, 0.35), transparent 45%), radial-gradient(circle at 85% 25%, rgba(94, 114, 235, 0.35), transparent 45%), radial-gradient(circle at 50% 85%, rgba(38, 166, 154, 0.28), transparent 50%), linear-gradient(135deg, #090d16 0%, #101b26 50%, #0c141d 100%)",
  },
  {
    id: "ocean",
    label: "Океан",
    preview: "linear-gradient(135deg, #0b132b 0%, #1c2541 50%, #3a506b 100%)",
    background:
      "radial-gradient(circle at 20% 15%, rgba(64, 145, 190, 0.32), transparent 48%), radial-gradient(circle at 80% 70%, rgba(35, 89, 132, 0.38), transparent 52%), linear-gradient(160deg, #060b14 0%, #0e1a2b 55%, #10263a 100%)",
  },
  {
    id: "sunset",
    label: "Закат",
    preview: "linear-gradient(135deg, #2b1055 0%, #7597de 35%, #ff8a5b 100%)",
    background:
      "radial-gradient(circle at 75% 20%, rgba(255, 138, 91, 0.35), transparent 48%), radial-gradient(circle at 15% 75%, rgba(117, 151, 222, 0.32), transparent 52%), linear-gradient(150deg, #120b1f 0%, #241a35 55%, #2d1e2f 100%)",
  },
  {
    id: "graphite",
    label: "Графит",
    preview: "linear-gradient(135deg, #1a1a1e 0%, #2c2d33 50%, #3b3d45 100%)",
    background:
      "radial-gradient(circle at 25% 20%, rgba(255, 255, 255, 0.06), transparent 50%), radial-gradient(circle at 80% 80%, rgba(255, 255, 255, 0.04), transparent 55%), linear-gradient(145deg, #101114 0%, #191a1f 55%, #22232a 100%)",
  },
  {
    id: "violet",
    label: "Фиалка",
    preview: "linear-gradient(135deg, #1a1026 0%, #3a1c5c 50%, #6a3fa0 100%)",
    background:
      "radial-gradient(circle at 20% 20%, rgba(147, 96, 232, 0.32), transparent 48%), radial-gradient(circle at 80% 75%, rgba(84, 50, 150, 0.35), transparent 52%), linear-gradient(150deg, #0d0814 0%, #1c112b 55%, #251739 100%)",
  },
  {
    id: "emerald",
    label: "Изумруд",
    preview: "linear-gradient(135deg, #0a1f1a 0%, #144d3f 50%, #2b8a6e 100%)",
    background:
      "radial-gradient(circle at 25% 25%, rgba(52, 211, 153, 0.26), transparent 48%), radial-gradient(circle at 80% 80%, rgba(20, 120, 96, 0.35), transparent 52%), linear-gradient(150deg, #07110f 0%, #0d211c 55%, #102f27 100%)",
  },
];

export const BACKGROUND_SETTINGS_KEYS = {
  enabled: "backgrounds/enabled",
  preset: "backgrounds/preset",
  blur: "backgrounds/blur",
  dim: "backgrounds/dim",
  fit: "backgrounds/fit",
} as const;

export const BACKGROUND_LIMITS = {
  blur: { min: 0, max: 40, fallback: 12 },
  dim: { min: 0, max: 90, fallback: 35 },
} as const;

export const DEFAULT_BACKGROUND_SETTINGS: BackgroundSettings = {
  enabled: false,
  preset: "aurora",
  blur: BACKGROUND_LIMITS.blur.fallback,
  dim: BACKGROUND_LIMITS.dim.fallback,
  fit: "cover",
};

const FITS: BackgroundFit[] = ["cover", "contain", "stretch", "tile"];
const PRESET_IDS: BackgroundPresetId[] = [
  "none",
  "aurora",
  "ocean",
  "sunset",
  "graphite",
  "violet",
  "emerald",
  "custom",
];

let currentSettings: BackgroundSettings = { ...DEFAULT_BACKGROUND_SETTINGS };
let settingsLoadingPromise: Promise<void> | null = null;

function readBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function readNumber(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

function readPreset(value: unknown): BackgroundPresetId {
  return typeof value === "string" && (PRESET_IDS as string[]).includes(value)
    ? (value as BackgroundPresetId)
    : DEFAULT_BACKGROUND_SETTINGS.preset;
}

function readFit(value: unknown): BackgroundFit {
  return typeof value === "string" && (FITS as string[]).includes(value)
    ? (value as BackgroundFit)
    : DEFAULT_BACKGROUND_SETTINGS.fit;
}

async function loadSettings(): Promise<void> {
  const [enabled, preset, blur, dim, fit] = await Promise.all([
    window.yandexMusicMod.getStorageValue(BACKGROUND_SETTINGS_KEYS.enabled),
    window.yandexMusicMod.getStorageValue(BACKGROUND_SETTINGS_KEYS.preset),
    window.yandexMusicMod.getStorageValue(BACKGROUND_SETTINGS_KEYS.blur),
    window.yandexMusicMod.getStorageValue(BACKGROUND_SETTINGS_KEYS.dim),
    window.yandexMusicMod.getStorageValue(BACKGROUND_SETTINGS_KEYS.fit),
  ]);

  currentSettings = {
    enabled: readBoolean(enabled, DEFAULT_BACKGROUND_SETTINGS.enabled),
    preset: readPreset(preset),
    blur: readNumber(blur, DEFAULT_BACKGROUND_SETTINGS.blur, BACKGROUND_LIMITS.blur.min, BACKGROUND_LIMITS.blur.max),
    dim: readNumber(dim, DEFAULT_BACKGROUND_SETTINGS.dim, BACKGROUND_LIMITS.dim.min, BACKGROUND_LIMITS.dim.max),
    fit: readFit(fit),
  };
}

export function ensureSettingsLoaded(): Promise<void> {
  if (!settingsLoadingPromise) {
    settingsLoadingPromise = loadSettings().catch((error) => {
      console.error("[Backgrounds] Failed to load settings:", error);
    });
  }
  return settingsLoadingPromise;
}

export function getSettings(): BackgroundSettings {
  return currentSettings;
}

export function initSettings(): void {
  void ensureSettingsLoaded();

  window.yandexMusicMod.onStorageChanged((key: string, value: unknown) => {
    switch (key) {
      case BACKGROUND_SETTINGS_KEYS.enabled:
        currentSettings = { ...currentSettings, enabled: readBoolean(value, DEFAULT_BACKGROUND_SETTINGS.enabled) };
        break;
      case BACKGROUND_SETTINGS_KEYS.preset:
        currentSettings = { ...currentSettings, preset: readPreset(value) };
        break;
      case BACKGROUND_SETTINGS_KEYS.blur:
        currentSettings = {
          ...currentSettings,
          blur: readNumber(value, DEFAULT_BACKGROUND_SETTINGS.blur, BACKGROUND_LIMITS.blur.min, BACKGROUND_LIMITS.blur.max),
        };
        break;
      case BACKGROUND_SETTINGS_KEYS.dim:
        currentSettings = {
          ...currentSettings,
          dim: readNumber(value, DEFAULT_BACKGROUND_SETTINGS.dim, BACKGROUND_LIMITS.dim.min, BACKGROUND_LIMITS.dim.max),
        };
        break;
      case BACKGROUND_SETTINGS_KEYS.fit:
        currentSettings = { ...currentSettings, fit: readFit(value) };
        break;
    }
  });
}
