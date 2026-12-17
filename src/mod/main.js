const electron = require("electron");
const fs = require("fs");
const fsp = fs.promises;
const path = require("path");
const nodeCrypto = require("crypto");
const { spawn } = require("child_process");
const { Transform } = require("stream");
const { pipeline } = require("stream/promises");
const sanitize = require("sanitize-filename");
const axios = require("axios");

const appFolder = electron.app.getPath("userData");
const settingsFilePath = path.join(appFolder, "mod_settings.json");
const defaultDownloadPath = path.join(appFolder, "Downloads");
const USER_AGENT =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

function ensureDirSync(directory) {
  try {
    fs.mkdirSync(directory, { recursive: true });
  } catch (error) {
    console.error("[Mod] Failed to create directory:", directory, error);
  }
}

function readSettings() {
  try {
    const raw = fs.readFileSync(settingsFilePath, "utf8");
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function writeSettings(settings) {
  try {
    ensureDirSync(appFolder);
    const tempPath = `${settingsFilePath}.tmp`;
    const serialized = JSON.stringify(settings, null, 2);
    fs.writeFileSync(tempPath, serialized);
    try {
      fs.renameSync(tempPath, settingsFilePath);
    } catch {
      fs.writeFileSync(settingsFilePath, serialized);
      fs.rmSync(tempPath, { force: true });
    }
  } catch (error) {
    console.error("[Mod] Failed to write settings:", error);
  }
}

function initializeSettings() {
  ensureDirSync(appFolder);
  ensureDirSync(defaultDownloadPath);

  const settings = readSettings();
  let changed = false;

  if (!settings.downloadFolderPath) {
    settings.downloadFolderPath = defaultDownloadPath;
    changed = true;
  } else {
    ensureDirSync(settings.downloadFolderPath);
  }

  if (changed || !fs.existsSync(settingsFilePath)) {
    writeSettings(settings);
  }
}

initializeSettings();

function notifyStorageUpdated(key, value) {
  for (const window of electron.BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) {
      window.webContents.send("yandexMusicMod.storageValueUpdated", key, value);
    }
  }
}

electron.ipcMain.handle("yandexMusicMod.getStorageValue", (_ev, key) => {
  const settings = readSettings();
  return settings[key] !== undefined ? settings[key] : null;
});

electron.ipcMain.on("yandexMusicMod.setStorageValue", (_ev, key, value) => {
  const settings = readSettings();
  settings[key] = value;
  writeSettings(settings);
  notifyStorageUpdated(key, value);
});

electron.ipcMain.handle("yandexMusicMod.selectDownloadFolder", async () => {
  const result = await electron.dialog.showOpenDialog({
    properties: ["openDirectory", "createDirectory"],
    title: "Выберите папку для загрузки треков",
  });

  if (result.canceled || !result.filePaths.length) {
    return { success: false, path: null };
  }

  return { success: true, path: result.filePaths[0] };
});

async function openDirectory(folderPath) {
  if (!folderPath) {
    return { success: false, error: "Путь к папке не указан" };
  }

  try {
    ensureDirSync(folderPath);
    const errorMessage = await electron.shell.openPath(folderPath);
    if (errorMessage) {
      return { success: false, error: errorMessage };
    }
    return { success: true };
  } catch (error) {
    console.error("[Mod] Failed to open folder:", error);
    return { success: false, error: String(error && error.message ? error.message : error) };
  }
}

electron.ipcMain.handle("yandexMusicMod.openFolder", async (_ev, folderPath) => openDirectory(folderPath));

electron.ipcMain.handle("yandexMusicMod.openDownloadDirectory", async () => {
  const settings = readSettings();
  return openDirectory(settings.downloadFolderPath || defaultDownloadPath);
});

electron.ipcMain.handle("yandexMusicMod.openSettingsFolder", async () => openDirectory(appFolder));

electron.ipcMain.handle("yandexMusicMod.openDevTools", async () => {
  const windows = electron.BrowserWindow.getAllWindows().filter((window) => window && !window.isDestroyed());
  const target = electron.BrowserWindow.getFocusedWindow() || windows[0];
  if (!target) return { success: false, error: "Окно приложения не найдено" };
  target.webContents.openDevTools({ mode: "detach" });
  return { success: true };
});

electron.ipcMain.handle("yandexMusicMod.resetSettings", async () => {
  writeSettings({ downloadFolderPath: defaultDownloadPath });
  notifyStorageUpdated("__settings_reset__", true);
  return { success: true };
});

function getFfmpegPath() {
  const ffmpegStatic = String(require("ffmpeg-static"));
  const unpackedPath = ffmpegStatic.replaceAll("app.asar", "app.asar.unpacked");
  if (fs.existsSync(unpackedPath)) return unpackedPath;
  if (fs.existsSync(ffmpegStatic)) return ffmpegStatic;
  return unpackedPath;
}

function runProcess(binary, args, options = {}) {
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawn(binary, args, {
        windowsHide: true,
        ...options,
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch (error) {
      reject(error);
      return;
    }

    let stdout = "";
    let stderr = "";

    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) {
        resolve({ stdout, stderr });
      } else {
        reject(new Error(`ffmpeg exited with code ${code}: ${stderr.slice(-2000)}`));
      }
    });
  });
}

