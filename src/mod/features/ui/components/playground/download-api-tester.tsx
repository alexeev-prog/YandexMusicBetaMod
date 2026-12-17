import { useEffect, useState } from "react";

import { ExpandableCard } from "@ui/components/ui/expandable-card";
import { Button } from "@ui/components/ui/button";
import { Input } from "@ui/components/ui/input";
import { Label } from "@ui/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@ui/components/ui/select";
import { getOAuthToken, getTrackUrl, getTracksInfo, QualityEnum } from "~/mod/features/utils/api";
import { getTrackMeta } from "~/mod/features/utils/player";
import { Download } from "lucide-react";
import { toast } from "sonner";

export function DownloadApiTester() {
  const [trackId, setTrackId] = useState("");
  const [quality, setQuality] = useState<QualityEnum>(QualityEnum.LOSSLESS);
  const [result, setResult] = useState("Введите ID трека или нажмите «Текущий»");
  const [isTesting, setIsTesting] = useState(false);
  const [authorized, setAuthorized] = useState(false);

  useEffect(() => {
    setAuthorized(Boolean(getOAuthToken()));
  }, []);

  const fillCurrent = () => {
    const meta = getTrackMeta();
    if (meta.isErr()) {
      toast.error("Не удалось получить текущий трек", { description: meta.error });
      return;
    }
    setTrackId(String(meta.value.id));
  };

  const runTest = async () => {
    if (!trackId.trim()) {
      toast.error("Укажите ID трека");
      return;
    }
    setIsTesting(true);
    setResult("Проверка...");
    try {
      const trackInfo = await getTracksInfo([trackId.trim()]);
      if (trackInfo.isErr()) {
        setResult(`getTracksInfo error: ${trackInfo.error}`);
        return;
      }
      const format = quality === QualityEnum.LOSSLESS ? "flac" : "mp3";
      const url = await getTrackUrl(trackId.trim(), quality, { format });
      const payload = {
        authorized: Boolean(getOAuthToken()),
        trackInfo: trackInfo.value[0] ?? null,
        quality,
        format,
        downloadInfo: url.isOk() ? url.value : null,
        error: url.isErr() ? url.error : undefined,
      };
      setResult(JSON.stringify(payload, null, 2));
    } catch (error) {
      setResult(String(error));
    } finally {
      setIsTesting(false);
    }
  };

  return (
    <ExpandableCard title="[DEV] Download API Tester" icon={<Download className="h-4 w-4" />}>
      <div className="flex flex-col gap-3 px-3 pt-2">
        <div className="text-xs text-muted-foreground">
          Авторизация:{" "}
          <span className={authorized ? "text-green-500" : "text-amber-500"}>
            {authorized ? "токен найден" : "токен не найден"}
          </span>
        </div>
        <div className="flex gap-2">
          <div className="flex-1">
            <Label htmlFor="dev-download-track-id">Track ID</Label>
            <Input
              id="dev-download-track-id"
              value={trackId}
              onChange={(event) => setTrackId(event.target.value)}
              placeholder="Например, 431396"
            />
          </div>
          <Button variant="outline" size="sm" className="self-end" onClick={fillCurrent}>
            Текущий
          </Button>
        </div>
        <div className="flex gap-2">
          <Select value={quality} onValueChange={(value) => setQuality(value as QualityEnum)}>
            <SelectTrigger className="flex-1">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={QualityEnum.LOSSLESS}>FLAC / Lossless</SelectItem>
              <SelectItem value={QualityEnum.NQ}>MP3 320</SelectItem>
              <SelectItem value={QualityEnum.LQ}>MP3 128</SelectItem>
            </SelectContent>
          </Select>
          <Button onClick={() => void runTest()} disabled={isTesting}>
            {isTesting ? "Проверка..." : "Проверить"}
          </Button>
        </div>
        <pre className="max-h-72 overflow-auto rounded-md border border-border/60 bg-background/40 p-2 text-xs whitespace-pre-wrap break-all">
          {result}
        </pre>
      </div>
    </ExpandableCard>
  );
}
