import * as fs from "node:fs";
import * as path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import asar from "asar";
const _7z = require("7zip-min");
import { $ } from "bun";

import { downloadBuild } from "./api";
import type { AppBuild } from "~/types/AppBuild";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, "..", "..");

const MOD_REPO_URL = "https://github.com/alexeev-prog/YandexMusicBetaMod";
const MOD_AUTHOR = "Alexeev Bronislav [github.com/alexeev-prog]";
const UPSTREAM_AUTHOR = "Stephanzion [github.com/Stephanzion]";

function findFileRecursive(
  directory: string,
  predicate: (name: string) => boolean,
  maxDepth = 10,
): string | null {
  if (maxDepth < 0 || !fs.existsSync(directory)) return null;

  const entries = fs.readdirSync(directory, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isFile() && predicate(entry.name)) return fullPath;
  }

  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name === "node_modules") continue;
    const found = findFileRecursive(path.join(directory, entry.name), predicate, maxDepth - 1);
    if (found) return found;
  }

  return null;
}

async function unpackArchive(archivePath: string, outputDir: string): Promise<void> {
  fs.mkdirSync(outputDir, { recursive: true });
  await _7z.unpack(archivePath, outputDir);
}

function extractDebDataArchive(debPath: string, outputPath: string): void {
  const buffer = fs.readFileSync(debPath);
  const magic = buffer.subarray(0, 8).toString("ascii");
  if (magic !== "!<arch>\n") {
    throw new Error("Файл не является ar-архивом .deb");
  }

  let offset = 8;
  while (offset + 60 <= buffer.length) {
    const header = buffer.subarray(offset, offset + 60).toString("ascii");
    const rawName = header.slice(0, 16).trim();
    const size = Number.parseInt(header.slice(48, 58).trim(), 10);
    offset += 60;

    if (!Number.isFinite(size) || size < 0) break;
    const content = buffer.subarray(offset, offset + size);
    offset += size;
    if (offset % 2 === 1) offset += 1;

    const memberName = rawName.replace(/\/$/, "");
    if (memberName.startsWith("data.tar")) {
      fs.writeFileSync(outputPath, content);
      return;
    }
  }

  throw new Error("В .deb-пакете не найден data.tar.*");
}

async function extractArchiveChain(archivePath: string, outputDir: string): Promise<void> {
  const stageDir = `${outputDir}-stage`;
  fs.rmSync(stageDir, { recursive: true, force: true });
  fs.mkdirSync(stageDir, { recursive: true });
  await unpackArchive(archivePath, stageDir);

  const nestedTar = findFileRecursive(stageDir, (name) => name === "data.tar" || name === "data.tar.xz" || name === "data.tar.gz", 2);
  if (nestedTar && fs.readdirSync(stageDir).length <= 3) {
    const nestedStage = `${outputDir}-stage2`;
    fs.rmSync(nestedStage, { recursive: true, force: true });
    fs.mkdirSync(nestedStage, { recursive: true });
    await unpackArchive(nestedTar, nestedStage);

    const deeperTar = findFileRecursive(nestedStage, (name) => name === "data.tar", 1);
    if (deeperTar) {
      fs.mkdirSync(outputDir, { recursive: true });
      await unpackArchive(deeperTar, outputDir);
    } else {
      fs.cpSync(nestedStage, outputDir, { recursive: true });
    }
    fs.rmSync(nestedStage, { recursive: true, force: true });
  } else {
    fs.cpSync(stageDir, outputDir, { recursive: true });
  }
  fs.rmSync(stageDir, { recursive: true, force: true });
}

async function extractInstaller(installerPath: string, extractDir: string): Promise<void> {
  const lower = installerPath.toLowerCase();

  if (lower.endsWith(".deb")) {
    const debDir = path.join(extractDir, "deb");
    fs.mkdirSync(debDir, { recursive: true });
    const dataArchive = path.join(debDir, "data.tar.xz");
    extractDebDataArchive(installerPath, dataArchive);

    const rootDir = path.join(extractDir, "root");
    await extractArchiveChain(dataArchive, rootDir);
    return;
  }

  await unpackArchive(installerPath, extractDir);
}