function createDecryptor(key) {
  if (typeof key !== "string" || !/^[0-9a-f]+$/i.test(key) || key.length !== 32) {
    throw new Error("Некорректный ключ расшифровки");
  }
  return nodeCrypto.createDecipheriv("aes-128-ctr", Buffer.from(key, "hex"), Buffer.alloc(16));
}

async function downloadAudioToFile(url, destination, { key, onProgress } = {}) {
  const response = await axios.get(url, {
    responseType: "stream",
    timeout: 180_000,
    maxRedirects: 5,
    headers: {
      "User-Agent": USER_AGENT,
      Accept: "*/*",
      "Accept-Encoding": "identity",
    },
    validateStatus: () => true,
  });

  if (response.status !== 200) {
    response.data?.destroy?.();
    throw new Error(`Сервер вернул HTTP ${response.status}`);
  }

  const total = Number(response.headers?.["content-length"]) || 0;
  let loaded = 0;
  let lastProgressAt = 0;
  const progress = new Transform({
    transform(chunk, _encoding, callback) {
      loaded += chunk.length;
      const now = Date.now();
      if (onProgress && (now - lastProgressAt > 120 || (total > 0 && loaded >= total))) {
        lastProgressAt = now;
        onProgress(loaded, total);
      }
      callback(null, chunk);
    },
  });

  const streams = [response.data, progress];
  if (key) streams.push(createDecryptor(key));
  streams.push(fs.createWriteStream(destination));

  try {
    await pipeline(...streams);
  } catch (error) {
    response.data?.destroy?.();
    throw error;
  }

  return { bytes: loaded, total };
}

function truncateUtf8(value, maxBytes) {
  let result = "";
  let bytes = 0;
  for (const char of value) {
    const charBytes = Buffer.byteLength(char);
    if (bytes + charBytes > maxBytes) break;
    result += char;
    bytes += charBytes;
  }
  return result;
}

function getDownloadUrl(downloadInfo) {
  if (!downloadInfo) return null;
  if (typeof downloadInfo.url === "string" && downloadInfo.url.length > 0) return downloadInfo.url;
  if (Array.isArray(downloadInfo.urls) && typeof downloadInfo.urls[0] === "string") return downloadInfo.urls[0];
  return null;
}

