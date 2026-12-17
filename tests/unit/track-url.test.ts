import { describe, expect, test, beforeEach, mock } from "bun:test";

const calls: Array<{ method: string; url: string; config: any }> = [];
let respond: (url: string, config: any) => Promise<any>;

mock.module("axios", () => ({
  default: {
    get: async (url: string, config: any) => {
      calls.push({ method: "GET", url, config });
      return respond(url, config);
    },
    post: async (url: string, body: any, config: any) => {
      calls.push({ method: "POST", url, config, body } as any);
      return respond(url, config);
    },
  },
}));

const storage = new Map<string, string>();
let cookieValue = "";

Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
  },
});
Object.defineProperty(globalThis, "document", {
  configurable: true,
  value: {
    get cookie() {
      return cookieValue;
    },
  },
});
Object.defineProperty(globalThis, "window", {
  configurable: true,
  value: {
    yandexMusicMod: { platform: "linux" },
    musicDesktop: { runtime: { platform: "linux", version: "5.132.0" } },
  },
});
Object.defineProperty(globalThis, "navigator", {
  configurable: true,
  value: { userAgent: "Mozilla/5.0 (X11; Linux x86_64)" },
});

const { getTrackUrl, QualityEnum } = await import("../../src/mod/features/utils/api");

function fileInfo(overrides: Record<string, unknown> = {}) {
  return {
    trackId: "431396",
    quality: "lossless",
    codec: "flac",
    bitrate: 1000,
    transport: "encraw",
    key: "00112233445566778899aabbccddeeff",
    urls: ["https://strm.example.test/track.flac"],
    r128: { i: -11.2, tp: -0.5 },
    ...overrides,
  };
}

describe("getTrackUrl", () => {
  beforeEach(() => {
    calls.length = 0;
    storage.clear();
    cookieValue = "";
    respond = async () => ({ status: 200, statusText: "OK", data: fileInfo() });
  });

  test("uses resources/v2 endpoint, sends cookie OAuth and returns r128", async () => {
    cookieValue = `oauth=${encodeURIComponent(JSON.stringify({ value: "token-abc" }))}`;
    const result = await getTrackUrl("431396", QualityEnum.LOSSLESS, { format: "flac" });
    expect(result.isOk()).toBe(true);
    const value = result._unsafeUnwrap();
    expect(value.urls?.[0]).toBe("https://strm.example.test/track.flac");
    expect(value.targetFormat).toBe("flac");
    expect(value.r128).toEqual({ i: -11.2, tp: -0.5 });
    expect(calls.length).toBe(1);
    expect(calls[0]!.url).toContain("/resources/v2/file-info?");
    expect(calls[0]!.config.headers.Authorization).toBe("OAuth token-abc");
    expect(calls[0]!.config.headers["X-Yandex-Music-Client"]).toBe("YandexMusicDesktopAppLinux/5.132.0");
    const params = new URL(calls[0]!.url).searchParams;
    expect(params.get("quality")).toBe("lossless");
    expect(params.get("codecs")).toBe("flac");
    expect(params.get("transports")).toBe("encraw");
    expect(params.get("sign")?.length).toBeGreaterThan(20);
  });

  test("falls back to legacy endpoint when resources endpoint is missing", async () => {
    respond = async (url) => {
      if (url.includes("/resources/v2/file-info")) {
        return { status: 404, statusText: "Not Found", data: null };
      }
      return { status: 200, statusText: "OK", data: { downloadInfo: fileInfo() } };
    };
    const result = await getTrackUrl("431396", QualityEnum.LOSSLESS, { format: "flac" });
    expect(result.isOk()).toBe(true);
    expect(calls.length).toBe(2);
    expect(calls[1]!.url).toContain("/get-file-info?");
  });

  test("falls back from FLAC to MP3 320 on 403", async () => {
    respond = async (url) => {
      const params = new URL(url).searchParams;
      if (params.get("quality") === "lossless") {
        return { status: 403, statusText: "Forbidden", data: { error: "no-plus" } };
      }
      return {
        status: 200,
        statusText: "OK",
        data: fileInfo({ quality: "nq", codec: "mp3", bitrate: 320, urls: ["https://strm.example.test/track.mp3"] }),
      };
    };
    const result = await getTrackUrl("431396", QualityEnum.LOSSLESS, { format: "flac" });
    expect(result.isOk()).toBe(true);
    const value = result._unsafeUnwrap();
    expect(value.codec).toBe("mp3");
    expect(value.targetFormat).toBe("mp3");
    expect(value.targetBitrate).toBe(320000);
    expect(calls.some((call) => call.url.includes("quality=nq"))).toBe(true);
  });

  test("maps flac-mp4 URL parameters for mp4 container", async () => {
    respond = async () => ({
      status: 200,
      statusText: "OK",
      data: fileInfo({ codec: "flac-mp4", urls: ["https://strm.example.test/flac.mp4?foo=bar"] }),
    });
    const result = await getTrackUrl("431396", QualityEnum.LOSSLESS, { format: "flac" });
    expect(result.isOk()).toBe(true);
    const url = new URL(result._unsafeUnwrap().url!);
    expect(url.searchParams.get("container")).toBe("mp4");
    expect(url.searchParams.get("codec")).toBe("flac");
  });

  test("reports auth error on 401", async () => {
    respond = async () => ({ status: 401, statusText: "Unauthorized", data: { name: "not-authenticated" } });
    const result = await getTrackUrl("431396", QualityEnum.LOSSLESS, { format: "flac" });
    expect(result.isErr()).toBe(true);
    expect(result._unsafeUnwrapErr()).toContain("авторизация");
  });
});
