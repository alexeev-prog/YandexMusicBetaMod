import axios from "axios";
import yaml from "js-yaml";
import { createHash } from "node:crypto";
import { z } from "zod";
import { ok, err, Result } from "neverthrow";

import type { AppBuild } from "~/types/AppBuild";

const UPDATE_DOMAIN = "https://music-desktop-application.s3.yandex.net";
const UPDATE_PATH = "stable";

const UpdateInfoSchema = z.object({
  files: z.array(
    z.object({
      url: z.string(),
      sha512: z.string(),
      size: z.number(),
    }),
  ),
  releaseDate: z.string().optional(),
  updateProbability: z.number().optional(),
  version: z.string(),
  commonConfig: z
    .object({
      DEPRECATED_VERSIONS: z.string().optional(),
    })
    .optional(),
});

export type SupportedPlatform = "win32" | "darwin" | "linux";

export function getBuildManifestName(platform: NodeJS.Platform = process.platform): string {
  if (platform === "darwin") return "latest-mac.yml";
  if (platform === "linux") return "latest-linux.yml";
  return "latest.yml";
}

function resolvePlatform(platform?: string): SupportedPlatform {
  if (platform === "linux" || platform === "darwin" || platform === "win32") return platform;
  if (process.platform === "linux" || process.platform === "darwin" || process.platform === "win32") {
    return process.platform;
  }
  return "win32";
}

function versionedFileUrl(fileUrl: string, fromVersion: string, toVersion: string): string | null {
  if (!fileUrl.includes(fromVersion)) return null;
  return fileUrl.replaceAll(fromVersion, toVersion);
}

async function remoteFileExists(url: string): Promise<boolean> {
  try {
    const response = await axios.head(url, { timeout: 15_000, validateStatus: () => true });
    return response.status === 200;
  } catch {
    return false;
  }
}

export async function getStableBuild(
  options: { platform?: string; version?: string } = {},
): Promise<Result<AppBuild[], Error>> {
  const platform = resolvePlatform(options.platform);
  const manifestName = getBuildManifestName(platform);

  try {
    const response = await axios.get(`${UPDATE_DOMAIN}/${UPDATE_PATH}/${manifestName}`, {
      responseType: "text",
      timeout: 30_000,
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
      },
    });

    const rawInfo = yaml.load(response.data);
    const parseResult = UpdateInfoSchema.safeParse(rawInfo);
    if (!parseResult.success) {
      return err(parseResult.error as Error);
    }

    const info = parseResult.data;
    const requestedVersion = options.version?.trim();
    const files = info.files
      .map((file) => ({
        path: file.url,
        hash: file.sha512,
        size: file.size,
        releaseDate: info.releaseDate ?? "",
        updateProbability: info.updateProbability ?? 0,
        version: info.version,
        deprecatedVersions: info.commonConfig?.DEPRECATED_VERSIONS ?? "",
      }))
      .filter(Boolean) as AppBuild[];

    if (!requestedVersion || requestedVersion === info.version) {
      return ok(files);
    }

    // В манифесте всегда лежит только актуальная версия. Для старой версии
    // пробуем явно собрать имя файла и проверить, что он ещё доступен на CDN.
    const versioned: AppBuild[] = [];
    for (const file of files) {
      const candidatePath = versionedFileUrl(file.path, info.version, requestedVersion);
      if (!candidatePath) continue;

      const exists = await remoteFileExists(`${UPDATE_DOMAIN}/${UPDATE_PATH}/${candidatePath}`);
      if (!exists) continue;

      versioned.push({ ...file, path: candidatePath, version: requestedVersion });
    }

    if (versioned.length === 0) {
      return err(
        new Error(
          `Версия Яндекс Музыки ${requestedVersion} недоступна на сервере обновлений. ` +
            `Актуальная версия: ${info.version}. Укажите локальный установщик через YANDEX_MUSIC_INSTALLER.`,
        ),
      );
    }

    return ok(versioned);
  } catch (error) {
    return err(error as Error);
  }
}

export async function downloadBuild(build: AppBuild, filePath: string): Promise<Result<void, Error>> {
  try {
    const response = await axios.get(`${UPDATE_DOMAIN}/${UPDATE_PATH}/${build.path}`, {
      responseType: "arraybuffer",
      timeout: 300_000,
      maxRedirects: 5,
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
      },
    });

    const data = Buffer.from(response.data);

    if (build.hash) {
      const actualHash = createHash("sha512").update(data).digest("base64");
      if (actualHash !== build.hash) {
        return err(new Error(`Контрольная сумма sha512 не совпадает для ${build.path}`));
      }
    }

    await Bun.write(filePath, data);
    return ok();
  } catch (error) {
    return err(error as Error);
  }
}