function patchText(
  source: string,
  pattern: RegExp,
  replacement: string,
  description: string,
  options: { required?: boolean; log?: (message: string) => void } = {},
): string {
  const flags = pattern.flags.includes("g") ? pattern.flags : `${pattern.flags}g`;
  const globalPattern = new RegExp(pattern.source, flags);
  const matched = globalPattern.test(source);

  if (!matched) {
    if (options.required) {
      throw new Error(`Не найден обязательный фрагмент для патча: ${description}`);
    }
    options.log?.(`⚠️   ${description}: шаблон не найден, пропуск`);
    return source;
  }

  options.log?.(`✔️   ${description}`);
  return source.replace(pattern, replacement);
}

function formatModVersion(): string {
  try {
    const packageJson = JSON.parse(fs.readFileSync(path.join(projectRoot, "package.json"), "utf8"));
    return String(packageJson.version ?? "0.0.0");
  } catch {
    return "0.0.0";
  }
}


function runBuildTool(command: string, args: string[], options: { cwd?: string } = {}): void {
  const result = spawnSync(command, args, {
    cwd: options.cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });

  if (result.error) {
    throw new Error(`Не удалось запустить ${command}: ${result.error.message}`);
  }
  if (result.status !== 0) {
    const output = `${result.stdout ?? ""}${result.stderr ?? ""}`.trim();
    throw new Error(`${command} ${args.join(" ")} завершился с кодом ${result.status}${output ? `:\n${output}` : ""}`);
  }
}

function directorySizeBytes(directory: string): number {
  let total = 0;
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) {
      total += directorySizeBytes(fullPath);
    } else if (entry.isFile()) {
      total += fs.statSync(fullPath).size;
    }
  }
  return total;
}

