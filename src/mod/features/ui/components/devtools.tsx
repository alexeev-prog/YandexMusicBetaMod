import { useCallback, useEffect, useState } from "react";

import { ExpandableCard } from "@ui/components/ui/expandable-card";
import { Label } from "@ui/components/ui/label";
import { Switch } from "@ui/components/ui/switch";
import { Button } from "@ui/components/ui/button";
import { Alert, AlertDescription } from "@ui/components/ui/alert";
import { getClientHeader, getOAuthToken } from "~/mod/features/utils/api";
import { getTrackMeta } from "~/mod/features/utils/player";
import { toast } from "sonner";

import { Info, Code, Copy, ExternalLink, RefreshCw, Trash2, Activity } from "lucide-react";

interface Diagnostics {
  timestamp: string;
  modVersion: string;
  platform: string;
  clientHeader: string;
  authorized: boolean;
  appVersion?: string;
  runtimePlatform?: string;
  track: unknown;
  storage: Record<string, unknown>;
}

async function collectDiagnostics(): Promise<Diagnostics> {
  const storageKeys = [
    "devtools/enabled",
    "devtools/systemToolbar",
    "autoBestQuality/enabled",
    "lyrics/enabled",
    "backgrounds/enabled",
    "discordRPC/enabled",
    "download/quality",
    "download/embedCover",
    "download/embedMetadata",
    "download/embedReplayGain",
  ];
  const storageEntries = await Promise.all(
    storageKeys.map(async (key) => [key, await window.yandexMusicMod.getStorageValue(key)] as const),
  );
  const trackResult = getTrackMeta();

  return {
    timestamp: new Date().toISOString(),
    modVersion: import.meta.env.VITE_MOD_VERSION ?? "unknown",
    platform: window.yandexMusicMod.platform,
    clientHeader: getClientHeader(),
    authorized: Boolean(getOAuthToken()),
    appVersion: window.musicDesktop?.runtime?.version,
    runtimePlatform: window.musicDesktop?.runtime?.platform,
    track: trackResult.isOk() ? trackResult.value : { error: trackResult.error },
    storage: Object.fromEntries(storageEntries),
  };
}

async function clearLyricsCache(): Promise<void> {
  await new Promise<void>((resolve) => {
    try {
      const request = indexedDB.open("yandex-music-mod-lyrics", 1);
      request.onupgradeneeded = () => {
        try {
          request.transaction?.abort();
        } catch {
          // ignore
        }
      };
      request.onerror = () => resolve();
      request.onblocked = () => resolve();
      request.onsuccess = () => {
        const db = request.result;
        try {
          if (!db.objectStoreNames.contains("cache")) {
            db.close();
            resolve();
            return;
          }
          const tx = db.transaction("cache", "readwrite");
          tx.objectStore("cache").clear();
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => {
            db.close();
            resolve();
          };
        } catch {
          db.close();
          resolve();
        }
      };
    } catch {
      resolve();
    }
  });
}

