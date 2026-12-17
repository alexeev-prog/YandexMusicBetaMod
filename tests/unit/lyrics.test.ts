import { describe, expect, test } from "bun:test";

import { isLrcLike, lrcToPlainText, plainToLrc, sanitizeLrc } from "../../src/mod/features/lyrics/lrc";
import { getKnownTrack, isTrackAllowed, isTrackLike, readTrackInfo, rememberTrack } from "../../src/mod/features/lyrics/track-cache";
import { patchTracksInResponse } from "../../src/mod/features/lyrics/metadata";

describe("LRC utilities", () => {
  test("detects and sanitizes LRC timestamps", () => {
    const raw = "\uFEFF[00:12.34][00:20.5]Привет <00:13.00>мир\n[ar:Artist]\n[01:02.999]Строка 2\nмусор без времени";
    expect(isLrcLike(raw)).toBe(true);
    const clean = sanitizeLrc(raw);
    expect(clean).toContain("[00:12.34]Привет мир");
    expect(clean).toContain("[00:20.50]Привет мир");
    expect(clean).toContain("[01:02.99]Строка 2");
    expect(clean).not.toContain("мусор");
    expect(clean).not.toContain("[ar:Artist]");
  });

  test("converts LRC to plain text and strips metadata tags", () => {
    const raw = "[ti:Title]\n[ar:Artist]\n[00:01.00]Первая строка\n[00:03.50]Вторая <00:04.00>строка";
    expect(lrcToPlainText(raw)).toBe("Первая строка\nВторая строка");
  });

  test("converts plain text to LRC using duration with safe minimum step", () => {
    const result = plainToLrc("Строка 1\n\nСтрока 2\nСтрока 3", 60000);
    const lines = result.split("\n");
    expect(lines.length).toBe(3);
    expect(lines[0]).toBe("[00:00.00]Строка 1");
    expect(lines[1]).toBe("[00:15.00]Строка 2");
    expect(lines[2]).toBe("[00:30.00]Строка 3");
    expect(sanitizeLrc(result)).toBe(result);
  });

  test("handles empty and non-LRC input", () => {
    expect(sanitizeLrc("")).toBe("");
    expect(lrcToPlainText("")).toBe("");
    expect(plainToLrc("")).toBe("");
    expect(isLrcLike("обычный текст")).toBe(false);
  });
});

describe("track cache and metadata patch", () => {
  test("reads track metadata and marks non-music content", () => {
    const podcast = {
      id: 9001,
      title: "Подкаст",
      artists: [{ name: "Ведущий" }],
      albums: [{ title: "Шоу" }],
      durationMs: 60000,
      isPodcast: true,
      lyricsInfo: {},
    };
    expect(isTrackLike(podcast)).toBe(true);
    const info = readTrackInfo(podcast)!;
    expect(info.id).toBe("9001");
    expect(info.artists).toEqual(["Ведущий"]);
    expect(info.album).toBe("Шоу");
    expect(info.isMusic).toBe(false);
    rememberTrack(info);
    expect(getKnownTrack("9001")?.title).toBe("Подкаст");
    expect(isTrackAllowed("9001", false)).toBe(false);
    expect(isTrackAllowed("9001", true)).toBe(true);
    expect(isTrackAllowed("неизвестный", false)).toBe(true);
  });

  test("patches lyrics availability on nested tracks and returns new root", () => {
    const track = {
      id: 42,
      title: "Трек",
      artists: [{ name: "Исполнитель" }],
      albums: [{ title: "Альбом" }],
      durationMs: 123000,
      lyricsInfo: { hasAvailableTextLyrics: false, hasAvailableSyncLyrics: false },
      lyricsAvailability: "NONE",
    };
    const originalRoot = { result: { tracks: [track] } };
    const patched = patchTracksInResponse(originalRoot) as any;
    expect(patched).not.toBe(originalRoot);
    expect(patched.result.tracks[0].lyricsInfo.hasAvailableTextLyrics).toBe(true);
    expect(patched.result.tracks[0].lyricsInfo.hasAvailableSyncLyrics).toBe(true);
    expect(patched.result.tracks[0].lyricsAvailability).toBe("SYNC");
    expect(patched.result.tracks[0].lyricsAvailable).toBe(true);
    expect(patched.result.tracks[0].hasLyrics).toBe(true);
    expect(patched.result.tracks[0].hasSyncLyrics).toBe(true);
    expect(getKnownTrack("42")?.title).toBe("Трек");
  });

  test("does not modify responses without track-like objects", () => {
    const data = { result: { foo: "bar" } };
    expect(patchTracksInResponse(data)).toBe(data);
  });
});
