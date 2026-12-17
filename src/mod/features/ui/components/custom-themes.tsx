import { useEffect, useState } from "react";

import { ExpandableCard } from "@ui/components/ui/expandable-card";
import { Label } from "@ui/components/ui/label";
import { Switch } from "@ui/components/ui/switch";
import { If } from "@ui/components/ui/if";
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

import { Palette } from "lucide-react";

const ACCENT_COLORS = [
  "#4A9EFF",
  "#fed42b",
  "#34c72c",
  "#e74343",
  "#b74bd9",
  "#f161c4",
  "#14b8a6",
  "#f97316",
];

const DEFAULT_ACCENT = ACCENT_COLORS[0]!;

export const MENU_ITEMS = [
  { label: "Концерты", value: "concerts" },
  { label: "Подкасты", value: "non-music" },
  { label: "Детям", value: "kids" },
];

export function CustomThemes() {
  const [customColorsEnabled, setCustomColorsEnabled] = useState(false);
  const [selectedAccentColor, setSelectedAccentColor] = useState(DEFAULT_ACCENT);
  const [playerColorsReplaceEnabled, setPlayerColorsReplaceEnabled] = useState(true);
  const [disableVibeAnimation, setDisableVibeAnimation] = useState(false);
  const [disableExplicitMark, setDisableExplicitMark] = useState(false);
  const [hiddenMenuItems, setHiddenMenuItems] = useState<Array<string>>([]);
  const [showReloadConfirm, setShowReloadConfirm] = useState(false);

  useEffect(() => {
    (async () => {
      const colorsEnabled = await window.yandexMusicMod.getStorageValue("custom-themes/enabled");
      const accentColor = await window.yandexMusicMod.getStorageValue("custom-themes/accent");
      const playerColorsReplace = await window.yandexMusicMod.getStorageValue("custom-themes/playerColorsReplace");
      const vibeAnimationDisabled = await window.yandexMusicMod.getStorageValue("custom-themes/disableVibeAnimation");
      const explicitMarkDisabled = await window.yandexMusicMod.getStorageValue("custom-themes/disableExplicitMark");
      const hiddenItems = await window.yandexMusicMod.getStorageValue("custom-themes/hideMenuItems");

      setCustomColorsEnabled(colorsEnabled === true);
      setSelectedAccentColor(typeof accentColor === "string" ? accentColor : DEFAULT_ACCENT);
      setPlayerColorsReplaceEnabled(playerColorsReplace !== false);
      setDisableVibeAnimation(vibeAnimationDisabled === true);
      setDisableExplicitMark(explicitMarkDisabled === true);
      setHiddenMenuItems(Array.isArray(hiddenItems) ? hiddenItems : []);
    })();
  }, []);

  const persist = (key: string, value: unknown) => {
    window.yandexMusicMod.setStorageValue(key, value);
  };

  return (
    <ExpandableCard title="Интерфейс и тема" icon={<Palette className="h-4 w-4" />}>
      <div className="flex flex-col gap-4 px-3 pt-2">
        <div className="flex items-center gap-3">
          <Switch
            id="custom-colors-toggle"
            checked={customColorsEnabled}
            onCheckedChange={(value) => {
              if (!value) {
                setShowReloadConfirm(true);
              } else {
                setCustomColorsEnabled(value);
                persist("custom-themes/enabled", value);
              }
            }}
          />
          <Label htmlFor="custom-colors-toggle" className="cursor-pointer">
            Собственная тема
          </Label>

          <AlertDialog open={showReloadConfirm} onOpenChange={setShowReloadConfirm}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Требуется перезагрузка</AlertDialogTitle>
                <AlertDialogDescription>
                  Для отключения собственной темы требуется перезагрузка приложения
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Отмена</AlertDialogCancel>
                <AlertDialogAction
                  className="text-foreground"
                  onClick={() => {
                    setCustomColorsEnabled(false);
                    persist("custom-themes/enabled", false);
                    setTimeout(() => window.location.reload(), 500);
                  }}
                >
                  Ок
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>

        <If condition={customColorsEnabled}>
          <div className="flex flex-col gap-2">
            <Label>Акцентный цвет</Label>
            <div className="flex flex-wrap items-center gap-2">
              {ACCENT_COLORS.map((color) => (
                <button
                  key={color}
                  type="button"
                  className={`h-7 w-7 cursor-pointer rounded-lg border-2 transition-all hover:scale-110 ${
                    selectedAccentColor.toLowerCase() === color.toLowerCase()
                      ? "border-foreground shadow-md"
                      : "border-transparent hover:border-muted-foreground/50"
                  }`}
                  style={{ backgroundColor: color }}
                  onClick={() => {
                    setSelectedAccentColor(color);
                    persist("custom-themes/accent", color);
                  }}
                  title={color}
                />
              ))}
              <input
                type="color"
                aria-label="Свой акцентный цвет"
                value={/^#[0-9a-f]{6}$/i.test(selectedAccentColor) ? selectedAccentColor : DEFAULT_ACCENT}
                onChange={(event) => {
                  const color = event.target.value;
                  setSelectedAccentColor(color);
                  persist("custom-themes/accent", color);
                }}
                className="h-7 w-9 cursor-pointer rounded border border-border bg-transparent p-0"
              />
            </div>
          </div>

          <div className="flex items-center gap-3">
            <Switch
              id="player-colors-toggle"
              checked={playerColorsReplaceEnabled}
              onCheckedChange={(value) => {
                setPlayerColorsReplaceEnabled(value);
                persist("custom-themes/playerColorsReplace", value);
              }}
            />
            <Label htmlFor="player-colors-toggle" className="cursor-pointer">
              Заменить цвета в плеере
            </Label>
          </div>

          <div className="flex items-center gap-3">
            <Switch
              id="disable-vibe-animation-toggle"
              checked={disableVibeAnimation}
              onCheckedChange={(value) => {
                setDisableVibeAnimation(value);
                persist("custom-themes/disableVibeAnimation", value);
              }}
            />
            <Label htmlFor="disable-vibe-animation-toggle" className="cursor-pointer">
              Отключить анимацию «Моей Волны»
            </Label>
          </div>

          <div className="flex items-center gap-3">
            <Switch
              id="disable-explicit-mark-toggle"
              checked={disableExplicitMark}
              onCheckedChange={(value) => {
                setDisableExplicitMark(value);
                persist("custom-themes/disableExplicitMark", value);
              }}
            />
            <Label htmlFor="disable-explicit-mark-toggle" className="cursor-pointer">
              Убрать уведомление 18+
            </Label>
          </div>

          {MENU_ITEMS.map((item) => (
            <div className="flex items-center gap-3" key={item.value}>
              <Switch
                id={`hide-menu-item-${item.value}-toggle`}
                checked={hiddenMenuItems.includes(item.value)}
                onCheckedChange={(value) => {
                  setHiddenMenuItems((previous) => {
                    const filtered = previous.filter((menuItem) => menuItem !== item.value);
                    const next = value ? [...filtered, item.value] : filtered;
                    persist("custom-themes/hideMenuItems", next);
                    return next;
                  });
                }}
              />
              <Label htmlFor={`hide-menu-item-${item.value}-toggle`} className="cursor-pointer">
                Скрыть раздел «{item.label}»
              </Label>
            </div>
          ))}
        </If>
      </div>
    </ExpandableCard>
  );
}
