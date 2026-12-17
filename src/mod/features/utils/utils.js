const YandexApiOnRequestHandlers = [];
const YandexApiOnResponseHandlers = [];
const originalFetch = window.fetch.bind(window);

// отключить попытку отправки аналитики. Она и так заблочена, но без этого будет сыпать ошибками в консоль
navigator.sendBeacon = function () {
  return true;
};

(function () {
  const originalAppendChild = document.head.appendChild;

  document.head.appendChild = function (element) {
    if (element instanceof HTMLScriptElement) {
      const src = element.src || "";
      if (
        src.includes("https://yandex.ru/ads/system/adsdk.js") ||
        src.includes("https://mc.yandex.ru/metrika/tag.js")
      ) {
        console.log("Заблокирована попытка добавить Yandex скрипт:", src);
        return element;
      }
    }

    return originalAppendChild.call(this, element);
  };
})();

function isBlockedAnalyticsUrl(url) {
  return (
    url.includes("log.strm.yandex.ru") ||
    url.includes("api.music.yandex.net/dynamic-pages/trigger/polling") ||
    url.includes("telemetry.music.yandex.net")
  );
}

function isYandexApiUrl(url) {
  return /^https:\/\/api\.music\.yandex\.(?:net|ru|com|kz|by|uz)(?:\/|$)/.test(url);
}

async function yandexApiFetch(resource, config) {
  const requestUrl = typeof resource === "string" ? resource : resource?.url;
  if (isBlockedAnalyticsUrl(requestUrl)) {
    return new Response(null, { status: 204 });
  }

  let finalRequest = resource;
  let finalConfig = config;

  const matchingRequestHandlers = YandexApiOnRequestHandlers.filter((entry) => requestUrl.includes(entry.url));
  const matchingResponseHandlers = YandexApiOnResponseHandlers.filter((entry) => requestUrl.includes(entry.url));

  if (matchingRequestHandlers.length > 0) {
    if (typeof resource === "string") {
      try {
        finalRequest = new Request(resource, config);
        finalConfig = undefined;
      } catch {
        finalRequest = resource;
      }
    }

    for (const entry of matchingRequestHandlers) {
      try {
        const override = await entry.handler(finalRequest);
        if (!override) continue;
        if (override instanceof Response) return override;
        if (override instanceof Request) {
          finalRequest = override;
        } else if (typeof override === "string") {
          finalRequest = override;
        }
      } catch (error) {
        console.error("[YandexApiFetch] Request handler failed:", entry.url, error);
      }
    }
  }

  if (matchingResponseHandlers.length === 0) {
    return originalFetch(finalRequest, finalConfig);
  }

  const response = await originalFetch(finalRequest, finalConfig);
  if (!response.ok) return response;

  const contentType = response.headers.get("content-type") || "";
  if (contentType && !contentType.toLowerCase().includes("json")) {
    return response;
  }

  let data;
  try {
    data = await response.clone().json();
  } catch {
    return response;
  }

  let result = data;
  for (const entry of matchingResponseHandlers) {
    try {
      const updated = await entry.handler({ url: requestUrl, data: result });
      if (updated !== undefined && updated !== null) {
        result = updated;
      }
    } catch (error) {
      console.error("[YandexApiFetch] Response handler failed:", entry.url, error);
    }
  }

  const headers = new Headers(response.headers);
  headers.set("content-type", "application/json; charset=utf-8");
  headers.delete("content-length");
  headers.delete("content-encoding");

  return new Response(JSON.stringify(result), {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export function initFetchInterceptor() {
  window.fetch = function (...args) {
    const resource = args[0];
    const requestUrl = typeof resource === "string" ? resource : resource?.url;

    if (requestUrl && isBlockedAnalyticsUrl(requestUrl)) {
      return Promise.resolve(new Response(null, { status: 204 }));
    }

    if (requestUrl && isYandexApiUrl(requestUrl)) {
      return yandexApiFetch(resource, args[1]);
    }

    return originalFetch(...args);
  };
}

export const onYandexApiRequest = function (urlMatch, handler) {
  YandexApiOnRequestHandlers.push({
    url: urlMatch,
    handler: handler,
  });
};

export const onYandexApiResponse = function (urlMatch, handler) {
  YandexApiOnResponseHandlers.push({
    url: urlMatch,
    handler: handler,
  });
};
