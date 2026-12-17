const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const crypto = require("crypto");
const Module = require("module");
const { execFileSync, spawnSync } = require("child_process");

const root = path.resolve(__dirname, "..");
const ffmpeg = require(path.join(root, "node_modules/ffmpeg-static"));
const mainPath = path.join(root, "src/mod/main.js");

function probe(file) {
  const result = spawnSync(ffmpeg, ["-hide_banner", "-i", file], { encoding: "utf8" });
  return `${result.stdout}\n${result.stderr}`;
}

function encrypt(buf, key) {
  const cipher = crypto.createCipheriv("aes-128-ctr", key, Buffer.alloc(16));
  return Buffer.concat([cipher.update(buf), cipher.final()]);
}

test("downloadTrack pipeline", async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ymdl-test-"));
  const userData = path.join(tmp, "userData");
  const outDir = path.join(tmp, "out");
  fs.mkdirSync(userData, { recursive: true });
  fs.mkdirSync(outDir, { recursive: true });

  const srcMp3 = path.join(tmp, "src.mp3");
  const srcFlac = path.join(tmp, "src.flac");
  const srcFlacMp4 = path.join(tmp, "src.flac.mp4");
  const coverJpg = path.join(tmp, "cover.jpg");
  execFileSync(ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "sine=frequency=440:duration=1", "-c:a", "libmp3lame", "-b:a", "192k", srcMp3]);
  execFileSync(ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "sine=frequency=440:duration=1", "-c:a", "flac", srcFlac]);
  execFileSync(ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "sine=frequency=440:duration=1", "-c:a", "flac", "-f", "mp4", srcFlacMp4]);
  execFileSync(ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "color=c=red:s=64x64", "-frames:v", "1", coverJpg]);

  const key = crypto.randomBytes(16);
  const keyHex = key.toString("hex");
  const mp3Raw = fs.readFileSync(srcMp3);
  const flacRaw = fs.readFileSync(srcFlac);
  const flacMp4Raw = fs.readFileSync(srcFlacMp4);
  const coverRaw = fs.readFileSync(coverJpg);
  const mp3Enc = encrypt(mp3Raw, key);
  const flacEnc = encrypt(flacRaw, key);
  const flacMp4Enc = encrypt(flacMp4Raw, key);

  const server = http.createServer((req, res) => {
    const routes = {
      "/track-mp3": mp3Enc,
      "/track-flac": flacEnc,
      "/track-flac-mp4": flacMp4Enc,
      "/track-mp3-raw": mp3Raw,
      "/track-flac-raw": flacRaw,
      "/cover.jpg": coverRaw,
    };
    if (routes[req.url]) {
      res.writeHead(200, { "content-type": "application/octet-stream", "content-length": routes[req.url].length });
      res.end(routes[req.url]);
      return;
    }
    if (req.url === "/empty") {
      res.writeHead(200, { "content-type": "application/octet-stream", "content-length": 10 });
      res.end(Buffer.alloc(10));
      return;
    }
    res.writeHead(404, { "content-type": "text/plain" });
    res.end("not found");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;

  const handlers = new Map();
  const mockElectron = {
    app: { getPath: () => userData, getName: () => "test" },
    ipcMain: {
      handle: (name, fn) => handlers.set(name, fn),
      on: (name, fn) => handlers.set(name, fn),
    },
    BrowserWindow: {
      getAllWindows: () => [],
      getFocusedWindow: () => null,
    },
    dialog: { showOpenDialog: async () => ({ canceled: true, filePaths: [] }) },
    shell: { openPath: async () => "" },
  };
  const originalLoad = Module._load;
  Module._load = function (request, parent, isMain) {
    if (request === "electron") return mockElectron;
    return originalLoad.apply(this, arguments);
  };

  const mainSource = fs.readFileSync(mainPath, "utf8").replace('mod_require("discordRPC");', "");
  const mainModule = new Module(mainPath, module);
  mainModule.filename = mainPath;
  mainModule.paths = Module._nodeModulePaths(path.dirname(mainPath));
  mainModule._compile(mainSource, mainPath);

  const settingsPath = path.join(userData, "mod_settings.json");
  const writeSettings = (overrides = {}) => {
    const current = fs.existsSync(settingsPath) ? JSON.parse(fs.readFileSync(settingsPath, "utf8")) : {};
    fs.writeFileSync(settingsPath, JSON.stringify({
      ...current,
      downloadFolderPath: outDir,
      "download/embedCover": true,
      "download/embedMetadata": true,
      "download/embedReplayGain": true,
      ...overrides,
    }, null, 2));
  };
  writeSettings();

  const handler = handlers.get("yandexMusicMod.downloadTrack");
  assert.ok(handler, "downloadTrack handler must be registered");
  const makeMeta = (id, title = "Тестовый трек") => ({
    id,
    title,
    version: "Remix",
    artists: [{ name: "Исполнитель А" }, { name: "Исполнитель Б" }],
    albums: [{ title: "Альбом", genre: "Pop", year: 2026, trackPosition: { index: 3, volume: 1 }, releaseDate: "2026-01-01" }],
    coverUri: `http://127.0.0.1:${port}/cover.jpg`,
  });

  try {
    await t.test("decrypts streaming mp3, embeds cover, metadata and ReplayGain", async () => {
      const events = [];
      const event = { sender: { isDestroyed: () => false, send: (channel, data) => events.push({ channel, data }) } };
      const res = await handler(event, {
        urls: [`http://127.0.0.1:${port}/track-mp3`],
        codec: "mp3",
        targetFormat: "mp3",
        targetBitrate: 320000,
        transport: "encraw",
        key: keyHex,
        r128: { i: -10.4, tp: -0.02 },
      }, makeMeta("1"), outDir);
      assert.equal(res.ok, true, res.error);
      assert.equal(res.format, "mp3");
      assert.ok(res.filePath.endsWith(".mp3"));
      const info = probe(res.filePath);
      assert.match(info, /Audio: mp3/);
      assert.match(info, /attached pic/);
      assert.match(info, /title\s*: Тестовый трек/);
      assert.match(info, /artist\s*: Исполнитель А, Исполнитель Б/);
      assert.match(info, /REPLAYGAIN_TRACK_GAIN/);
      assert.match(info, /-7\.60 dB/);
      const progressEvents = events.filter((e) => e.channel === "yandexMusicMod.downloadProgress" && e.data.trackId === "1");
      assert.ok(progressEvents.length > 0);
      assert.ok(progressEvents.some((e) => e.data.total === mp3Enc.length && e.data.loaded > 0));
    });

    await t.test("decrypts streaming flac with cover and metadata", async () => {
      const res = await handler({}, { urls: [`http://127.0.0.1:${port}/track-flac`], codec: "flac", targetFormat: "flac", transport: "encraw", key: keyHex }, makeMeta("2"), outDir);
      assert.equal(res.ok, true, res.error);
      assert.ok(res.filePath.endsWith(".flac"));
      const info = probe(res.filePath);
      assert.match(info, /Audio: flac/);
      assert.match(info, /attached pic/);
      assert.match(info, /title\s*: Тестовый трек/);
    });

    await t.test("converts flac-mp4 to flac", async () => {
      const res = await handler({}, { urls: [`http://127.0.0.1:${port}/track-flac-mp4`], codec: "flac-mp4", targetFormat: "flac", transport: "encraw", key: keyHex }, makeMeta("3"), outDir);
      assert.equal(res.ok, true, res.error);
      assert.ok(res.filePath.endsWith(".flac"));
      const info = probe(res.filePath);
      assert.match(info, /Audio: flac/);
      assert.match(info, /title\s*: Тестовый трек/);
    });

    await t.test("converts flac to mp3 320", async () => {
      const res = await handler({}, { urls: [`http://127.0.0.1:${port}/track-flac`], codec: "flac", targetFormat: "mp3", targetBitrate: 320000, transport: "encraw", key: keyHex }, makeMeta("4"), outDir);
      assert.equal(res.ok, true, res.error);
      assert.ok(res.filePath.endsWith(".mp3"));
      const info = probe(res.filePath);
      assert.match(info, /Audio: mp3/);
      assert.match(info, /320 kb\/s/);
    });

    await t.test("direct copy path skips ffmpeg when no metadata/cover requested", async () => {
      writeSettings({ "download/embedCover": false, "download/embedMetadata": false, "download/embedReplayGain": false });
      const res = await handler({}, { urls: [`http://127.0.0.1:${port}/track-mp3-raw`], codec: "mp3", targetFormat: "mp3", transport: "raw" }, makeMeta("5", "Direct copy"), outDir);
      assert.equal(res.ok, true, res.error);
      assert.deepEqual(fs.readFileSync(res.filePath), mp3Raw);
      writeSettings();
    });


    await t.test("continues without cover when cover URL is unavailable", async () => {
      const meta = makeMeta("10", "No Cover");
      meta.coverUri = `http://127.0.0.1:${port}/missing-cover.jpg`;
      const res = await handler({}, { url: `http://127.0.0.1:${port}/track-mp3-raw`, codec: "mp3", targetFormat: "mp3", transport: "raw" }, meta, outDir);
      assert.equal(res.ok, true, res.error);
      const info = probe(res.filePath);
      assert.match(info, /Audio: mp3/);
      assert.match(info, /title\s*: No Cover/);
      assert.doesNotMatch(info, /attached pic/);
    });

    await t.test("sanitizes dangerous characters in output filename", async () => {
      const meta = makeMeta("11", 'Bad/Name\\:*?"<>|');
      meta.artists = [{ name: "Art/ist" }];
      const res = await handler({}, { url: `http://127.0.0.1:${port}/track-mp3-raw`, codec: "mp3", targetFormat: "mp3", transport: "raw" }, meta, outDir);
      assert.equal(res.ok, true, res.error);
      assert.equal(path.dirname(res.filePath), outDir);
      assert.ok(!/[\\/:*?"<>|]/.test(path.basename(res.filePath)));
      assert.ok(fs.existsSync(res.filePath));
    });

    await t.test("settings IPC writes atomically and reads back", async () => {
      const setHandler = handlers.get("yandexMusicMod.setStorageValue");
      const getHandler = handlers.get("yandexMusicMod.getStorageValue");
      assert.equal(typeof setHandler, "function");
      assert.equal(typeof getHandler, "function");
      setHandler({}, "download/embedCover", false);
      assert.equal(await getHandler({}, "download/embedCover"), false);
      const stored = JSON.parse(fs.readFileSync(settingsPath, "utf8"));
      assert.equal(stored["download/embedCover"], false);
      assert.equal(fs.existsSync(`${settingsPath}.tmp`), false);
      writeSettings();
    });

    await t.test("openDevTools IPC opens detached tools for focused window", async () => {
      const openHandler = handlers.get("yandexMusicMod.openDevTools");
      assert.equal(typeof openHandler, "function");
      const calls = [];
      const originalGetFocusedWindow = mockElectron.BrowserWindow.getFocusedWindow;
      mockElectron.BrowserWindow.getFocusedWindow = () => ({ webContents: { openDevTools: (opts) => calls.push(opts) } });
      try {
        const res = await openHandler();
        assert.equal(res.success, true);
        assert.deepEqual(calls, [{ mode: "detach" }]);
      } finally {
        mockElectron.BrowserWindow.getFocusedWindow = originalGetFocusedWindow;
      }
    });

    await t.test("returns structured errors for bad input", async () => {
      const originalError = console.error;
      console.error = () => {};
      try {
      const badUrl = await handler({}, { codec: "mp3", targetFormat: "mp3" }, makeMeta("6"), outDir);
      assert.equal(badUrl.ok, false);
      assert.match(badUrl.error, /ссылк/i);

      const badKey = await handler({}, { url: `http://127.0.0.1:${port}/track-mp3`, codec: "mp3", targetFormat: "mp3", transport: "encraw", key: "abcd" }, makeMeta("7"), outDir);
      assert.equal(badKey.ok, false);
      assert.match(badKey.error, /ключ/i);

      const http404 = await handler({}, { url: `http://127.0.0.1:${port}/missing`, codec: "mp3", targetFormat: "mp3", transport: "raw" }, makeMeta("8"), outDir);
      assert.equal(http404.ok, false);
      assert.match(http404.error, /HTTP 404/);

      const empty = await handler({}, { url: `http://127.0.0.1:${port}/empty`, codec: "mp3", targetFormat: "mp3", transport: "raw" }, makeMeta("9"), outDir);
      assert.equal(empty.ok, false);
      assert.match(empty.error, /пустой/i);
      } finally {
        console.error = originalError;
      }
    });
  } finally {
    Module._load = originalLoad;
    server.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("real Yandex preview download (network, opt-in)", { skip: process.env.YANDEX_NETWORK_TESTS !== "1" }, async () => {
  // Запускается только с YANDEX_NETWORK_TESTS=1 и без HTTP(S)_PROXY,
  // чтобы проверить реальную подпись, расшифровку и ffmpeg на данных API.
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ymdl-net-"));
  const userData = path.join(tmp, "userData");
  fs.mkdirSync(userData, { recursive: true });
  const handlers = new Map();
  const mockElectron = {
    app: { getPath: () => userData, getName: () => "test" },
    ipcMain: { handle: (name, fn) => handlers.set(name, fn), on: (name, fn) => handlers.set(name, fn) },
    BrowserWindow: { getAllWindows: () => [], getFocusedWindow: () => null },
    dialog: { showOpenDialog: async () => ({ canceled: true, filePaths: [] }) },
    shell: { openPath: async () => "" },
  };
  const originalLoad = Module._load;
  Module._load = function (request, parent, isMain) {
    if (request === "electron") return mockElectron;
    return originalLoad.apply(this, arguments);
  };
  const mainSource = fs.readFileSync(mainPath, "utf8").replace('mod_require("discordRPC");', "");
  const mainModule = new Module(mainPath, module);
  mainModule.filename = mainPath;
  mainModule.paths = Module._nodeModulePaths(path.dirname(mainPath));
  mainModule._compile(mainSource, mainPath);
  try {
    const trackId = "431396";
    const ts = Math.floor(Date.now() / 1000);
    const sign = crypto.createHmac("sha256", "uVNvVMAvdrvjtwN0VlhEt2").update(`${ts}${trackId}losslessflacencraw`).digest("base64").slice(0, -1);
    const params = new URLSearchParams({ ts: String(ts), trackId, quality: "lossless", codecs: "flac", transports: "encraw", sign });
    const api = await fetch(`https://api.music.yandex.net/resources/v2/file-info?${params}`, {
      headers: {
        "X-Yandex-Music-Client": "YandexMusicDesktopAppLinux/5.132.0",
        "X-Yandex-Music-Frontend": "new",
        "X-Yandex-Music-Without-Invocation-Info": "1",
        "Accept-Language": "ru",
      },
    });
    assert.equal(api.status, 200);
    const info = { ...(await api.json()), targetFormat: "flac" };
    const res = await handlers.get("yandexMusicMod.downloadTrack")({}, info, { id: trackId, title: "Preview", artists: [{ name: "Artist" }], albums: [] }, tmp);
    assert.equal(res.ok, true, res.error);
    assert.match(probe(res.filePath), /Audio:/);
  } finally {
    Module._load = originalLoad;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
