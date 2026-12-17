import * as fs from "node:fs";
import * as path from "node:path";
import { prettifyDirectory } from "~/patcher/prettier";

const versionsDir = ".versions";
let targetVersion = process.env.YANDEX_MUSIC_VERSION;

if (!targetVersion && fs.existsSync(versionsDir)) {
  const versions = fs
    .readdirSync(versionsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => ({
      name: entry.name,
      mtime: fs.statSync(path.join(versionsDir, entry.name)).mtimeMs,
    }))
    .sort((a, b) => b.mtime - a.mtime);
  targetVersion = versions[0]?.name;
}

if (!targetVersion) {
  console.error("Не найдена версия в .versions");
  process.exit(1);
}

const modPath = path.join(versionsDir, targetVersion, "mod");
await prettifyDirectory(modPath);
