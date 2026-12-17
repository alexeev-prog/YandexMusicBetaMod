import { ThemeProvider } from "./contexts/ThemeContext";
import { useQuery } from "@tanstack/react-query";

import { Sheet, SheetContent, SheetTrigger } from "@ui/components/ui/sheet";
import { Tooltip, TooltipContent, TooltipTrigger } from "@ui/components/ui/tooltip";
import { ScrollArea } from "@ui/components/ui/scroll-area";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Toaster } from "@ui/components/ui/sonner";

import { FontChanger } from "@ui/components/font-changer";
import { Devtools } from "@ui/components/devtools";
import { Downloader } from "@ui/components/downloader";
import { AutoBestQuality } from "@ui/components/auto-best-quality";
import { DiscordRPC } from "@ui/components/discord-rpc";
import { Settings } from "@ui/components/settings";
import { AutoLiker } from "@ui/components/auto-liker";
import { ExperimentsToggle } from "@ui/components/experiments-toggle";
import { Playground } from "@ui/components/playground";
import { ScaleChanger } from "@ui/components/scale-changer";
import { CustomThemes } from "@ui/components/custom-themes";
import { Backgrounds } from "@ui/components/backgrounds";
import { Lyrics } from "@ui/components/lyrics";
import { NewYearSnowfall, NewYearSnowfallAnimation } from "@ui/components/snowfall-animation";

import { Button } from "./components/ui/button";

import logo from "@ui/assets/logo.webp?inline";
import discordBg from "@ui/assets/discord-bg.png?inline";

import { FaDiscord, FaGithub } from "react-icons/fa";
import { RxUpdate } from "react-icons/rx";

const IS_DEV = false;
const DISCORD_INVITE_URL = "https://discord.gg/4nK7nk2sY8";
const GITHUB_REPO_URL = "https://github.com/alexeev-prog/YandexMusicBetaMod";
const RELEASES_URL = `${GITHUB_REPO_URL}/releases/latest`;
const NEWS_JSON_URL = "https://raw.githubusercontent.com/alexeev-prog/YandexMusicBetaMod/refs/heads/master/.meta/meta.json";

const PROFILE_SELECTORS = [
  'div[class*="NavbarDesktopUserWidget_userProfileContainer"]',
  '[data-test-id="NAVBAR_USER_PROFILE"]',
  'aside[data-test-id="NAVBAR"] div[class*="UserWidget"]',
];

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <div className="text-muted-foreground mt-4 mb-0 px-5 text-[11px] font-semibold tracking-[0.14em] uppercase">
      {children}
    </div>
  );
}

