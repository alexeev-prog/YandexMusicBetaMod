import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import * as Sentry from "@sentry/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import "./index.css";
import App from "./App.tsx";

const SIDEBAR_ID = "yandex-music-mod-sidebar";
const SENTRY_DSN = import.meta.env.VITE_PUBLIC_SENTRY_DSN;

if (SENTRY_DSN) {
  Sentry.init({
    dsn: SENTRY_DSN,
    sendDefaultPii: true,
    integrations: [Sentry.consoleLoggingIntegration({ levels: ["log", "warn", "error"] })],
    enableLogs: true,
    tracesSampleRate: 1.0,
    sampleRate: 1.0,
    tracePropagationTargets: [/^\//, /^https:\/\/api\.music\.yandex\.net\//],
    beforeSend: (event) => {
      // @ts-ignore
      if (!window.__yandexMusicModAnalyticsEnabled) return null;
      return event;
    },
  });
} else {
  // @ts-ignore
  window.__yandexMusicModAnalyticsEnabled = false;
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: false,
      refetchOnWindowFocus: false,
    },
  },
});

function mountInterface() {
  if (document.getElementById(SIDEBAR_ID)) return;

  const sidebar = document.createElement("div");
  sidebar.id = SIDEBAR_ID;
  document.body.appendChild(sidebar);

  createRoot(sidebar).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>
    </StrictMode>,
  );
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", mountInterface, { once: true });
} else {
  mountInterface();
}