function buildDebPackage(
  buildModdedDir: string,
  version: string,
  modVersion: string,
  author: string,
  logProgress: (message: string) => void,
): string | null {
  const unpackedDir = path.join(buildModdedDir, "dist", "linux-unpacked");
  if (!fs.existsSync(unpackedDir)) return null;

  const distDir = path.join(buildModdedDir, "dist");
  const debPath = path.join(distDir, `YandexMusicMod-${version}-amd64.deb`);
  const stageDir = path.join(buildModdedDir, ".deb-stage");
  const controlDir = path.join(stageDir, "control");
  const dataExtraDir = path.join(stageDir, "data");

  fs.rmSync(stageDir, { recursive: true, force: true });
  fs.mkdirSync(controlDir, { recursive: true });
  fs.mkdirSync(path.join(dataExtraDir, "usr", "share", "applications"), { recursive: true });
  fs.mkdirSync(path.join(dataExtraDir, "usr", "share", "icons", "hicolor", "256x256", "apps"), {
    recursive: true,
  });

  try {
    const dataTarPath = path.join(stageDir, "data.tar");
    runBuildTool("tar", [
      "-C",
      unpackedDir,
      "--owner=0",
      "--group=0",
      "--numeric-owner",
      "-cf",
      dataTarPath,
      "--transform",
      "s,^\\./,./opt/Яндекс Музыка/,",
      ".",
    ]);

    const iconSource = path.join(buildModdedDir, "assets", "icon.png");
    if (fs.existsSync(iconSource)) {
      fs.copyFileSync(
        iconSource,
        path.join(dataExtraDir, "usr", "share", "icons", "hicolor", "256x256", "apps", "yandexmusicmod.png"),
      );
    }

    const desktopEntry = `[Desktop Entry]
Type=Application
Name=Яндекс Музыка (Mod)
Name[en]=Yandex Music Mod
Comment=Персональные рекомендации, подборки на любой случай и музыкальные новинки
Exec="/opt/Яндекс Музыка/yandexmusicmod" %U
Icon=yandexmusicmod
Terminal=false
Categories=AudioVideo;Audio;Player;
MimeType=x-scheme-handler/yandexmusic;
StartupWMClass=yandexmusicmod
`;
    fs.writeFileSync(
      path.join(dataExtraDir, "usr", "share", "applications", "yandexmusicmod.desktop"),
      desktopEntry,
    );

    runBuildTool("tar", [
      "-C",
      dataExtraDir,
      "--owner=0",
      "--group=0",
      "--numeric-owner",
      "-rf",
      dataTarPath,
      ".",
    ]);
    runBuildTool("xz", ["-T0", "-3", dataTarPath]);

    const installedSizeKb = Math.max(1, Math.ceil(directorySizeBytes(unpackedDir) / 1024));
    const control = `Package: yandexmusicmod
Version: ${version}
Section: sound
Priority: optional
Architecture: amd64
Maintainer: ${author}
Installed-Size: ${installedSizeKb}
Depends: libgtk-3-0, libnotify4, libnss3, libxss1, libxtst6, xdg-utils, libatspi2.0-0, libuuid1, libsecret-1-0
Recommends: libappindicator3-1
Homepage: ${MOD_REPO_URL}
Description: Яндекс Музыка с модификациями (версия мода ${modVersion})
 Десктопное приложение Яндекс Музыки с патчером и модификациями:
 тексты LRCLIB, фоны интерфейса, скачивание FLAC/MP3 и Discord Rich Presence.
`;
    fs.writeFileSync(path.join(controlDir, "control"), control);

    const postinst = `#!/bin/sh
set -e
if [ -x /usr/bin/update-desktop-database ]; then
  update-desktop-database -q /usr/share/applications || true
fi
if [ -x /usr/bin/gtk-update-icon-cache ]; then
  gtk-update-icon-cache -q /usr/share/icons/hicolor || true
fi
exit 0
`;
    const postrm = `#!/bin/sh
set -e
if [ -x /usr/bin/update-desktop-database ]; then
  update-desktop-database -q /usr/share/applications || true
fi
exit 0
`;
    fs.writeFileSync(path.join(controlDir, "postinst"), postinst, { mode: 0o755 });
    fs.writeFileSync(path.join(controlDir, "postrm"), postrm, { mode: 0o755 });
    fs.chmodSync(path.join(controlDir, "postinst"), 0o755);
    fs.chmodSync(path.join(controlDir, "postrm"), 0o755);

    runBuildTool("tar", [
      "-C",
      controlDir,
      "--owner=0",
      "--group=0",
      "--numeric-owner",
      "-cJf",
      path.join(stageDir, "control.tar.xz"),
      ".",
    ]);

    fs.writeFileSync(path.join(stageDir, "debian-binary"), "2.0\n");
    fs.rmSync(debPath, { force: true });
    runBuildTool("ar", ["rD", debPath, "debian-binary", "control.tar.xz", "data.tar.xz"], {
      cwd: stageDir,
    });
    logProgress(`📦 Собран .deb: ${debPath}`);
    return debPath;
  } finally {
    fs.rmSync(stageDir, { recursive: true, force: true });
  }
}

