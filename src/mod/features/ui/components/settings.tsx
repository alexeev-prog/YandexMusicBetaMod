import { useEffect, useState } from "react";

import { getAccountExperiments, getOAuthToken } from "~/mod/features/utils/api";

import { ExpandableCard } from "@ui/components/ui/expandable-card";
import { Label } from "@ui/components/ui/label";
import { Button } from "@ui/components/ui/button";
import { Switch } from "@ui/components/ui/switch";
import { Tooltip, TooltipContent, TooltipTrigger } from "@ui/components/ui/tooltip";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@ui/components/ui/alert-dialog";
import { toast } from "sonner";

import { Settings as SettingsIcon, FolderOpen, RotateCcw } from "lucide-react";

export function Settings() {
  const [exceptionsCaptureEnabled, setExceptionsCaptureEnabled] = useState(true);
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [isResetting, setIsResetting] = useState(false);

  useEffect(() => {
    (async () => {
      setExceptionsCaptureEnabled(
        (await window.yandexMusicMod.getStorageValue("settings/exeptionsCaptureEnabled")) === false ? false : true,
      );
    })();
  }, []);

  async function handleCopyAuthData() {
    const accessToken = getOAuthToken();
    if (!accessToken) {
      toast.error("Вы не авторизованы в Яндекс Музыке");
      return;
    }

    const experimentsResponse = await getAccountExperiments();
    if (experimentsResponse.isErr()) {
      toast.error("Не удалось получить данные аккаунта", { description: experimentsResponse.error });
      return;
    }

    const data = {
      accessToken,
      experiments: experimentsResponse.value,
    };

    await navigator.clipboard.writeText(JSON.stringify(data));
    toast.success("Данные авторизации скопированы");
  }

  const handleOpenSettingsFolder = async () => {
    const result = await window.yandexMusicMod.openSettingsFolder();
    if (!result.success) {
      toast.error("Не удалось открыть папку настроек", { description: result.error });
    }
  };

  const clearModDatabases = () =>
    Promise.all(
      ["yandex-music-mod-lyrics", "yandex-music-mod-backgrounds"].map(
        (name) =>
          new Promise<void>((resolve) => {
            try {
              const request = indexedDB.deleteDatabase(name);
              request.onsuccess = () => resolve();
              request.onerror = () => resolve();
              request.onblocked = () => resolve();
            } catch {
              resolve();
            }
          }),
      ),
    );

  const handleReset = async () => {
    setIsResetting(true);
    try {
      await window.yandexMusicMod.resetSettings();
      await clearModDatabases();
      toast.success("Настройки сброшены", { description: "Приложение будет перезагружено" });
      setTimeout(() => window.location.reload(), 600);
    } catch (error) {
      toast.error("Не удалось сбросить настройки");
    } finally {
      setIsResetting(false);
      setShowResetConfirm(false);
    }
  };

  return (
    <ExpandableCard title="Настройки" icon={<SettingsIcon className="h-4 w-4" />}>
      <div className="flex flex-col gap-4 px-3 pt-2">
        <div className="flex items-center gap-3">
          <Switch
            id="settings-exeptions-capture-toggle"
            checked={exceptionsCaptureEnabled}
            onCheckedChange={(enabled) => {
              setExceptionsCaptureEnabled(enabled);
              window.yandexMusicMod.setStorageValue("settings/exeptionsCaptureEnabled", enabled);
            }}
          />
          <Label htmlFor="settings-exeptions-capture-toggle" className="cursor-pointer">
            Делиться анонимной статистикой ошибок в приложении
          </Label>
        </div>

        <div className="flex flex-col gap-2">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button onClick={handleCopyAuthData} variant="outline" className="w-full">
                Скопировать данные авторизации
              </Button>
            </TooltipTrigger>
            <TooltipContent side="right">
              <p>Если разработчик попросит вас дать доступ к своему аккаунту, вы можете поделиться этими данными.</p>
              <p>Не передавайте их кому-либо еще.</p>
            </TooltipContent>
          </Tooltip>

          <Button onClick={handleOpenSettingsFolder} variant="outline" className="w-full">
            <FolderOpen className="h-4 w-4" />
            Открыть папку настроек
          </Button>

          <Button
            onClick={() => setShowResetConfirm(true)}
            variant="outline"
            className="text-destructive hover:text-destructive w-full"
            disabled={isResetting}
          >
            <RotateCcw className="h-4 w-4" />
            Сбросить настройки мода
          </Button>
        </div>

        <div className="text-muted-foreground text-[11px] leading-relaxed">
          Мод не собирает и не отправляет данные, если вы не включили отправку ошибок и не задали DSN при сборке.
        </div>

        <AlertDialog open={showResetConfirm} onOpenChange={setShowResetConfirm}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Сбросить настройки?</AlertDialogTitle>
              <AlertDialogDescription>
                Все настройки мода (тема, фон, тексты, качество и папка загрузки) вернутся к значениям по умолчанию.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Отмена</AlertDialogCancel>
              <AlertDialogAction className="text-foreground" onClick={() => void handleReset()}>
                Сбросить
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </ExpandableCard>
  );
}