function resolveCodecInfo(codec, targetFormat, targetBitrate) {
  const normalizedCodec = String(codec || "mp3").toLowerCase();
  const bitrate = Number.isFinite(Number(targetBitrate)) ? Number(targetBitrate) : undefined;
  const mp3Transcode = () => {
    const kbps = bitrate ? Math.max(64, Math.min(320, Math.round(bitrate / 1000))) : 192;
    return {
      extension: ".mp3",
      format: "mp3",
      audioArgs: ["-c:a", "libmp3lame", "-b:a", `${kbps}k`],
      formatArgs: [],
    };
  };

  if (normalizedCodec.includes("flac")) {
    if (targetFormat === "mp3") return mp3Transcode();
    const fromMp4 = normalizedCodec.includes("mp4");
    return {
      extension: ".flac",
      format: "flac",
      audioArgs: fromMp4 ? ["-c:a", "flac", "-compression_level", "8"] : ["-c:a", "copy"],
      formatArgs: fromMp4 ? ["-f", "flac"] : [],
    };
  }

  if (normalizedCodec.includes("mp3") && targetFormat !== "flac") {
    return { extension: ".mp3", format: "mp3", audioArgs: ["-c:a", "copy"], formatArgs: [] };
  }

  if (targetFormat === "mp3") return mp3Transcode();

  if (normalizedCodec.startsWith("aac") || normalizedCodec.startsWith("he-aac")) {
    const fromMp4 = normalizedCodec.includes("mp4");
    return {
      extension: fromMp4 ? ".m4a" : ".aac",
      format: "aac",
      audioArgs: ["-c:a", "copy"],
      formatArgs: [],
    };
  }

  return { extension: ".mp3", format: "mp3", audioArgs: ["-c:a", "copy"], formatArgs: [] };
}

function buildMetadataArgs(trackMeta, { replayGain = false, r128 = null } = {}) {
  const args = [];
  const meta = trackMeta && typeof trackMeta === "object" ? trackMeta : {};
  const artists = Array.isArray(meta.artists)
    ? meta.artists
        .map((artist) => (typeof artist === "string" ? artist : artist && artist.name))
        .filter((name) => typeof name === "string" && name.trim().length > 0)
    : [];
  const album = Array.isArray(meta.albums) && meta.albums[0] ? meta.albums[0] : {};
  const version = meta.version || meta.versionTitle;

  const add = (key, value) => {
    if (value === undefined || value === null) return;
    const stringValue = String(value).replace(/\0/g, "").trim();
    if (!stringValue) return;
    args.push("-metadata", `${key}=${stringValue}`);
  };

  add("title", meta.title);
  add("subtitle", version);
  add("artist", artists.join(", "));
  add("album_artist", artists.join(", "));
  add("album", album.title);
  add("genre", album.genre || meta.genre);
  add("date", album.year || (typeof album.releaseDate === "string" ? album.releaseDate.slice(0, 4) : undefined));
  add("track", album.trackPosition && album.trackPosition.index);
  add("disc", album.trackPosition && album.trackPosition.volume);
  if (meta.id) add("comment", `https://music.yandex.ru/track/${meta.id}`);
  add("encoded_by", "YandexMusicMod");

  if (replayGain && r128 && typeof r128 === "object") {
    const integrated = Number(r128.i);
    const truePeak = Number(r128.tp);
    if (Number.isFinite(integrated)) {
      const gainDb = -18 - integrated;
      add("REPLAYGAIN_TRACK_GAIN", `${gainDb.toFixed(2)} dB`);
      add("REPLAYGAIN_REFERENCE_LOUDNESS", "89.0 dB");
      if (Number.isFinite(truePeak)) {
        add("REPLAYGAIN_TRACK_PEAK", Math.pow(10, truePeak / 20).toFixed(4));
      }
    }
  }

  return args;
}

