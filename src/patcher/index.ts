import * as fs from "node:fs";
import * as path from "node:path";

import { getStableBuild } from "./api";
import { processBuild } from "./patcher";
import type { AppBuild } from "~/types/AppBuild";

function readArg(name: string): string | undefined {
  const prefix = `--${name}=`;
  const arg = process.argv.find((item) => item.startsWith(prefix));
  return arg ? arg.slice(prefix.length) : undefined;
}

function resolveVersionFromFile(filePath: string): string {
  const match = path.basename(filePath).match(/(\d+\.\d+\.\d+)/);
  return match?.[1] ?? "local";
}

function createLocalBuild(filePath: string, version: string): AppBuild {
  const stats = fs.statSync(filePath);
  return {
    path: path.basename(filePath),
    localPath: path.resolve(filePath),
    hash: "",
    size: stats.size,
    releaseDate: new Date(stats.mtimeMs).toISOString(),
    updateProbability: 0,
    version,
    deprecatedVersions: "",
  };
}

function pickBuildForArch(builds: AppBuild[]): AppBuild {
  if (builds.length <= 1) return builds[0]!;

  const arch = process.arch === "arm64" ? "arm64" : "x64";
  const match = builds.find((build) => build.path.toLowerCase().includes(arch));
  return match ?? builds[0]!;
}

const localInstaller =
  readArg("installer") ?? process.env.YANDEX_MUSIC_INSTALLER ?? process.env.YANDEX_MUSIC_DEB;
const targetVersion = readArg("version") ?? process.env.YANDEX_MUSIC_VERSION;
const targetPlatform =
  readArg("platform") ??
  process.env.YANDEX_MUSIC_PLATFORM ??
  (process.env.YANDEX_MUSIC_DEB ? "linux" : process.platform);

let build: AppBuild | undefined;

if (localInstaller) {
  if (!fs.existsSync(localInstaller)) {
    console.error(`❌ Локальный установщик не найден: ${localInstaller}`);
    process.exit(1);
  }

  const version = targetVersion ?? resolveVersionFromFile(localInstaller);
  build = createLocalBuild(localInstaller, version);
  console.log(`📦 Используется локальный установщик ${localInstaller} (версия ${version})`);
} else {
  const stableBuild = await getStableBuild({ platform: targetPlatform, version: targetVersion });

  if (stableBuild.isErr()) {
    console.error(`❌ Не удалось получить сборку Яндекс Музыки: ${stableBuild.error.message}`);
    process.exit(1);
  }

  build = pickBuildForArch(stableBuild.value);
}

try {
  await processBuild(build);
} catch (error) {
  console.error("❌ Сборка мода завершилась с ошибкой:", error);
  process.exit(1);
}
