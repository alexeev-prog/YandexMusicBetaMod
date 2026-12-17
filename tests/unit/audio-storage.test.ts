import { describe, expect, test, beforeEach } from "bun:test";

const storage = new Map<string, string>();
const cookies = new Map<string, string>();

Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  },
});
Object.defineProperty(globalThis, "document", {
  configurable: true,
  value: {
    get cookie() {
      return [...cookies.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
    },
    set cookie(value: string) {
      const pair = value.split(";")[0] ?? "";
      const index = pair.indexOf("=");
      if (index > 0) cookies.set(pair.slice(0, index).trim(), pair.slice(index + 1).trim());
    },
  },
});
Object.defineProperty(globalThis, "window", {
  configurable: true,
  value: {
    yandexMusicMod: {
      getStorageValue: async () => false,
      onStorageChanged: () => () => {},
    },
    location: { reload: () => {} },
  },
});

const audio = await import("../../src/mod/features/auto-best-quality/auto-best-quality");

describe("audio storage", () => {
  beforeEach(() => {
    storage.clear();
    cookies.clear();
  });

  test("writes quality both to cookie and localStorage and reads it back", () => {
    audio.writePlayerQuality("high_quality");
    expect(cookies.get("ymPlayerQuality")).toBeDefined();
    const cookiePayload = JSON.parse(decodeURIComponent(cookies.get("ymPlayerQuality")!));
    expect(cookiePayload.value).toBe("high_quality");
    const localPayload = JSON.parse(storage.get("ymPlayerQuality")!);
    expect(localPayload.value).toBe("high_quality");
    expect(audio.readPlayerQuality()).toBe("high_quality");
    expect(audio.readPlayerQualityFromCookie()).toBe("high_quality");

    cookies.clear();
    storage.set("ymPlayerQuality", JSON.stringify({ value: "high_quality" }));
    expect(audio.readPlayerQuality()).toBe("high_quality");
    expect(audio.readPlayerQualityFromCookie()).toBeNull();
  });

  test("reads quality from cookie only and ignores invalid values", () => {
    cookies.set("ymPlayerQuality", encodeURIComponent(JSON.stringify({ value: "balanced" })));
    expect(audio.readPlayerQuality()).toBe("balanced");
    cookies.set("ymPlayerQuality", encodeURIComponent(JSON.stringify({ value: "unknown" })));
    expect(audio.readPlayerQuality()).toBeNull();
    cookies.set("ymPlayerQuality", encodeURIComponent(JSON.stringify({ value: "hqPlus" })));
    expect(audio.readPlayerQuality()).toBe("high_quality");
    expect(audio.readPlayerQualityFromCookie()).toBe("high_quality");

    cookies.clear();
    storage.set("ymPlayerQuality", JSON.stringify({ value: "high_quality" }));
    expect(audio.readPlayerQuality()).toBe("high_quality");
    expect(audio.readPlayerQualityFromCookie()).toBeNull();
  });

  test("writes equalizer preset preserving customPreset and supports disabling", () => {
    storage.set(
      "EqualizerConfig",
      JSON.stringify({ value: { version: "6", isEnabled: false, customPreset: { id: "CUSTOM", preamp: 1 } } }),
    );
    audio.writeEqualizerConfig("BASS_AND_TREBLE_BOOST");
    const enabled = audio.readEqualizerConfig()!;
    expect(enabled.isEnabled).toBe(true);
    expect(enabled.lastPresetId).toBe("BASS_AND_TREBLE_BOOST");
    expect(enabled.version).toBe("6");
    expect(enabled.customPreset).toEqual({ id: "CUSTOM", preamp: 1 });

    audio.writeEqualizerConfig(null);
    const disabled = audio.readEqualizerConfig()!;
    expect(disabled.isEnabled).toBe(false);
    expect(disabled.lastPresetId).toBe("BASS_AND_TREBLE_BOOST");
  });
});
