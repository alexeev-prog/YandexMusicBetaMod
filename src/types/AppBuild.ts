export type AppBuild = {
  path: string;
  hash: string;
  size: number;
  releaseDate: string;
  updateProbability: number;
  version: string;
  deprecatedVersions: string;
  /** Локальный установщик (.deb/.exe/.zip/.dmg), указанный через YANDEX_MUSIC_INSTALLER */
  localPath?: string;
};