export function Devtools() {
  const [devtoolsEnabled, setDevtoolsEnabled] = useState(false);
  const [systemToolbarEnabled, setSystemToolbarEnabled] = useState(false);
  const [diagnostics, setDiagnostics] = useState<Diagnostics | null>(null);
  const [loadingDiagnostics, setLoadingDiagnostics] = useState(false);

  const refreshDiagnostics = useCallback(async () => {
    setLoadingDiagnostics(true);
    try {
      setDiagnostics(await collectDiagnostics());
    } catch (error) {
      console.error("[Devtools] Failed to collect diagnostics:", error);
    } finally {
      setLoadingDiagnostics(false);
    }
  }, []);

  useEffect(() => {
    (async () => {
      setDevtoolsEnabled((await window.yandexMusicMod.getStorageValue("devtools/enabled")) === true);
      setSystemToolbarEnabled((await window.yandexMusicMod.getStorageValue("devtools/systemToolbar")) === true);
      await refreshDiagnostics();
    })();

    return window.yandexMusicMod.onStorageChanged((key: string, value: unknown) => {
      if (key === "devtools/enabled") setDevtoolsEnabled(value === true);
      if (key === "devtools/systemToolbar") setSystemToolbarEnabled(value === true);
    });
  }, [refreshDiagnostics]);

  const handleOpenDevTools = async () => {
    const result = await window.yandexMusicMod.openDevTools();
    if (!result.success) {
      toast.error("Не удалось открыть DevTools", { description: result.error });
    }
  };

  const handleCopyDiagnostics = async () => {
    try {
      const data = await collectDiagnostics();
      setDiagnostics(data);
      await navigator.clipboard.writeText(JSON.stringify(data, null, 2));
      toast.success("Диагностика скопирована в буфер обмена");
    } catch (error) {
      toast.error("Не удалось собрать диагностику", { description: String(error) });
    }
  };

  const handleClearLyricsCache = async () => {
    await clearLyricsCache();
    toast.success("Кэш текстов очищен", { description: "Собственные тексты сохранены" });
  };

  return (
    <ExpandableCard title="Для разработчиков" icon={<Code className="h-4 w-4" />}>
      <div className="flex flex-col gap-4 px-3 pt-2">
        <div className="flex items-center gap-3">
          <Switch
            id="devtools-toggle"
            checked={devtoolsEnabled}
            onCheckedChange={(enabled) => {
              setDevtoolsEnabled(enabled);
              window.yandexMusicMod.setStorageValue("devtools/enabled", enabled);
            }}
          />
          <Label htmlFor="devtools-toggle" className="cursor-pointer">
            Включить режим разработчика
          </Label>
        </div>

        <div className="flex items-center gap-3">
          <Switch
            id="systemToolbar-toggle"
            checked={systemToolbarEnabled}
            onCheckedChange={(enabled) => {
              setSystemToolbarEnabled(enabled);
              window.yandexMusicMod.setStorageValue("devtools/systemToolbar", enabled);
            }}
          />
          <Label htmlFor="systemToolbar-toggle" className="cursor-pointer">
            Включить системную рамку окна
          </Label>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <Button variant="outline" size="sm" onClick={() => void handleOpenDevTools()}>
            <ExternalLink className="h-3.5 w-3.5" />
            DevTools
          </Button>
          <Button variant="outline" size="sm" onClick={() => window.location.reload()}>
            <RefreshCw className="h-3.5 w-3.5" />
            Перезагрузить
          </Button>
          <Button variant="outline" size="sm" onClick={() => void handleCopyDiagnostics()}>
            <Copy className="h-3.5 w-3.5" />
            Копировать диагностику
          </Button>
          <Button variant="outline" size="sm" onClick={() => void handleClearLyricsCache()}>
            <Trash2 className="h-3.5 w-3.5" />
            Очистить кэш текстов
          </Button>
        </div>

        <div className="rounded-md border border-border/60 bg-background/40 p-3 text-xs">
          <div className="mb-2 flex items-center justify-between">
            <span className="flex items-center gap-1.5 font-semibold">
              <Activity className="h-3.5 w-3.5" />
              Диагностика
            </span>
            <Button
              variant="ghost"
              size="sm"
              className="h-6 px-2 text-xs"
              onClick={() => void refreshDiagnostics()}
              disabled={loadingDiagnostics}
            >
              {loadingDiagnostics ? "..." : "Обновить"}
            </Button>
          </div>
          <div className="grid grid-cols-1 gap-1 text-muted-foreground">
            <div>
              Мод: <span className="text-foreground">v{diagnostics?.modVersion ?? "?"}</span>, платформа:{" "}
              <span className="text-foreground">{diagnostics?.platform ?? "?"}</span>
            </div>
            <div>
              Клиент: <span className="text-foreground">{diagnostics?.clientHeader ?? "?"}</span>
            </div>
            <div>
              Авторизация:{" "}
              <span className={diagnostics?.authorized ? "text-green-500" : "text-amber-500"}>
                {diagnostics?.authorized ? "токен найден" : "токен не найден"}
              </span>
            </div>
            <div className="truncate">
              Трек:{" "}
              <span className="text-foreground">
                {diagnostics?.track && typeof diagnostics.track === "object" && "title" in diagnostics.track
                  ? String((diagnostics.track as any).title)
                  : "нет данных"}
              </span>
            </div>
          </div>
        </div>

        <Alert variant="default" className="cursor-default">
          <Info />
          <AlertDescription>
            После включения режима разработчика ниже появляются эксперименты и тестовые инструменты.
          </AlertDescription>
        </Alert>
      </div>
    </ExpandableCard>
  );
}
