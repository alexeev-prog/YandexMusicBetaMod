import { useEffect, useMemo, useState } from "react";

import { ExpandableCard } from "@ui/components/ui/expandable-card";
import { Label } from "@ui/components/ui/label";
import { Switch } from "@ui/components/ui/switch";
import { Alert } from "@ui/components/ui/alert";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@ui/components/ui/select";
import {
  EQUALIZER_PRESETS,
  type EqualizerPresetId,
  type PlayerQuality,
  readEqualizerConfig,
  readPlayerQuality,
  writeEqualizerConfig,
  writePlayerQuality,
} from "~/mod/features/auto-best-quality/auto-best-quality";
import { Info, Volume2 } from "lucide-react";
import { toast } from "sonner";

const QUALITY_LABELS: Record<PlayerQuality, string> = {
  high_quality: "Высокое (HQ / Hi-Fi)",
  balanced: "Сбалансированное",
  efficient: "Экономичное",
};

export function AutoBestQuality() {
  const [autoBestQualityEnabled, setAutoBestQualityEnabled] = useState(true);
  const [quality, setQuality] = useState<PlayerQuality>("high_quality");
  const [equalizer, setEqualizer] = useState<string>("__off__");
  const [ready, setReady] = useState(false);

  useEffect(() => {
    (async () => {
      const enabled = (await window.yandexMusicMod.getStorageValue("autoBestQuality/enabled")) !== false;
      setAutoBestQualityEnabled(enabled);
      setQuality(readPlayerQuality() ?? (enabled ? "high_quality" : "balanced"));
      const config = readEqualizerConfig();
      setEqualizer(config?.isEnabled && config.lastPresetId ? config.lastPresetId : "__off__");
      setReady(true);
    })();
  }, []);

  const presetExists = useMemo(
    () => EQUALIZER_PRESETS.some((preset) => preset.id === equalizer),
    [equalizer],
  );

  const applyWithReload = (message: string) => {
    toast.success(message, { description: "Интерфейс будет перезагружен для применения настроек" });
    setTimeout(() => window.location.reload(), 500);
  };

  const handleQualityChange = (next: PlayerQuality) => {
    setQuality(next);
    writePlayerQuality(next);
    if (next !== "high_quality" && autoBestQualityEnabled) {
      setAutoBestQualityEnabled(false);
      window.yandexMusicMod.setStorageValue("autoBestQuality/enabled", false);
    }
    applyWithReload(`Качество звука: ${QUALITY_LABELS[next]}`);
  };

  const handleEqualizerChange = (value: string) => {
    setEqualizer(value);
    const preset = value === "__off__" ? null : (value as EqualizerPresetId);
    writeEqualizerConfig(preset);
    applyWithReload(
      preset ? `Эквалайзер включён: ${EQUALIZER_PRESETS.find((p) => p.id === preset)?.label ?? preset}` : "Эквалайзер выключен",
    );
  };

  return (
    <ExpandableCard title="Звук и качество" icon={<Volume2 className="h-4 w-4" />}>
      <div className="flex flex-col gap-4 px-3 pt-2">
        <div className="flex items-center gap-3">
          <Switch
            id="auto-quality-toggle"
            checked={autoBestQualityEnabled}
            onCheckedChange={(enabled) => {
              setAutoBestQualityEnabled(enabled);
              window.yandexMusicMod.setStorageValue("autoBestQuality/enabled", enabled);
              if (enabled) {
                writePlayerQuality("high_quality");
                setQuality("high_quality");
                applyWithReload("Максимальное качество звука включено");
              }
            }}
          />
          <Label htmlFor="auto-quality-toggle" className="cursor-pointer">
            Максимальное качество звука по умолчанию
          </Label>
        </div>

        <div className="flex flex-col gap-2">
          <Label>Качество воспроизведения</Label>
          <Select
            value={quality}
            onValueChange={(value) => handleQualityChange(value as PlayerQuality)}
            disabled={!ready}
          >
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.entries(QUALITY_LABELS).map(([value, label]) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="flex flex-col gap-2">
          <Label>Эквалайзер и звучание</Label>
          <Select value={equalizer} onValueChange={handleEqualizerChange} disabled={!ready}>
            <SelectTrigger className="w-full">
              <SelectValue placeholder="Выберите пресет" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__off__">Выключить эквалайзер</SelectItem>
              {EQUALIZER_PRESETS.map((preset) => (
                <SelectItem key={preset.id} value={preset.id}>
                  {preset.label}
                </SelectItem>
              ))}
              {!presetExists && equalizer !== "__off__" && (
                <SelectItem value={equalizer}>Текущий пресет</SelectItem>
              )}
            </SelectContent>
          </Select>
        </div>

        <Alert variant="default" className="cursor-default">
          <Info />
          <div className="text-sm text-muted-foreground">
            Качество и эквалайзер применяются после перезагрузки интерфейса. Для скачанных файлов доступны теги
            ReplayGain в разделе «Скачать треки».
          </div>
        </Alert>
      </div>
    </ExpandableCard>
  );
}