async function downloadCover(trackMeta, coverTempPath) {
  const meta = trackMeta && typeof trackMeta === "object" ? trackMeta : {};
  const coverUri = meta.coverUri || (Array.isArray(meta.albums) && meta.albums[0] && meta.albums[0].coverUri);
  if (!coverUri) return false;

  let url = String(coverUri);
  if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
  url = url.replaceAll("%%", "orig");

  const response = await axios.get(url, {
    responseType: "arraybuffer",
    timeout: 15_000,
    maxRedirects: 5,
    headers: { "User-Agent": USER_AGENT, Accept: "image/*" },
    validateStatus: () => true,
  });

  if (response.status !== 200 || !response.data || response.data.byteLength < 32) return false;

  await fsp.writeFile(coverTempPath, Buffer.from(response.data));
  return true;
}

function buildFfmpegArgs({ inputPath, coverPath, outputPath, codecInfo, metadataArgs, embedMetadata }) {
  const args = ["-hide_banner", "-loglevel", "error", "-y", "-i", inputPath];
  const hasCover = Boolean(coverPath);

  if (hasCover) {
    args.push("-i", coverPath, "-map", "0:a:0", "-map", "1:v:0");
  } else {
    args.push("-map", "0:a:0");
  }

  args.push(...codecInfo.audioArgs);

  if (hasCover) {
    args.push("-c:v", "mjpeg", "-disposition:v:0", "attached_pic");
  }

  if (embedMetadata) {
    args.push(...metadataArgs);
  }

  if (codecInfo.extension === ".mp3") {
    args.push("-id3v2_version", "3");
  }

  args.push(...codecInfo.formatArgs);
  args.push(outputPath);
  return args;
}

