import { describe, expect, test, beforeEach } from "bun:test";

import { findLrclibLyrics } from "../../src/mod/features/lyrics/lrclib";
import type { TrackInfo } from "../../src/mod/features/lyrics/types";

const calls: Array<{ url: string; headers: Record<string, string> }> = [];
let handler: (url: URL) => Response;

const originalFetch = globalThis.fetch;
globalThis.fetch = (async (input: any, init?: any) => {
  const url = new URL(typeof input === "string" ? input : input.url);
  calls.push({ url: url.toString(), headers: init?.headers ?? {} });
  return handler(url);
}) as typeof fetch;

const track: TrackInfo = {
  id: "123",
  title: "Wishing You Were Somehow Here Again",
  artists: ["Andrew Lloyd Webber"],
  album: "Musicality",
  durationMs: 210000,
  isMusic: true,
};

function record(overrides: Record<string, unknown> = {}) {
  return {
    id: 555,
    trackName: "Wishing You Were Somehow Here Again",
    artistName: "Andrew Lloyd Webber",
    albumName: "Musicality",
    duration: 210,
    instrumental: false,
    plainLyrics: "Plain lyrics",
    syncedLyrics: "[00:00.00]Synced lyrics",
    ...overrides,
  };
}

describe("LRCLIB lookup", () => {
  beforeEach(() => {
    calls.length = 0;
    handler = () => Response.json(record());
  });

  test("uses exact match endpoint and sends client header with version 0.3.0", async () => {
    const found = await findLrclibLyrics(track, "LRC", Date.now() + 5000);
    expect(found?.id).toBe(555);
    expect(calls.length).toBe(1);
    const url = new URL(calls[0]!.url);
    expect(url.pathname).toBe("/api/get");
    expect(url.searchParams.get("track_name")).toBe(track.title);
    expect(url.searchParams.get("artist_name")).toBe(track.artists[0]!);
    expect(url.searchParams.get("duration")).toBe("210");
    expect(calls[0]!.headers["Lrclib-Client"]).toContain("0.3.0");
  });

  test("falls back to search endpoint when exact match is missing", async () => {
    handler = (url) => {
      if (url.pathname === "/api/get") return new Response(null, { status: 404 });
      return Response.json([
        record({ id: 777, syncedLyrics: "[00:01.00]Search result" }),
        record({ id: 778, trackName: "Another Song", artistName: "Other" }),
      ]);
    };
    const found = await findLrclibLyrics(track, "LRC", Date.now() + 5000);
    expect(found?.id).toBe(777);
    expect(calls.some((call) => call.url.includes("/api/search"))).toBe(true);
  });

  test("skips instrumental records and returns null when no lyrics exist", async () => {
    handler = (url) => {
      if (url.pathname === "/api/get") return new Response(null, { status: 404 });
      return Response.json([record({ instrumental: true, plainLyrics: null, syncedLyrics: null })]);
    };
    const found = await findLrclibLyrics(track, "TEXT", Date.now() + 5000);
    expect(found).toBeNull();
  });

  test("handles network errors gracefully", async () => {
    handler = () => {
      throw new Error("network down");
    };
    const found = await findLrclibLyrics(track, "TEXT", Date.now() + 5000);
    expect(found).toBeNull();
  });

  test("returns null when deadline already expired", async () => {
    const found = await findLrclibLyrics(track, "LRC", Date.now() - 1);
    expect(found).toBeNull();
    expect(calls.length).toBe(0);
  });
});

// restore for other tests in the same process (if any)
process.on("exit", () => {
  globalThis.fetch = originalFetch;
});
