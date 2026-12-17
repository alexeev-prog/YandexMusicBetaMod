import { $ } from "bun";
import path from "path";
import fs from "fs";

await $`bun run ui:build`;

const versionsDir = ".versions";
let targetVersion = process.env.YANDEX_MUSIC_VERSION;

if (!targetVersion && fs.existsSync(versionsDir)) {
  const versions = fs
    .readdirSync(versionsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && fs.existsSync(path.join(versionsDir, entry.name, "mod")))
    .map((entry) => ({
      name: entry.name,
      mtime: fs.statSync(path.join(versionsDir, entry.name, "mod")).mtimeMs,
    }))
    .sort((a, b) => b.mtime - a.mtime);
  targetVersion = versions[0]?.name;
}

if (!targetVersion) {
  console.error("Не найдена собранная версия в .versions. Сначала выполните bun start.");
  process.exit(1);
}

const modPath = path.join(versionsDir, targetVersion, "mod/app/yandexMusicMod/");
const sourcesPath = "src/mod/dist/";
fs.mkdirSync(modPath, { recursive: true });

function copyRecursively(src, dest) {
  const stats = fs.statSync(src);
  if (stats.isDirectory()) {
    fs.mkdirSync(dest, { recursive: true });
    for (const item of fs.readdirSync(src)) {
      copyRecursively(path.join(src, item), path.join(dest, item));
    }
  } else if (stats.isFile()) {
    fs.copyFileSync(src, dest);
    console.log(`Copied: ${path.relative(sourcesPath, src)}`);
  }
}

console.log(`Copying ${sourcesPath} -> ${modPath} (версия ${targetVersion})`);
copyRecursively(sourcesPath, modPath);

const rendererPath = path.join(modPath, "renderer.js");
if (fs.existsSync(rendererPath)) {
  const originalContent = fs.readFileSync(rendererPath, "utf8");
  fs.writeFileSync(rendererPath, `(function () {\n${originalContent}\n})();\n`, "utf8");
  console.log("Wrapped renderer.js");
} else {
  console.error("renderer.js not found in modPath after copying");
  process.exit(1);
}
