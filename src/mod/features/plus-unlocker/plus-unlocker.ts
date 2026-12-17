import { onYandexApiResponse } from "~/mod/features/utils/utils";
import { getTrackUrl, getTracksInfo, QualityEnum, type DownloadFormat } from "~/mod/features/utils/api";
import { toast } from "sonner";
import * as Sentry from "@sentry/react";

function unwrapResponseData(data: any): any {
  if (data && typeof data === "object" && !Array.isArray(data) && "result" in data && data.result) {
    return data.result;
  }
  return data;
}

function getFileInfoFromPayload(data: any): any {
  if (!data || typeof data !== "object") return null;
  if (data.downloadInfo && typeof data.downloadInfo === "object") return data.downloadInfo;
  const unwrapped = unwrapResponseData(data);
  if (unwrapped && typeof unwrapped === "object") {
    if (unwrapped.downloadInfo && typeof unwrapped.downloadInfo === "object") return unwrapped.downloadInfo;
    if ("urls" in unwrapped || "url" in unwrapped || "error" in unwrapped || "codec" in unwrapped) return unwrapped;
  }
  return null;
}

function isAdDownloadInfo(downloadInfo: any, trackId: string): boolean {
  if (!downloadInfo || typeof downloadInfo !== "object") return true;
  if (downloadInfo.error) return true;
  if (downloadInfo.trackId !== undefined && downloadInfo.trackId !== null) {
    return String(downloadInfo.trackId) !== String(trackId);
  }
  return false;
}

// Заменить hasPlus на true, когда Яндекс получает информацию о текущем пользователе
onYandexApiResponse("api.music.yandex.net/account/about", async function (response: any) {
  const root = response.data;
  const data = unwrapResponseData(root);

  if (root && typeof root === "object") root.hasPlus = true;
  if (data && typeof data === "object") {
    data.hasPlus = true;
    const uid = data.uid ?? data.account?.uid;
    if (uid !== undefined) {
      Sentry.setUser({ id: String(uid), username: data.login ?? data.account?.login });
    }
  }

  console.log("[PlusUnlocker] Change hasPlus value:", data);
  return root;
});

// Убрать рекламу яндекса в виде контента в подборках
onYandexApiResponse("/editorial-promotion", async function () {
  return { promotions: [] };
});

onYandexApiResponse("/proxy/plus-red-alert/v1/alerts", async function () {
  return { alerts: [] };
});

async function replaceAdDownloadInfo(response: any): Promise<any> {
  const url = String(response.url ?? "");
  const data = response.data;

  let requestUrl: URL;
  try {
    requestUrl = new URL(url, "https://api.music.yandex.net");
  } catch {
    return data;
  }

  const trackId = requestUrl.searchParams.get("trackId");
  if (!trackId) return data;

  const downloadInfo = getFileInfoFromPayload(data);
  if (!downloadInfo || !isAdDownloadInfo(downloadInfo, trackId)) return data;

  const requestQuality = requestUrl.searchParams.get("quality");
  const quality =
    requestQuality === QualityEnum.NQ || requestQuality === QualityEnum.LQ
      ? (requestQuality as QualityEnum)
      : QualityEnum.LOSSLESS;
  const codecsParam = requestUrl.searchParams.get("codecs") ?? "";
  const format: DownloadFormat =
    codecsParam.includes("flac") || quality === QualityEnum.LOSSLESS ? "flac" : "mp3";

  const trackData = await getTrackUrl(trackId, quality, { format });
  if (trackData.isErr()) {
    console.error("[PlusUnlocker] Error getting track url for ad bypass:", trackData.error);
    return data;
  }

  console.log(`[PlusUnlocker] Ad bypassed for track ${trackId}`);
  const realDownloadInfo = trackData.value;

  if (data && typeof data === "object" && "downloadInfo" in data) {
    return { ...data, downloadInfo: realDownloadInfo };
  }
  if (data && typeof data === "object" && "result" in data && data.result?.downloadInfo) {
    return { ...data, result: { ...data.result, downloadInfo: realDownloadInfo } };
  }
  return realDownloadInfo;
}

// Убрать рекламу из треков (старый и новый endpoint get-file-info)
onYandexApiResponse("api.music.yandex.net/get-file-info", replaceAdDownloadInfo);
onYandexApiResponse("api.music.yandex.net/resources/v2/file-info", replaceAdDownloadInfo);

// Убрать рекламу из обложек треков
onYandexApiResponse("api.music.yandex.net", async (response: any) => {
  function walk(obj: any, cb: (node: any) => void): void {
    if (obj && typeof obj === "object") {
      if (Array.isArray(obj)) {
        obj.forEach((item: any) => walk(item, cb));
      } else {
        cb(obj);
        Object.values(obj).forEach((value: any) => walk(value, cb));
      }
    }
  }

  const source: any = response.data;

  const ids: string[] = [];
  walk(source, (node: any) => {
    if (node && "id" in node && "realId" in node && "coverUri" in node && "ogImage" in node && node.type === "music") {
      ids.push(String(node.id));
    }
  });

  if (ids.length === 0) return source;

  const trackMetaResponse = await getTracksInfo(ids);
  if (trackMetaResponse.isErr()) {
    console.error("[PlusUnlocker] Error getting new images:", trackMetaResponse.error);
    return source;
  }

  const trackMetas = trackMetaResponse.value;
  const metaById = new Map<string, any>(trackMetas.map((meta: any) => [String(meta.id), meta]));

  walk(source, (node: any) => {
    if (node && "id" in node && "realId" in node && "coverUri" in node && "ogImage" in node) {
      const meta = metaById.get(String(node.id));
      if (!meta) return;
      node.coverUri = meta.coverUri;
      node.ogImage = meta.ogImage;
    }
  });

  console.log("[PlusUnlocker] Ads in image bypassed for tracks", ids);
  return source;
});

// Убрать блоки донатов артистам
onYandexApiResponse("/donation", async function () {
  return { donations: [] };
});

// Убрать блоки концертов если блок концертов отключен
onYandexApiResponse("/concerts", async function (response: any) {
  const hiddenMenuItems = (await window.yandexMusicMod.getStorageValue("custom-themes/hideMenuItems")) || [];

  if (hiddenMenuItems.includes("concerts")) {
    console.log(`[PlusUnlocker] Remove concerts`, response.data);
    return { concerts: [] };
  }

  return response.data;
});

onYandexApiResponse("/rotor/session/", async function (response: any) {
  const url: string = response.url;
  const data = response.data;

  if (url.includes("feedback")) return data;

  const tracks = data?.sequence;
  if (!Array.isArray(tracks)) return data;

  const isAllAds = tracks.every((trackInfo: any) => trackInfo.track && trackInfo.track.title === "Промокод Upgrade");

  data.sequence = tracks.filter((trackInfo: any) => trackInfo.track && trackInfo.track.title !== "Промокод Upgrade");
  console.log(`[PlusUnlocker] Remove all ads from session`);

  if (isAllAds) {
    toast.error("Моя Волна больше не работает", {
      description:
        "Яндекс выдал вашему аккаунту теневой бан. Вы все еще сможете слушать треки в плейлистах и через поиск, но для получения рекомендаций нужно будет создать новый аккаунт и перенести треки туда, такая функция есть в моде.",
      icon: null,
    });
  }

  return data;
});