function copyReleaseArtifacts(buildModdedDir: string, build: AppBuild, logProgress: (message: string) => void) {
  const distDir = path.join(buildModdedDir, "dist");
  if (!fs.existsSync(distDir)) return;

  const modVersion = formatModVersion();
  const releaseDir = path.join(projectRoot, "release");
  fs.mkdirSync(releaseDir, { recursive: true });

  const artifactExtensions = [".AppImage", ".deb", ".rpm", ".exe", ".dmg", ".zip", ".tar.gz"];
  const files = fs.readdirSync(distDir);

  const copiedArtifacts = new Set<string>();
  for (const fileName of files) {
    if (!artifactExtensions.some((extension) => fileName.endsWith(extension))) continue;

    const sourcePath = path.join(distDir, fileName);
    if (!fs.statSync(sourcePath).isFile()) continue;

    const extension = artifactExtensions.find((item) => fileName.endsWith(item)) ?? path.extname(fileName);
    const lowerName = fileName.toLowerCase();
    const platform = lowerName.endsWith(".exe") || lowerName.endsWith(".zip")
      ? "windows"
      : lowerName.endsWith(".dmg")
        ? "macos"
        : "linux";
    const baseName = path.basename(fileName, extension);
    const archMatch = baseName.match(/(x86_64|amd64|x64|arm64|aarch64|universal)/i);
    const archRaw = archMatch?.[1]?.toLowerCase() ?? process.arch;
    const arch = archRaw === "amd64" || archRaw === "x64" ? "x86_64" : archRaw;
    const targetName = `YandexMusicMod-${build.version}-${modVersion}-${platform}-${arch}${extension}`;
    const targetPath = path.join(releaseDir, targetName);

    fs.copyFileSync(sourcePath, targetPath);
    copiedArtifacts.add(targetName);
    logProgress(`📦 Артефакт релиза: ${targetPath}`);
  }

  // Удаляем устаревшие артефакты той же версии Яндекс Музыки (например, от прошлой сборки мода).
  for (const existing of fs.readdirSync(releaseDir)) {
    if (!existing.startsWith(`YandexMusicMod-${build.version}-`)) continue;
    if (copiedArtifacts.has(existing)) continue;
    const existingPath = path.join(releaseDir, existing);
    if (fs.statSync(existingPath).isFile()) {
      fs.rmSync(existingPath, { force: true });
      logProgress(`🧹 Удалён устаревший артефакт: ${existing}`);
    }
  }
}

