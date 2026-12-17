export { initBackgrounds, refreshBackground } from "./backgrounds";
export { BACKGROUND_LIMITS, BACKGROUND_PRESETS, BACKGROUND_SETTINGS_KEYS } from "./settings";
export type { BackgroundFit, BackgroundPreset, BackgroundPresetId, BackgroundSettings } from "./settings";
export {
  deleteBackgroundImage,
  getBackgroundImage,
  saveBackgroundImage,
  type StoredBackground,
} from "./storage";
