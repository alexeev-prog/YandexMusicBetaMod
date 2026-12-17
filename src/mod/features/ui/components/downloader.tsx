import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";

import { getTrackMeta } from "~/mod/features/utils/player";
import {
  getAlbumTracks,
  getArtistTracks,
  getPlaylistTracks,
  getTrackUrl,
  getTracksInfo,
  QualityEnum,
  type DownloadFormat,
} from "~/mod/features/utils/api";

import { ExpandableCard } from "@ui/components/ui/expandable-card";
import { Label } from "@ui/components/ui/label";
import { Switch } from "@ui/components/ui/switch";
import { Button } from "@ui/components/ui/button";
import { If } from "@ui/components/ui/if";
import { Progress } from "@ui/components/ui/progress";
import { toast } from "sonner";
import { Alert } from "@ui/components/ui/alert";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@ui/components/ui/select";
import { Input } from "@ui/components/ui/input";
import { Tooltip, TooltipContent, TooltipTrigger } from "@ui/components/ui/tooltip";

import { Info, FolderOpen, Folder, Download } from "lucide-react";
import * as Sentry from "@sentry/react";

enum PageType {
  OTHER,
  ARTIST,
  PLAYLIST,
  ALBUM,
}

const qualityLabels: Record<QualityEnum, string> = {
  [QualityEnum.LOSSLESS]: "FLAC · Lossless (максимум)",
  [QualityEnum.NQ]: "MP3 · 320 kbps",
  [QualityEnum.LQ]: "MP3 · 128 kbps",
};

interface PageContext {
  pageType: PageType;
  collectionId: string | null;
}