electron.ipcMain.handle(
  "yandexMusicMod.downloadTrack",
  async (event, downloadInfo, trackMeta, customDownloadPath = null) => {
    const tempFiles = [];
    const trackIdForLog = trackMeta && trackMeta.id ? String(trackMeta.id) : "unknown";

    try {
      const url = getDownloadUrl(downloadInfo);
      if (!url) throw new Error("Не найдена ссылка на аудиофайл");

      const settings = readSettings();
      const saveFolder = path.resolve(
        String(customDownloadPath || settings.downloadFolderPath || defaultDownloadPath),
      );
      await fsp.mkdir(saveFolder, { recursive: true });

      const embedCover = settings["download/embedCover"] !== false;
      const embedMetadata = settings["download/embedMetadata"] !== false;
      const embedReplayGain = settings["download/embedReplayGain"] !== false;
      const targetFormat = downloadInfo && downloadInfo.targetFormat;
      const targetBitrate = downloadInfo && downloadInfo.targetBitrate;
      const codecInfo = resolveCodecInfo(downloadInfo && downloadInfo.codec, targetFormat, targetBitrate);

      const meta = trackMeta && typeof trackMeta === "object" ? trackMeta : {};
      const artistNames = Array.isArray(meta.artists)
        ? meta.artists
            .map((artist) => (typeof artist === "string" ? artist : artist && artist.name))
            .filter(Boolean)
            .join(", ")
        : "";
      const version = meta.version || meta.versionTitle;
      const titleWithVersion = [meta.title, version ? `(${version})` : ""]
        .filter((part) => typeof part === "string" && part.trim().length > 0)
        .join(" ");
      const rawName = [artistNames, titleWithVersion]
        .filter((part) => typeof part === "string" && part.trim().length > 0)
        .join(" - ");
      const safeBase = truncateUtf8(
        (sanitize(rawName).trim() || `track-${meta.id || Date.now()}`).replace(/[. ]+$/g, ""),
        180,
      );
      const finalPath = path.join(saveFolder, `${safeBase}${codecInfo.extension}`);

      const randomSuffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const rawTempPath = path.join(saveFolder, `.ym-audio-${randomSuffix}.bin`);
      const coverTempPath = path.join(saveFolder, `.ym-cover-${randomSuffix}.img`);
      const outputTempPath = path.join(saveFolder, `.ym-output-${randomSuffix}${codecInfo.extension}`);
      tempFiles.push(rawTempPath, coverTempPath, outputTempPath);

      const requiresDecryption =
        (downloadInfo && downloadInfo.transport === "encraw") ||
        Boolean(downloadInfo && downloadInfo.key);
      if (requiresDecryption && !downloadInfo.key) {
        throw new Error("Не получен ключ расшифровки трека");
      }

      const sender = event && event.sender;
      const sendProgress = (loaded, total) => {
        if (!sender || sender.isDestroyed()) return;
        sender.send("yandexMusicMod.downloadProgress", {
          trackId: trackIdForLog,
          loaded,
          total,
        });
      };

      const downloadResult = await downloadAudioToFile(url, rawTempPath, {
        key: requiresDecryption ? downloadInfo.key : undefined,
        onProgress: sendProgress,
      });

      if (downloadResult.bytes < 64) throw new Error("Получен пустой аудиофайл");

      const metadataArgs = buildMetadataArgs(meta, {
        replayGain: embedReplayGain,
        r128: downloadInfo && downloadInfo.r128,
      });
      const isDirectCopy =
        !embedCover &&
        !embedMetadata &&
        codecInfo.audioArgs.join(",") === "-c:a,copy" &&
        codecInfo.formatArgs.length === 0;

      if (isDirectCopy) {
        await fsp.rm(finalPath, { force: true }).catch(() => {});
        await fsp.rename(rawTempPath, finalPath);
      } else {
        let coverPath = null;
        if (embedCover) {
          try {
            if (await downloadCover(meta, coverTempPath)) {
              coverPath = coverTempPath;
            }
          } catch (error) {
            console.warn("[Download] Cover download failed, continuing without cover:", error);
          }
        }

        const ffmpegPath = getFfmpegPath();
        if (!fs.existsSync(ffmpegPath)) {
          throw new Error(`ffmpeg не найден по пути ${ffmpegPath}`);
        }

        const runFfmpeg = async (withCover) => {
          const args = buildFfmpegArgs({
            inputPath: rawTempPath,
            coverPath: withCover ? coverPath : null,
            outputPath: outputTempPath,
            codecInfo,
            metadataArgs,
            embedMetadata,
          });
          await runProcess(ffmpegPath, args);
        };

        try {
          await runFfmpeg(Boolean(coverPath));
        } catch (error) {
          if (coverPath) {
            console.warn("[Download] ffmpeg failed with cover, retrying without cover:", error);
            await runFfmpeg(false);
          } else {
            throw error;
          }
        }

        if (!fs.existsSync(outputTempPath) || fs.statSync(outputTempPath).size < 64) {
          throw new Error("ffmpeg не создал итоговый файл");
        }

        await fsp.rm(finalPath, { force: true }).catch(() => {});
        await fsp.rename(outputTempPath, finalPath);
      }

      return {
        ok: true,
        filePath: finalPath,
        fileName: path.basename(finalPath),
        format: codecInfo.format,
        codec: downloadInfo && downloadInfo.codec,
        bytes: downloadResult.bytes,
        quality: downloadInfo && downloadInfo.quality,
      };
    } catch (error) {
      console.error("[Download] Failed:", error);
      return { ok: false, error: String(error && error.message ? error.message : error) };
    } finally {
      for (const file of tempFiles) {
        try {
          await fsp.rm(file, { force: true });
        } catch {
          // ignore cleanup errors
        }
      }
    }
  },
);

electron.ipcMain.handle("yandexMusicMod.axios", async (_ev, config) => {
  try {
    const client = axios.create({ validateStatus: () => true });
    const response = await client(config);

    return {
      success: true,
      data: response.data,
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
    };
  } catch (error) {
    return {
      success: false,
      error: String(error && error.message ? error.message : error),
    };
  }
});

// Discord RPC (из-за того, что main.js не бандлится, а просто добавляется в оригинальный index.js,
// импорты приходится делать вручную. Строчка ниже заменится на содержимое discordRPC.js)
mod_require("discordRPC");
