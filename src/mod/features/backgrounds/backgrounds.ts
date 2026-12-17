import { BACKGROUND_PRESETS, ensureSettingsLoaded, getSettings, initSettings } from "./settings";
import type { BackgroundFit, BackgroundSettings } from "./settings";
import { getBackgroundImage } from "./storage";

const STYLE_ID = "yandex-music-mod-background-style";
const IMAGE_LAYER_ID = "yandex-music-mod-background";
const DIM_LAYER_ID = "yandex-music-mod-background-dim";

const FIT_STYLES: Record<BackgroundFit, { size: string; repeat: string }> = {
  cover: { size: "cover", repeat: "no-repeat" },
  contain: { size: "contain", repeat: "no-repeat" },
  stretch: { size: "100% 100%", repeat: "no-repeat" },
  tile: { size: "auto", repeat: "repeat" },
};

const TRANSPARENT_SELECTORS = [
  '[class*="CommonLayout_root"]',
  '[class*="DefaultLayout_root"]',
  '[class*="WithTopBanner_root"]',
  '[class*="TitleBar_root"]',
  '[class*="Navbar_root"]',
  '[class*="NavbarDesktop_root"]',
  '[class*="Content_main"]',
  '[class*="Content_root"]',
  '[class*="AppLayout_root"]',
  '[class*="PageRoot_root"]',
  '[class*="VibeAnimation_root"]',
];

let initialized = false;
let applyPromise: Promise<void> | null = null;
let applyAgain = false;

function mountContainer(): HTMLElement {
  return document.body ?? document.documentElement;
}

function ensureImageLayer(): HTMLDivElement {
  let layer = document.getElementById(IMAGE_LAYER_ID) as HTMLDivElement | null;
  if (layer) return layer;

  layer = document.createElement("div");
  layer.id = IMAGE_LAYER_ID;
  layer.setAttribute("aria-hidden", "true");
  layer.style.position = "fixed";
  layer.style.inset = "0";
  layer.style.zIndex = "-2";
  layer.style.backgroundPosition = "center center";
  layer.style.transformOrigin = "center center";
  layer.style.pointerEvents = "none";
  layer.style.willChange = "filter, transform";
  mountContainer().prepend(layer);
  return layer;
}

function ensureDimLayer(): HTMLDivElement {
  let layer = document.getElementById(DIM_LAYER_ID) as HTMLDivElement | null;
  if (layer) return layer;

  layer = document.createElement("div");
  layer.id = DIM_LAYER_ID;
  layer.setAttribute("aria-hidden", "true");
  layer.style.position = "fixed";
  layer.style.inset = "0";
  layer.style.zIndex = "-1";
  layer.style.pointerEvents = "none";

  const imageLayer = ensureImageLayer();
  imageLayer.after(layer);
  return layer;
}

function ensureStyle(): HTMLStyleElement {
  let style = document.getElementById(STYLE_ID) as HTMLStyleElement | null;
  if (style) return style;

  style = document.createElement("style");
  style.id = STYLE_ID;
  document.head.appendChild(style);
  return style;
}

function isLightTheme(): boolean {
  const html = document.documentElement;
  const body = document.body;
  if (html.classList.contains("ym-light-theme") || body?.classList.contains("ym-light-theme")) return true;
  if (html.classList.contains("ym-dark-theme") || body?.classList.contains("ym-dark-theme")) return false;
  return window.matchMedia?.("(prefers-color-scheme: light)").matches ?? false;
}

function hideLayers(): void {
  const imageLayer = document.getElementById(IMAGE_LAYER_ID) as HTMLDivElement | null;
  const dimLayer = document.getElementById(DIM_LAYER_ID) as HTMLDivElement | null;
  if (imageLayer) imageLayer.style.display = "none";
  if (dimLayer) dimLayer.style.display = "none";
  const style = document.getElementById(STYLE_ID);
  if (style) style.textContent = "";
}

function paint(settings: BackgroundSettings, customImageDataUrl: string | null): void {
  const preset = BACKGROUND_PRESETS.find((item) => item.id === settings.preset);
  const imageLayer = ensureImageLayer();
  const dimLayer = ensureDimLayer();
  const fit = FIT_STYLES[settings.fit];

  let background: string | null = null;
  if (settings.preset === "custom") {
    if (customImageDataUrl) background = `url("${customImageDataUrl}")`;
  } else if (preset) {
    background = preset.background;
  }

  if (!background) {
    hideLayers();
    return;
  }

  imageLayer.style.display = "block";
  imageLayer.style.backgroundImage = background;
  imageLayer.style.backgroundSize = fit.size;
  imageLayer.style.backgroundRepeat = fit.repeat;
  imageLayer.style.backgroundColor = settings.preset === "custom" && settings.fit === "contain" ? "#0a0a0f" : "transparent";
  imageLayer.style.filter = settings.blur > 0 ? `blur(${settings.blur}px)` : "none";
  imageLayer.style.transform = settings.blur > 0 ? `scale(${1 + settings.blur / 160})` : "none";

  dimLayer.style.display = "block";
  const dimAlpha = settings.dim / 100;
  dimLayer.style.background = isLightTheme()
    ? `rgba(255, 255, 255, ${dimAlpha})`
    : `rgba(0, 0, 0, ${dimAlpha})`;

  ensureStyle().textContent = `
    html, body {
      background-color: transparent !important;
      background-image: none !important;
    }
    ${TRANSPARENT_SELECTORS.join(",\n    ")} {
      background-color: transparent !important;
      --ym-layout-background-color: transparent !important;
    }
  `;
}

async function applyNow(): Promise<void> {
  await ensureSettingsLoaded();

  const settings = getSettings();
  if (!settings.enabled) {
    hideLayers();
    return;
  }

  if (settings.preset === "custom") {
    const image = await getBackgroundImage();
    if (!image?.dataUrl) {
      hideLayers();
      return;
    }
    paint(settings, image.dataUrl);
    return;
  }

  paint(settings, null);
}

export function refreshBackground(): Promise<void> {
  if (applyPromise) {
    applyAgain = true;
    return applyPromise;
  }

  applyPromise = applyNow()
    .catch((error) => {
      console.error("[Backgrounds] Failed to apply background:", error);
    })
    .finally(() => {
      applyPromise = null;
      if (applyAgain) {
        applyAgain = false;
        void refreshBackground();
      }
    });

  return applyPromise;
}

export function initBackgrounds(): void {
  if (initialized) return;
  initialized = true;

  initSettings();

  const start = () => {
    void refreshBackground();
    const observer = new MutationObserver(() => {
      void refreshBackground();
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    if (document.body) {
      observer.observe(document.body, { attributes: true, attributeFilter: ["class"] });
    }
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else {
    start();
  }

  window.yandexMusicMod.onStorageChanged((key: string) => {
    if (key.startsWith("backgrounds/")) void refreshBackground();
  });
}