export async function processBuild(build: AppBuild): Promise<string[]> {
  const isMacOS = process.platform === "darwin";
  const buildDir = path.resolve(path.join(projectRoot, ".versions", build.version));
  const tempDir = path.join(buildDir, "temp");
  const buildBinaryPath = path.join(tempDir, build.localPath ? path.basename(build.localPath) : "build.bin");
  const extractDir = path.join(tempDir, "extracted");
  const buildSourceDir = path.join(buildDir, "src");
  const buildModdedDir = path.join(buildDir, "mod");
  const modSourcesDir = path.join(projectRoot, "src/mod");
  const modCompiledDir = path.join(projectRoot, "src/mod/dist");
  const progressArray: string[] = [];

  const logProgress = (message: string) => {
    progressArray.push(message);
    console.log(message);
  };

  try {
    if (fs.existsSync(buildDir)) {
      fs.rmSync(buildDir, { recursive: true, force: true });
    }

    fs.mkdirSync(buildDir, { recursive: true });
    fs.mkdirSync(tempDir, { recursive: true });
    fs.mkdirSync(extractDir, { recursive: true });
    fs.mkdirSync(buildSourceDir, { recursive: true });
    fs.mkdirSync(buildModdedDir, { recursive: true });

    logProgress(`[1] Preparing build ${build.version}`);

    if (build.localPath) {
      fs.copyFileSync(build.localPath, buildBinaryPath);
      logProgress(`✔️   Используется локальный файл ${build.localPath}`);
    } else {
      logProgress(`[1] Downloading build ${build.version}`);
      const downloadResult = await downloadBuild(build, buildBinaryPath);
      if (downloadResult.isErr()) {
        throw new Error(`Не удалось скачать сборку ${build.version}: ${downloadResult.error}`);
      }
      logProgress(`✔️   Done`);
    }

    logProgress(`[2] Extracting build ${build.version}`);
    try {
      await extractInstaller(buildBinaryPath, extractDir);
    } catch (error) {
      throw new Error(`Не удалось распаковать установщик ${build.version}: ${error}`);
    }
    logProgress(`✔️   Extracted`);

    logProgress(`[3] Finding and extracting app.asar`);

    const appAsarPath = findFileRecursive(extractDir, (name) => name === "app.asar");
    if (!appAsarPath) {
      throw new Error(`app.asar не найден внутри установщика ${build.version}`);
    }

    asar.extractAll(appAsarPath, buildSourceDir);
    logProgress(`✔️   Extracted app.asar from ${path.relative(extractDir, appAsarPath)}`);

    logProgress(`[4] Copying sources before modding`);
    fs.cpSync(buildSourceDir, buildModdedDir, { recursive: true });

    const originalIcon =
      findFileRecursive(path.join(extractDir, "root"), (name) => name === "icon.ico") ??
      findFileRecursive(extractDir, (name) => name === "icon.ico");
    const assetsDir = path.join(buildModdedDir, "assets");
    fs.mkdirSync(assetsDir, { recursive: true });

    if (originalIcon) {
      fs.copyFileSync(originalIcon, path.join(assetsDir, "icon.ico"));
    }
    fs.copyFileSync(path.join(projectRoot, "yaicon.png"), path.join(assetsDir, "icon.png"));
    if (isMacOS) {
      fs.copyFileSync(path.join(projectRoot, "yaicon.png"), path.join(assetsDir, "icon.icns"));
    }
    logProgress(`✔️   Done`);

    logProgress(`[5] Cleaning up temporary files`);
    fs.rmSync(tempDir, { recursive: true, force: true });
    logProgress(`✔️   Done`);

    logProgress(`[6] Patching app.asar`);
    const staticFiles = {
      packageJson: path.join(buildModdedDir, "package.json"),
      indexJs: path.join(buildModdedDir, "index.js"),
      preloadJs: path.join(buildModdedDir, "preload.js"),
    };

    for (const [name, filePath] of Object.entries(staticFiles)) {
      if (!fs.existsSync(filePath)) {
        throw new Error(`${name} не найден в исходниках сборки ${build.version}`);
      }
      logProgress(`✔️   Found ${name}`);
    }

    logProgress(`🛠️  Patch package.json`);
    const appPackageJson = JSON.parse(fs.readFileSync(staticFiles.packageJson, "utf8"));
    const rootPackageJson = JSON.parse(fs.readFileSync(path.join(projectRoot, "package.json"), "utf8"));

    appPackageJson.dependencies = appPackageJson.dependencies ?? {};
    appPackageJson.devDependencies = appPackageJson.devDependencies ?? {};

    const bannedDependencies = ["@yandex-chats/signer"];
    for (const section of ["dependencies", "devDependencies"] as const) {
      appPackageJson[section] = Object.fromEntries(
        Object.entries(appPackageJson[section]).filter(([key]) => !bannedDependencies.includes(key)),
      );
    }

    // Приватные пакеты Яндекса не опубликованы в npm, но уже лежат в app.asar.
    // Кладём их рядом с приложением и подключаем как локальные file-зависимости.
    const privateDependencyName = "@yandex-music-int/electron-certificate-verification";
    const privateDependencySource = path.join(buildModdedDir, "node_modules", privateDependencyName);
    if (fs.existsSync(privateDependencySource)) {
      const vendorRelativePath = path.join("vendor", "electron-certificate-verification");
      const vendorPath = path.join(buildModdedDir, vendorRelativePath);
      fs.rmSync(vendorPath, { recursive: true, force: true });
      fs.mkdirSync(path.dirname(vendorPath), { recursive: true });
      fs.cpSync(privateDependencySource, vendorPath, { recursive: true });
      appPackageJson.dependencies[privateDependencyName] = `file:./${vendorRelativePath.replaceAll("\\", "/")}`;
      logProgress(`✔️   Приватная зависимость перенесена в vendor: ${privateDependencyName}`);
    }

    const effectiveVersion =
      typeof appPackageJson.version === "string" && /^\d+\.\d+\.\d+/.test(appPackageJson.version)
        ? appPackageJson.version
        : build.version;

    appPackageJson.name = "YandexMusicMod";
    appPackageJson.desktopName = "yandexmusicmod.desktop";
    appPackageJson.author = `${MOD_AUTHOR} (fork of ${UPSTREAM_AUTHOR})`;
    appPackageJson.homepage = MOD_REPO_URL;
    appPackageJson.repository = { type: "git", url: `${MOD_REPO_URL}.git` };

    // Runtime-зависимости мода. electron и electron-builder фиксируем в devDependencies,
    // чтобы electron-builder собирал приложение той же версией Electron.
    for (const key of Object.keys(rootPackageJson.dependencies ?? {})) {
      appPackageJson.dependencies[key] = rootPackageJson.dependencies[key];
    }
    for (const key of ["electron", "electron-builder"]) {
      if (rootPackageJson.devDependencies?.[key]) {
        appPackageJson.devDependencies[key] = rootPackageJson.devDependencies[key];
      }
    }

    appPackageJson.build = {
      appId: "ru.yandex.desktop.music.mod",
      productName: "Яндекс Музыка",
      artifactName: "YandexMusicMod-${version}-${arch}.${ext}",
      directories: {
        output: "dist",
      },
      asar: true,
      asarUnpack: ["**/node_modules/ffmpeg-static/**"],
      win: {
        icon: "assets/icon.ico",
        requestedExecutionLevel: "requireAdministrator",
      },
      mac: {
        icon: "assets/icon.icns",
        category: "public.app-category.music",
        target: "default",
      },
      linux: {
        icon: "assets/icon.png",
        category: "AudioVideo",
        executableName: "yandexmusicmod",
        maintainer: "Alexeev Bronislav <alexeev.dev@mail.ru>",
        syncDesktopName: true,
        target: ["AppImage"],
      },
      extraResources: [
        {
          from: "assets/",
          to: "assets/",
          filter: ["**/*"],
        },
      ],
    };

    fs.writeFileSync(staticFiles.packageJson, JSON.stringify(appPackageJson, null, 2));
    logProgress(`✔️   Done`);

    logProgress(`🛠️  Applying patches to index.js`);
    let indexJsContents = fs.readFileSync(staticFiles.indexJs, "utf8");

    indexJsContents =
      `const yandexMusicMod_fs = require("fs");
const yandexMusicMod_path = require("path");
const yandexMusicMod_electron = require("electron");
const yandexMusicMod_appFolder = yandexMusicMod_electron.app.getPath("userData");
const yandexMusicMod_settingsFilePath = yandexMusicMod_path.join(yandexMusicMod_appFolder, "mod_settings.json");
let enableSystemToolbar = false;
try {
  enableSystemToolbar = JSON.parse(yandexMusicMod_fs.readFileSync(yandexMusicMod_settingsFilePath, "utf8"))["devtools/systemToolbar"] === true;
} catch (e) {}\n\n` + indexJsContents;

    indexJsContents = patchText(
      indexJsContents,
      /async check\(\)\s*\{\s*if \(this\.updateStatus === UpdateStatus\.INSTALLING\)/,
      "async check() {\n    return;\n    if (this.updateStatus === UpdateStatus.INSTALLING)",
      "Отключение проверки авто-обновлений или из-за отсутствия релизов форка",
      { log: logProgress },
    );

    indexJsContents = patchText(
      indexJsContents,
      /start\(\)\s*\{\s*this\.check\(\);\s*this\.updaterId = setInterval/,
      "start() {\n    return;\n    this.check();\n    this.updaterId = setInterval",
      "Отключение периодического таймера авто-обновлений",
      { log: logProgress },
    );

    indexJsContents = patchText(
      indexJsContents,
      /minWidth:\s*768/,
      "minWidth: 360",
      "minWidth 768 -> 360",
      { log: logProgress, required: true },
    );

    indexJsContents = patchText(
      indexJsContents,
      /minHeight:\s*650/,
      "minHeight: 550",
      "minHeight 650 -> 550",
      { log: logProgress, required: true },
    );

    indexJsContents = patchText(
      indexJsContents,
      /titleBarStyle:\s*["']hidden["']/,
      'titleBarStyle: !enableSystemToolbar ? "hidden" : "default"',
      "Настройка titleBarStyle",
      { log: logProgress, required: true },
    );

    indexJsContents = patchText(
      indexJsContents,
      /const window = new electron\.BrowserWindow\(\{\s+show:\s*false/,
      "const window = new electron.BrowserWindow({\n    show: true",
      "Показ окна без ожидания ready-to-show",
      { log: logProgress, required: true },
    );

    indexJsContents = patchText(
      indexJsContents,
      /const webPreferences = \{/,
      "const webPreferences = {\n    devTools: true,\n    backgroundThrottling: false,",
      "WebPreferences: devTools",
      { log: logProgress, required: true },
    );

    indexJsContents = patchText(
      indexJsContents,
      /webSecurity:\s*true/,
      "webSecurity: false",
      "webSecurity: false",
      { log: logProgress, required: true },
    );

    if (process.env.AUTO_OPEN_DEVTOOLS?.toLowerCase() === "true" && /return window/.test(indexJsContents)) {
      indexJsContents = indexJsContents.replace(
        /return window/,
        "window.webContents.openDevTools();\n  return window",
      );
      logProgress(`✔️   Автооткрытие DevTools`);
    }

    indexJsContents = patchText(
      indexJsContents,
      /window\.once\("ready-to-show", \(\) => \{/,
      `window.once("ready-to-show", () => {
    electron.globalShortcut.register("CommandOrControl+Shift+I", () => {
      const focusedWindow = electron.BrowserWindow.getFocusedWindow();
      if (focusedWindow) focusedWindow.webContents.toggleDevTools();
    });`,
      "Горячая клавиша DevTools",
      { log: logProgress },
    );

    const blockedAnalyticsUrls = [
      "https://yandex.ru/clck/*",
      "https://mc.yandex.ru/*",
      "https://api.music.yandex.net/dynamic-pages/trigger/*",
      "https://api.music.yandex.net/lyric-views",
      "https://log.strm.yandex.ru/*",
      "https://telemetry.music.yandex.net/*",
      "https://api.acquisition-gwe.plus.yandex.net/*",
      "https://api.events.plus.yandex.net/*",
      "https://events.plus.yandex.net/*",
      "https://plus.yandex.net/*",
      "https://yandex.ru/ads/*",
      "https://strm.yandex.ru/ping",
      "https://yandex.ru/an/*",
    ];

    const webRequestPatch = `window.webContents.session.webRequest.onBeforeRequest(
  { urls: ${JSON.stringify(blockedAnalyticsUrls)} },
  (details, callback) => callback({ cancel: true }),
);
window.webContents.session.webRequest.onBeforeSendHeaders(
  { urls: ["https://api.music.yandex.net/*"] },
  (details, callback) => {
    for (const header of ["x-yandex-music-device", "x-request-id"]) {
      delete details.requestHeaders[header];
    }
    callback({ requestHeaders: details.requestHeaders });
  },
);
return window`;

    if (/return window/.test(indexJsContents)) {
      indexJsContents = indexJsContents.replace(/return window/, webRequestPatch);
      logProgress(`✔️   Блокировка аналитики и заголовков`);
    } else {
      logProgress(`⚠️   "return window" не найден, блокировка аналитики пропущена`);
    }

    fs.writeFileSync(staticFiles.indexJs, indexJsContents);
    logProgress(`✔️   index.js пропатчен`);

    logProgress(`🛠️  Remove startup video intro`);
    const splashScreenPath = path.join(buildModdedDir, "app", "media", "splash_screen");
    if (fs.existsSync(splashScreenPath)) {
      fs.rmSync(splashScreenPath, { recursive: true, force: true });
      logProgress(`✔️   Splash screen removed`);
    } else {
      logProgress(`⚠️   Splash screen не найден, пропуск`);
    }

    logProgress(`🛠️  Building mod bundles`);
    console.log(`\n---- 🚧 Building renderer.js ----`);
    await $`bun ui:build`.cwd(projectRoot);

    console.log(`\n---- 🚧 Building preload.js ----`);
    const preloadBuildResult = await Bun.build({
      target: "browser",
      format: "cjs",
      sourcemap: "linked",
      minify: false,
      entrypoints: [path.join(modSourcesDir, "preload.ts")],
      outdir: modCompiledDir,
    });

    if (!preloadBuildResult.success) {
      throw new Error(`Не удалось собрать preload.js: ${preloadBuildResult.logs.join("\n")}`);
    }

    const originalPreload = fs.readFileSync(staticFiles.preloadJs, "utf8");
    const compiledPreload = fs.readFileSync(path.join(modCompiledDir, "preload.js"), "utf8");
    const preloadJsContents =
      originalPreload +
      `\n\n// yandexMusicMod preload.js\n(async () => {\n${compiledPreload}\n})();`;

    const discordRpcSource = fs.readFileSync(
      path.join(projectRoot, "src/mod/features/utils/discordRPC.js"),
      "utf8",
    );
    const mainSource = fs.readFileSync(path.join(modSourcesDir, "main.js"), "utf8");

    if (!mainSource.includes('mod_require("discordRPC");')) {
      throw new Error('В main.js не найден маркер mod_require("discordRPC");');
    }

    const mainSourceWithRpc = mainSource.replace('mod_require("discordRPC");', () => discordRpcSource);
    indexJsContents += `\n\n// yandexMusicMod main.js\n(async () => {\n${mainSourceWithRpc}\n})();\n`;
    logProgress(`✔️   main.js и discordRPC встроены в index.js`);

    fs.cpSync(modCompiledDir, path.join(buildModdedDir, "app", "yandexMusicMod"), {
      recursive: true,
    });

    const rendererJsPath = path.join(buildModdedDir, "app", "yandexMusicMod", "renderer.js");
    const rendererContents = fs.readFileSync(rendererJsPath, "utf8");
    fs.writeFileSync(rendererJsPath, `(function () {\n${rendererContents}\n})();\n`);

    const appPath = path.join(buildModdedDir, "app");
    const htmlFiles = (fs.readdirSync(appPath, { recursive: true }) as string[]).filter((file) =>
      file.endsWith(".html"),
    );

    for (const htmlFile of htmlFiles) {
      const fullHtmlPath = path.join(appPath, htmlFile);
      const htmlFileContents = fs.readFileSync(fullHtmlPath, "utf8");
      if (htmlFileContents.includes("/yandexMusicMod/renderer.js")) continue;

      const patchedHtml = htmlFileContents.replace(
        /<head([^>]*)>/i,
        `<head$1><script src="/yandexMusicMod/renderer.js"></script>\n<link rel="stylesheet" href="/yandexMusicMod/renderer.css">`,
      );

      if (patchedHtml !== htmlFileContents) {
        fs.writeFileSync(fullHtmlPath, patchedHtml);
      }
    }
    logProgress(`✔️   HTML-страницы пропатчены`);

    fs.writeFileSync(staticFiles.indexJs, indexJsContents);
    fs.writeFileSync(staticFiles.preloadJs, preloadJsContents);

    logProgress(`🛠️  Installing dependencies and building modded app`);
    await $`bun install`.cwd(buildModdedDir);

    const platformArgs = process.platform === "linux" ? ["--linux"] : [];
    await $`bunx electron-builder ${platformArgs} --publish never`.cwd(buildModdedDir);

    if (process.platform === "linux") {
      const modVersion = formatModVersion();
      buildDebPackage(buildModdedDir, effectiveVersion, modVersion, "Alexeev Bronislav <alexeev.dev@mail.ru>", logProgress);
    }

    copyReleaseArtifacts(buildModdedDir, { ...build, version: effectiveVersion }, logProgress);
    logProgress(`✔️   Done`);

    return progressArray;
  } finally {
    // Временные файлы уже удалены на шаге 4, но на случай ошибки на ранних шагах.
    if (fs.existsSync(tempDir)) {
      try {
        fs.rmSync(tempDir, { recursive: true, force: true });
      } catch {
        // ignore cleanup errors
      }
    }
  }
}
