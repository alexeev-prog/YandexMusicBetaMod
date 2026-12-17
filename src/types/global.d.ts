declare global {
  interface Window {
    yandexMusicMod: {
      platform: string;
      getStorageValue: (key: string) => Promise<any> | any;
      setStorageValue: (key: string, value: any) => void;
      onStorageChanged: (cb: (key: string, value: any) => void) => () => void;
      downloadTrack: (
        downloadInfo: any,
        trackMeta: any,
        customDownloadPath?: string,
      ) => Promise<{
        ok: boolean;
        error?: string;
        filePath?: string;
        fileName?: string;
        format?: string;
        codec?: string;
        bytes?: number;
        quality?: string;
      }>;
      openDownloadDirectory: () => Promise<{ success: boolean; error?: string }>;
      selectDownloadFolder: () => Promise<{ success: boolean; path: string | null }>;
      openFolder: (folderPath: string) => Promise<{ success: boolean; error?: string }>;
      openSettingsFolder: () => Promise<{ success: boolean; error?: string }>;
      openDevTools: () => Promise<{ success: boolean; error?: string }>;
      resetSettings: () => Promise<{ success: boolean }>;
      onDownloadProgress: (
        cb: (data: { trackId: string; loaded: number; total: number }) => void,
      ) => () => void;
      axios: (config: any) => Promise<{
        success: boolean;
        data?: any;
        error?: string;
        status?: number;
        statusText?: string;
        headers?: any;
      }>;
    };
    VERSION: string;
    __getPlayerState: () => any;
    musicDesktop?: {
      runtime?: {
        version?: string;
        platform?: string;
        branch?: string;
        deviceHostname?: string;
        deviceInfo?: Record<string, unknown>;
      };
    };
  }
}

export {};
