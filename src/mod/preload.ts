// @ts-nocheck

const modPlatform = typeof process !== "undefined" ? process.platform : "linux";

const storageListeners = new Set<(key: string, value: any) => void>();
let storageListenerInstalled = false;
const downloadProgressListeners = new Set<(data: any) => void>();
let downloadProgressListenerInstalled = false;

function installStorageListener() {
  if (storageListenerInstalled) return;
  storageListenerInstalled = true;
  electron.ipcRenderer.on("yandexMusicMod.storageValueUpdated", (_e, key, value) => {
    for (const listener of [...storageListeners]) {
      try {
        listener(key, value);
      } catch (error) {
        console.error("[YandexMusicMod] Storage listener failed:", error);
      }
    }
  });
}

function installDownloadProgressListener() {
  if (downloadProgressListenerInstalled) return;
  downloadProgressListenerInstalled = true;
  electron.ipcRenderer.on("yandexMusicMod.downloadProgress", (_e, data) => {
    for (const listener of [...downloadProgressListeners]) {
      try {
        listener(data);
      } catch (error) {
        console.error("[YandexMusicMod] Download progress listener failed:", error);
      }
    }
  });
}

electron.contextBridge.exposeInMainWorld("yandexMusicMod", {
  platform: modPlatform,
  getStorageValue: (key: string) => electron.ipcRenderer.invoke("yandexMusicMod.getStorageValue", key),
  setStorageValue: (key: string, value: any) => electron.ipcRenderer.send("yandexMusicMod.setStorageValue", key, value),
  onStorageChanged: (cb: Function) => {
    if (typeof cb !== "function") return () => {};
    installStorageListener();
    const listener = (key: string, value: any) => cb(key, value);
    storageListeners.add(listener);
    return () => storageListeners.delete(listener);
  },
  downloadTrack: (downloadInfo: any, trackMeta: any, customDownloadPath?: string) =>
    electron.ipcRenderer.invoke("yandexMusicMod.downloadTrack", downloadInfo, trackMeta, customDownloadPath),
  openDownloadDirectory: () => electron.ipcRenderer.invoke("yandexMusicMod.openDownloadDirectory"),
  selectDownloadFolder: () => electron.ipcRenderer.invoke("yandexMusicMod.selectDownloadFolder"),
  openFolder: (folderPath: string) => electron.ipcRenderer.invoke("yandexMusicMod.openFolder", folderPath),
  openSettingsFolder: () => electron.ipcRenderer.invoke("yandexMusicMod.openSettingsFolder"),
  openDevTools: () => electron.ipcRenderer.invoke("yandexMusicMod.openDevTools"),
  resetSettings: () => electron.ipcRenderer.invoke("yandexMusicMod.resetSettings"),
  axios: (config: any) => electron.ipcRenderer.invoke("yandexMusicMod.axios", config),
  onDownloadProgress: (cb: Function) => {
    if (typeof cb !== "function") return () => {};
    installDownloadProgressListener();
    const listener = (data: any) => cb(data);
    downloadProgressListeners.add(listener);
    return () => downloadProgressListeners.delete(listener);
  },
});