export default function App() {
  const [mountNode, setMountNode] = useState<HTMLDivElement | null>(null);
  const [isSheetOpen, setIsSheetOpen] = useState(IS_DEV);
  const [devtoolsEnabled, setDevtoolsEnabled] = useState(false);

  const appMetaQuery = useQuery({
    queryKey: ["appMeta"],
    queryFn: async () => {
      const response = await fetch(NEWS_JSON_URL);
      if (response.status !== 200) throw new Error("Failed to fetch app meta");
      return response.json();
    },
    enabled: true,
    retry: 1,
    staleTime: 1000 * 60 * 30,
  });

  useEffect(() => {
    (async () => {
      setDevtoolsEnabled(((await window.yandexMusicMod.getStorageValue("devtools/enabled")) || false) as boolean);
    })();

    return window.yandexMusicMod.onStorageChanged((key: string, value: any) => {
      if (key === "devtools/enabled") setDevtoolsEnabled(Boolean(value));
    });
  }, []);

  useEffect(() => {
    const containerId = "mod-sheet-container";
    let frame: number | null = null;

    const findTarget = () => {
      for (const selector of PROFILE_SELECTORS) {
        const element = document.querySelector(selector);
        if (element) return element;
      }
      return null;
    };

    const placeButton = () => {
      const target = IS_DEV ? document.body : findTarget();
      let container = document.getElementById(containerId) as HTMLDivElement | null;

      if (target) {
        if (!container) {
          container = document.createElement("div");
          container.id = containerId;
        }
        container.style.position = "";
        container.style.left = "";
        container.style.bottom = "";
        container.style.zIndex = "";
        container.style.display = "flex";
        container.style.justifyContent = "center";

        if (container.parentElement !== target.parentNode || container.nextSibling !== target) {
          target.parentNode?.insertBefore(container, target);
        }
        setMountNode(container);
        return;
      }

      if (!container) {
        container = document.createElement("div");
        container.id = containerId;
        container.style.cssText = "position:fixed;left:12px;bottom:96px;z-index:99980;display:flex;justify-content:center;";
        document.body.appendChild(container);
      }
      setMountNode(container);
    };

    const schedulePlace = () => {
      if (frame !== null) return;
      frame = requestAnimationFrame(() => {
        frame = null;
        placeButton();
      });
    };

    placeButton();
    const observer = new MutationObserver(schedulePlace);
    observer.observe(document.body, { childList: true, subtree: true });

    return () => {
      observer.disconnect();
      if (frame !== null) cancelAnimationFrame(frame);
    };
  }, []);

  const sheetTrigger = (
    <SheetTrigger className="flex w-full items-center justify-center gap-2.5 rounded-full border-2 border-[var(--ym-outline-color-primary-disabled)] p-[5px] text-[var(--ym-controls-color-primary-text-enabled_variant)] transition-colors duration-100 ease-in-out hover:bg-[var(--ym-surface-color-primary-enabled-list)] px-6 cursor-pointer">
      <div
        className="h-[25px] w-[25px] bg-contain bg-no-repeat shrink-0"
        style={{ backgroundImage: `url(${logo})` }}
      ></div>
      <span className="trigger-text hidden lg:inline">Меню мода</span>
      <NewYearSnowfallAnimation />
    </SheetTrigger>
  );

  return (
    <ThemeProvider>
      <Sheet open={isSheetOpen} onOpenChange={setIsSheetOpen}>
        {mountNode && createPortal(sheetTrigger, mountNode)}
        <Toaster position="bottom-right" />

        <SheetContent side="left" className="w-full p-0" onOpenAutoFocus={(e) => e.preventDefault()}>
          <div
            id="header"
            className="flex shrink-0 items-center justify-between px-4"
            style={{
              height: "var(--ym-spacer-size-xxxl)",
              backgroundColor: "var(--ym-background-color-primary-enabled-basic)",
            }}
          />

          <div className="bg-card/70 m-3 mb-0 flex items-center justify-between rounded-lg border border-border/60 px-3 py-2 shadow-sm backdrop-blur-sm">
            <div className="flex min-w-0 items-center gap-2">
              <div
                className="h-6 w-6 shrink-0 bg-contain bg-no-repeat"
                style={{ backgroundImage: `url(${logo})` }}
              />
              <div className="flex min-w-0 flex-col">
                <span className="text-foreground truncate text-sm font-semibold leading-tight">Yandex Music Mod</span>
                <span className="text-muted-foreground text-[11px] leading-tight">
                  v{import.meta.env.VITE_MOD_VERSION} · by alexeev-prog
                </span>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="outline"
                    size="icon"
                    className="h-8 w-8"
                    onClick={() => window.open(DISCORD_INVITE_URL, "_blank", "noreferrer")}
                  >
                    <FaDiscord className="text-blue-500 h-[1.1rem]! w-[1.1rem]!" fill="currentColor" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="bottom">
                  <p>Discord сервер</p>
                </TooltipContent>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="outline"
                    size="icon"
                    className="h-8 w-8"
                    onClick={() => window.open(GITHUB_REPO_URL, "_blank", "noreferrer")}
                  >
                    <FaGithub className="text-foreground h-[1.1rem]! w-[1.1rem]!" fill="currentColor" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="bottom">
                  <p>Исходный код форка на GitHub</p>
                </TooltipContent>
              </Tooltip>
            </div>
          </div>

          <ScrollArea
            className="flex h-full flex-col overflow-hidden overflow-x-hidden overflow-y-auto rounded-md p-1 pt-0"
            viewportClassName="gap-1"
          >
            {appMetaQuery.isSuccess &&
              appMetaQuery.data?.modStable &&
              appMetaQuery.data.modStable !== import.meta.env.VITE_MOD_VERSION && (
                <div
                  className="bg-card/70 border-border/60 mx-3 mt-3 flex cursor-pointer flex-row items-center justify-center gap-3 rounded-lg border px-4 py-3 transition-all hover:scale-[1.01]"
                  onClick={() => window.open(appMetaQuery.data.downloadUrl || RELEASES_URL, "_blank", "noreferrer")}
                >
                  <RxUpdate className="text-foreground h-[2rem]! w-[2rem]! shrink-0" fill="currentColor" />
                  <div className="flex flex-col items-start justify-center gap-0.5">
                    <span className="text-foreground text-sm font-semibold">
                      Доступно обновление v{appMetaQuery.data.modStable}
                    </span>
                    <span className="text-muted-foreground text-xs">Нажмите, чтобы скачать новую версию мода</span>
                  </div>
                </div>
              )}

            <SectionLabel>Музыка</SectionLabel>
            <Downloader />
            <Lyrics />

            <SectionLabel>Оформление</SectionLabel>
            <Backgrounds />
            <CustomThemes />
            <FontChanger />
            <ScaleChanger />
            <NewYearSnowfall />

            <SectionLabel>Интеграции</SectionLabel>
            <DiscordRPC />
            <AutoBestQuality />
            <AutoLiker />

            <SectionLabel>Система</SectionLabel>
            <Settings />
            <Devtools />
            {devtoolsEnabled && <ExperimentsToggle />}
            {devtoolsEnabled && <Playground />}

            <div className="m-4 mt-6 flex flex-col items-center justify-center gap-3">
              <div
                className="border-violet-400/70 flex w-full cursor-pointer flex-row items-center justify-center gap-3 rounded-xl border px-2 py-3 opacity-90 transition-all hover:scale-[1.01] dark:opacity-100"
                style={{
                  backgroundImage: `url(${discordBg})`,
                  backgroundSize: "contain",
                  backgroundRepeat: "repeat-x",
                  zoom: ".9",
                }}
                onClick={() => window.open(DISCORD_INVITE_URL, "_blank", "noreferrer")}
              >
                <FaDiscord className="text-white h-[2.2rem]! w-[2.2rem]! shrink-0" fill="currentColor" />
                <div className="flex flex-col items-start justify-center gap-0.5">
                  <span className="text-white text-base font-semibold">Yandex Music Mod</span>
                  <span className="text-slate-200 text-xs">Присоединяйтесь к нам в Discord</span>
                </div>
              </div>
              <div className="text-muted-foreground text-center text-[11px] leading-relaxed">
                Форк{" "}
                <button
                  type="button"
                  className="underline hover:text-foreground cursor-pointer"
                  onClick={() => window.open(GITHUB_REPO_URL, "_blank", "noreferrer")}
                >
                  alexeev-prog/YandexMusicBetaMod
                </button>
                <br />
                Оригинальный проект: Stephanzion/YandexMusicBetaMod
              </div>
            </div>
          </ScrollArea>

          <div className="m-3 mt-2 flex flex-row">
            <Button variant="outline" className="text-foreground flex-1" onClick={() => setIsSheetOpen(false)}>
              Закрыть
            </Button>
          </div>
        </SheetContent>
      </Sheet>
    </ThemeProvider>
  );
}