function parsePageContext(href: string): PageContext {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return { pageType: PageType.OTHER, collectionId: null };
  }

  const path = url.pathname;
  const params = url.searchParams;

  const albumMatch = path.match(/\/(?:album|albums)\/(\d+)/);
  if (albumMatch || params.get("albumId")) {
    return { pageType: PageType.ALBUM, collectionId: albumMatch?.[1] ?? params.get("albumId") };
  }

  const artistMatch = path.match(/\/(?:artist|artists)\/(\d+)/);
  if (artistMatch || params.get("artistId")) {
    return { pageType: PageType.ARTIST, collectionId: artistMatch?.[1] ?? params.get("artistId") };
  }

  const playlistMatch = path.match(/\/(?:playlist|playlists)\/([^/?#]+)/);
  if (playlistMatch || params.get("playlistUuid")) {
    return { pageType: PageType.PLAYLIST, collectionId: playlistMatch?.[1] ?? params.get("playlistUuid") };
  }

  const userPlaylistMatch = path.match(/\/users\/[^/]+\/playlists\/([^/?#]+)/);
  if (userPlaylistMatch) {
    return { pageType: PageType.PLAYLIST, collectionId: userPlaylistMatch[1] ?? null };
  }

  return { pageType: PageType.OTHER, collectionId: null };
}

let historyPatched = false;
function ensureHistoryEvents() {
  if (historyPatched) return;
  historyPatched = true;

  for (const method of ["pushState", "replaceState"] as const) {
    const original = history[method].bind(history);
    history[method] = function (...args: Parameters<History["pushState"]>) {
      const result = original(...args);
      window.dispatchEvent(new Event("ym-location-change"));
      return result;
    } as History[typeof method];
  }
}

function usePageContext(): PageContext {
  const [context, setContext] = useState<PageContext>(() => parsePageContext(window.location.href));

  useEffect(() => {
    ensureHistoryEvents();

    const update = () => {
      const next = parsePageContext(window.location.href);
      setContext((previous) =>
        previous.pageType === next.pageType && previous.collectionId === next.collectionId ? previous : next,
      );
    };

    window.addEventListener("popstate", update);
    window.addEventListener("hashchange", update);
    window.addEventListener("ym-location-change", update);
    const timer = setInterval(update, 1000);
    update();

    return () => {
      window.removeEventListener("popstate", update);
      window.removeEventListener("hashchange", update);
      window.removeEventListener("ym-location-change", update);
      clearInterval(timer);
    };
  }, []);

  return context;
}

export function Downloader() {
  const pageContext = usePageContext();
  const [downloadType, setDownloadType] = useState<PageType>(pageContext.pageType);
  const [downloadQuality, setDownloadQuality] = useState<QualityEnum>(QualityEnum.LOSSLESS);
  const [embedCover, setEmbedCover] = useState(true);
  const [embedMetadata, setEmbedMetadata] = useState(true);
  const [isDownloading, setIsDownloading] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState(0);
  const [downloadStatusText, setDownloadStatusText] = useState("");
  const [downloadFolderPath, setDownloadFolderPath] = useState<string | null>(null);
  const [embedReplayGain, setEmbedReplayGain] = useState(true);
  const [currentTrackPercent, setCurrentTrackPercent] = useState(0);
  const [progressContext, setProgressContext] = useState({ index: 0, total: 1 });
  const previewWarningShownRef = useRef(false);
  const fallbackWarningShownRef = useRef(false);
  const downloadCancelledRef = useRef(false);
  const activeTrackIdRef = useRef<string | null>(null);

  useEffect(() => {
    setDownloadType(pageContext.pageType);
  }, [pageContext.pageType]);

  useEffect(() => {
    (async () => {
      try {
        const [savedPath, savedQuality, savedEmbedCover, savedEmbedMetadata, savedReplayGain] = await Promise.all([
          window.yandexMusicMod.getStorageValue("downloadFolderPath"),
          window.yandexMusicMod.getStorageValue("download/quality"),
          window.yandexMusicMod.getStorageValue("download/embedCover"),
          window.yandexMusicMod.getStorageValue("download/embedMetadata"),
          window.yandexMusicMod.getStorageValue("download/embedReplayGain"),
        ]);

        if (savedPath) setDownloadFolderPath(savedPath);
        if (savedQuality === QualityEnum.LOSSLESS || savedQuality === QualityEnum.NQ || savedQuality === QualityEnum.LQ) {
          setDownloadQuality(savedQuality);
        }
        if (savedEmbedCover === false) setEmbedCover(false);
        if (savedEmbedMetadata === false) setEmbedMetadata(false);
        if (savedReplayGain === false) setEmbedReplayGain(false);
      } catch (error) {
        console.warn("Failed to load download settings:", error);
      }
    })();
  }, []);

  useEffect(() => {
    return window.yandexMusicMod.onDownloadProgress((data: { trackId?: string; loaded?: number; total?: number }) => {
      if (!data || String(data.trackId) !== activeTrackIdRef.current) return;
      if (data.total && data.total > 0) {
        setCurrentTrackPercent(Math.min(100, Math.round(((data.loaded || 0) / data.total) * 100)));
      }
    });
  }, []);

  const saveDownloadPath = async (folderPath: string | null) => {
    try {
      window.yandexMusicMod.setStorageValue("downloadFolderPath", folderPath);
      setDownloadFolderPath(folderPath);
    } catch (error) {
      console.error("Failed to save download folder path:", error);
      toast.error("Не удалось сохранить путь к папке");
    }
  };

  const handleSelectFolder = async () => {
    try {
      const result = await window.yandexMusicMod.selectDownloadFolder();
      if (result.success && result.path) {
        await saveDownloadPath(result.path);
        toast.success("Папка для загрузки выбрана", { description: result.path });
      }
    } catch (error) {
      console.error("Failed to select folder:", error);
      toast.error("Не удалось выбрать папку");
    }
  };

  const handleOpenFolder = async () => {
    if (!downloadFolderPath) {
      toast.warning("Папка не выбрана");
      return;
    }

    try {
      const result = await window.yandexMusicMod.openFolder(downloadFolderPath);
      if (!result.success) {
        toast.error("Не удалось открыть папку", { description: result.error || "Неизвестная ошибка" });
      }
    } catch (error) {
      console.error("Failed to open folder:", error);
      toast.error("Не удалось открыть папку");
    }
  };

  const getTrackMetaQuery = useQuery({
    queryKey: ["downloader-current-track"],
    queryFn: async () => {
      const data = getTrackMeta();
      if (data.isErr()) throw data.error;
      return data.value;
    },
    enabled: true,
    retry: false,
    staleTime: 500,
    refetchInterval: 1000,
  });

  async function downloadTracks(trackIds: string[], quality: QualityEnum, targetFolder = "") {
    if (trackIds.length === 0) {
      toast.error("Не найдены треки для загрузки");
      return;
    }

    const format: DownloadFormat = quality === QualityEnum.LOSSLESS ? "flac" : "mp3";
    const tracks: any[] = [];
    const chunkSize = 50;

    for (let i = 0; i < trackIds.length; i += chunkSize) {
      if (downloadCancelledRef.current) return;
      setDownloadStatusText(`Получение информации о треках ${i + 1} / ${trackIds.length}`);
      setDownloadProgress((i / trackIds.length) * 15);

      const chunk = trackIds.slice(i, i + chunkSize);
      const result = await getTracksInfo(chunk);

      if (result.isErr()) {
        console.error("[Downloader] get tracks info", result.error);
        toast.error("Произошла ошибка при получении информации о треках", { description: result.error });
        return;
      }

      tracks.push(...result.value);
      await new Promise((resolve) => setTimeout(resolve, 150));
    }

    let downloaded = 0;
    let skipped = 0;
    let failed = 0;

    for (let i = 0; i < tracks.length; i++) {
      if (downloadCancelledRef.current) break;

      const track = tracks[i];
      const trackTitle = track
        ? `${(track.artists || []).map((artist: any) => artist.name).join(", ")} - ${track.title}`
        : `Трек #${i + 1}`;
      activeTrackIdRef.current = track ? String(track.id) : null;
      setCurrentTrackPercent(0);
      setProgressContext({ index: i, total: tracks.length });
      setDownloadStatusText(`Скачивание треков ${i + 1} / ${tracks.length}`);
      setDownloadProgress(15 + (i / Math.max(1, tracks.length)) * 85);

      if (!track || track.available === false || track.isAvailable === false) {
        skipped++;
        toast.warning("Трек недоступен", { description: trackTitle });
        continue;
      }

      const downloadInfo = await getTrackUrl(String(track.id), quality, { format });
      if (downloadInfo.isErr()) {
        failed++;
        toast.error("Не удалось получить ссылку для загрузки трека", {
          description: `${trackTitle}: ${downloadInfo.error}`,
        });
        continue;
      }

      const downloadResult = await window.yandexMusicMod.downloadTrack(
        downloadInfo.value,
        track,
        targetFolder,
      );

      if (!downloadResult || !downloadResult.ok) {
        failed++;
        console.error("[Downloader] error while downloading track", downloadResult?.error);
        toast.error("Не удалось скачать трек", {
          description: `${trackTitle}: ${downloadResult?.error ?? "неизвестная ошибка"}`,
        });
        continue;
      }

      downloaded++;
      setDownloadProgress(15 + ((i + 1) / Math.max(1, tracks.length)) * 85);
      if (downloadResult.quality === "preview" && !previewWarningShownRef.current) {
        previewWarningShownRef.current = true;
        toast.warning("Сервер вернул preview-версию трека", {
          description: "Проверьте вход в аккаунт Яндекс Музыки или доступность качества.",
        });
      }
      if (downloadQuality === QualityEnum.LOSSLESS && downloadResult.format === "mp3" && !fallbackWarningShownRef.current) {
        fallbackWarningShownRef.current = true;
        toast.warning("FLAC недоступен — трек сохранён в MP3", {
          description: "Сервер не выдал lossless для этого аккаунта или трека; включён автоматический fallback.",
        });
      }
      Sentry.metrics.count("tracks_downloaded", 1);
      await new Promise((resolve) => setTimeout(resolve, 30));
    }

    if (downloadCancelledRef.current) {
      toast.info("Загрузка отменена");
    } else if (downloaded > 0) {
      toast.success(`Скачано треков: ${downloaded}`, {
        description: failed > 0 || skipped > 0 ? `Пропущено: ${skipped}, ошибок: ${failed}` : undefined,
      });
    }
  }

  async function downloadButtonClick() {
    if (isDownloading) {
      downloadCancelledRef.current = true;
      setDownloadStatusText("Отмена...");
      return;
    }

    let targetFolder = downloadFolderPath;
    if (!targetFolder) {
      const settingsPath = await window.yandexMusicMod.getStorageValue("downloadFolderPath");
      if (settingsPath) {
        targetFolder = settingsPath;
        setDownloadFolderPath(settingsPath);
      }
    }

    downloadCancelledRef.current = false;
    previewWarningShownRef.current = false;
    fallbackWarningShownRef.current = false;
    setIsDownloading(true);
    setDownloadProgress(0);
    setDownloadStatusText("Подготовка...");

    try {
      switch (downloadType) {
        case PageType.OTHER: {
          const trackId = getTrackMetaQuery.data?.id;
          if (!trackId) {
            toast.error("Текущий трек не найден в плеере");
            break;
          }
          await downloadTracks([String(trackId)], downloadQuality, targetFolder || "");
          break;
        }
        case PageType.ALBUM: {
          if (!pageContext.collectionId) {
            toast.error("Не найден идентификатор альбома");
            break;
          }
          const trackIds = await getAlbumTracks(pageContext.collectionId);
          if (trackIds.isErr()) {
            toast.error("Произошла ошибка", { description: trackIds.error });
            break;
          }
          await downloadTracks(trackIds.value, downloadQuality, targetFolder || "");
          break;
        }
        case PageType.ARTIST: {
          if (!pageContext.collectionId) {
            toast.error("Не найден идентификатор артиста");
            break;
          }
          const trackIds = await getArtistTracks(pageContext.collectionId);
          if (trackIds.isErr()) {
            toast.error("Произошла ошибка", { description: trackIds.error });
            break;
          }
          await downloadTracks(trackIds.value, downloadQuality, targetFolder || "");
          break;
        }
        case PageType.PLAYLIST: {
          if (!pageContext.collectionId) {
            toast.error("Не найден идентификатор плейлиста");
            break;
          }
          const trackIds = await getPlaylistTracks(pageContext.collectionId);
          if (trackIds.isErr()) {
            toast.error("Произошла ошибка", { description: trackIds.error });
            break;
          }
          await downloadTracks(trackIds.value, downloadQuality, targetFolder || "");
          break;
        }
        default:
          toast.error("Неизвестный тип загрузки");
          break;
      }
    } finally {
      activeTrackIdRef.current = null;
      setCurrentTrackPercent(0);
      setIsDownloading(false);
      setDownloadStatusText("");
      setDownloadProgress(0);
    }
  }

  const currentTrackTitle = getTrackMetaQuery.data
    ? `${(getTrackMetaQuery.data.artists || []).map((artist: any) => artist.name).join(", ")} — ${getTrackMetaQuery.data.title}`
    : null;

  const canDownloadCurrent = Boolean(getTrackMetaQuery.data?.id) || Boolean(currentTrackTitle);
  const canDownloadCollection = pageContext.pageType !== PageType.OTHER && Boolean(pageContext.collectionId);
  const isDownloadDisabled =
    (downloadType === PageType.OTHER && !canDownloadCurrent) ||
    (downloadType !== PageType.OTHER && !canDownloadCollection);

  return (
    <ExpandableCard title="Скачать треки" icon={<Download className="h-4 w-4" />} opened={true}>
      <div className="flex flex-col gap-4 px-3 pt-2">
        <If condition={isDownloading}>
          <div className="flex flex-col gap-2">
            <span className="text-sm text-foreground text-center">
              {downloadStatusText}
              {currentTrackPercent > 0 ? ` · ${currentTrackPercent}%` : ""}
            </span>
            <Progress
              value={
                isDownloading
                  ? Math.min(
                      100,
                      15 + ((progressContext.index + currentTrackPercent / 100) / Math.max(1, progressContext.total)) * 85,
                    )
                  : downloadProgress
              }
            />
          </div>
        </If>

        <div className="flex gap-4 items-center justify-center">
          <span className="text-sm text-foreground shrink-0">Скачать</span>
          <Select value={downloadType.toString()} onValueChange={(value) => setDownloadType(parseInt(value, 10))}>
            <SelectTrigger className="text-foreground w-full">
              <SelectValue className="text-foreground" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={PageType.OTHER.toString()}>Текущий трек</SelectItem>

              <If condition={pageContext.pageType === PageType.ALBUM}>
                <SelectItem value={PageType.ALBUM.toString()}>Весь альбом</SelectItem>
              </If>
              <If condition={pageContext.pageType === PageType.PLAYLIST}>
                <SelectItem value={PageType.PLAYLIST.toString()}>Весь плейлист</SelectItem>
              </If>
              <If condition={pageContext.pageType === PageType.ARTIST}>
                <SelectItem value={PageType.ARTIST.toString()}>Все треки артиста</SelectItem>
              </If>
            </SelectContent>
          </Select>
        </div>

        {downloadType === PageType.OTHER && currentTrackTitle && (
          <div className="text-muted-foreground truncate text-center text-xs">{currentTrackTitle}</div>
        )}

        <div className="flex gap-4 items-center justify-center">
          <span className="text-sm text-foreground shrink-0">Формат</span>
          <Select
            value={downloadQuality}
            onValueChange={(value) => {
              const quality = value as QualityEnum;
              setDownloadQuality(quality);
              window.yandexMusicMod.setStorageValue("download/quality", quality);
            }}
          >
            <SelectTrigger className="text-foreground w-full">
              <SelectValue className="text-foreground" />
            </SelectTrigger>
            <SelectContent>
              {Object.values(QualityEnum).map((quality) => (
                <SelectItem key={quality} value={quality}>
                  {qualityLabels[quality]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-3">
            <Switch
              id="download-embed-cover-toggle"
              checked={embedCover}
              onCheckedChange={(value) => {
                setEmbedCover(value);
                window.yandexMusicMod.setStorageValue("download/embedCover", value);
              }}
            />
            <Label htmlFor="download-embed-cover-toggle" className="cursor-pointer">
              Встраивать обложку в файл
            </Label>
          </div>

          <div className="flex items-center gap-3">
            <Switch
              id="download-embed-metadata-toggle"
              checked={embedMetadata}
              onCheckedChange={(value) => {
                setEmbedMetadata(value);
                window.yandexMusicMod.setStorageValue("download/embedMetadata", value);
              }}
            />
            <Label htmlFor="download-embed-metadata-toggle" className="cursor-pointer">
              Добавлять метаданные (исполнитель, альбом и т.д.)
            </Label>
          </div>

          <div className="flex items-center gap-3">
            <Switch
              id="download-embed-replaygain-toggle"
              checked={embedReplayGain}
              onCheckedChange={(value) => {
                setEmbedReplayGain(value);
                window.yandexMusicMod.setStorageValue("download/embedReplayGain", value);
              }}
            />
            <Label htmlFor="download-embed-replaygain-toggle" className="cursor-pointer">
              Теги ReplayGain (выравнивание громкости без потери качества)
            </Label>
          </div>
        </div>

        <div className="flex gap-2">
          <Input
            type="text"
            value={downloadFolderPath || "Папка не выбрана"}
            readOnly
            className="flex-1 text-sm cursor-default w-full"
            placeholder="Выберите папку для загрузки"
          />
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="outline"
                size="sm"
                className="p-2 h-9 w-9 shrink-0"
                onClick={handleSelectFolder}
                disabled={isDownloading}
              >
                <Folder className="h-4 w-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              <p>Выбрать папку</p>
            </TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="outline"
                size="sm"
                className="p-2 h-9 w-9 shrink-0"
                onClick={handleOpenFolder}
                disabled={!downloadFolderPath}
              >
                <FolderOpen className="h-4 w-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              <p>Открыть папку</p>
            </TooltipContent>
          </Tooltip>
        </div>

        <Button variant="default" className="w-auto" disabled={!isDownloading && isDownloadDisabled} onClick={downloadButtonClick}>
          {isDownloading ? "Стоп" : "Скачать"}
        </Button>

        <Alert variant="default" className="cursor-default">
          <Info />
          <div className="text-sm text-muted-foreground">
            Для загрузки всех треков артиста, плейлиста или альбома откройте соответствующую страницу.
            FLAC сохраняется без потери качества, MP3 — в выбранном битрейте.
          </div>
        </Alert>
      </div>
    </ExpandableCard>
  );
}
