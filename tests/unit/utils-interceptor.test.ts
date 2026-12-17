import { describe, expect, test, beforeEach, mock } from "bun:test";

const originalFetchCalls: any[] = [];
let serverResponse: () => Response;

Object.defineProperty(globalThis, "navigator", {
  configurable: true,
  value: { sendBeacon: () => true },
});
Object.defineProperty(globalThis, "document", {
  configurable: true,
  value: { head: { appendChild: () => {} } },
});
Object.defineProperty(globalThis, "window", {
  configurable: true,
  value: {
    fetch: async (...args: any[]) => {
      originalFetchCalls.push(args);
      return serverResponse();
    },
  },
});

const utils = await import("../../src/mod/features/utils/utils.js");
utils.initFetchInterceptor();

describe("fetch interceptor", () => {
  beforeEach(() => {
    originalFetchCalls.length = 0;
    serverResponse = () =>
      new Response(JSON.stringify({ result: { hasPlus: false, track: { id: 1, lyricsAvailability: "NONE" } } }), {
        status: 200,
        headers: { "content-type": "application/json; charset=utf-8" },
      });
  });

  test("rebuilds response after in-place mutation handlers", async () => {
    utils.onYandexApiResponse("api.music.yandex.net/account/about", async (response: any) => {
      response.data.result.hasPlus = true;
      return response.data;
    });
    const response = await window.fetch("https://api.music.yandex.net/account/about");
    const json = await response.json();
    expect(json.result.hasPlus).toBe(true);
  });

  test("supports request short-circuit responses", async () => {
    utils.onYandexApiRequest("/mod-test-shortcircuit", async () => new Response("custom", { status: 200 }));
    const response = await window.fetch("https://api.music.yandex.net/mod-test-shortcircuit");
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("custom");
    expect(originalFetchCalls.length).toBe(0);
  });

  test("does not parse non-JSON responses", async () => {
    utils.onYandexApiResponse("non-json-test", async () => ({ changed: true }));
    serverResponse = () => new Response("plain text", { status: 200, headers: { "content-type": "text/plain" } });
    const response = await window.fetch("https://api.music.yandex.net/non-json-test");
    expect(await response.text()).toBe("plain text");
  });

  test("returns original response when no response handlers match", async () => {
    const response = await window.fetch("https://api.music.yandex.net/unmatched-endpoint");
    expect(response.status).toBe(200);
    expect(originalFetchCalls.length).toBe(1);
  });
});
