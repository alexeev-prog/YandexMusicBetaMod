import { createContext, use, useEffect, useState, type ReactNode } from "react";

type ThemeType = {
  theme: string;
  setTheme: (theme: string) => void;
};

export const ThemeContext = createContext<ThemeType | null>(null);

function detectAppTheme(): string | null {
  const html = document.documentElement;
  const body = document.body;
  if (html.classList.contains("ym-dark-theme") || body?.classList.contains("ym-dark-theme")) return "dark";
  if (html.classList.contains("ym-light-theme") || body?.classList.contains("ym-light-theme")) return "light";
  return null;
}

export function ThemeProvider({
  children,
  defaultTheme = "system",
  storageKey = "shadcn-ui-theme",
}: {
  children: ReactNode;
  defaultTheme?: string;
  storageKey?: string;
}) {
  const [theme, setThemeState] = useState(() => localStorage.getItem(storageKey) ?? defaultTheme);

  useEffect(() => {
    const root = window.document.documentElement;

    const applyTheme = () => {
      let isDark: boolean;
      if (theme === "dark") {
        isDark = true;
      } else if (theme === "light") {
        isDark = false;
      } else {
        const appTheme = detectAppTheme();
        if (appTheme) {
          isDark = appTheme === "dark";
        } else {
          isDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
        }
      }

      root.classList.toggle("dark", isDark);
      root.classList.toggle("light", !isDark);
    };

    applyTheme();

    if (theme !== "system") return;

    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const observer = new MutationObserver(applyTheme);
    observer.observe(root, { attributes: true, attributeFilter: ["class"] });
    if (document.body) observer.observe(document.body, { attributes: true, attributeFilter: ["class"] });
    media.addEventListener("change", applyTheme);

    return () => {
      observer.disconnect();
      media.removeEventListener("change", applyTheme);
    };
  }, [theme]);

  return (
    <ThemeContext
      value={{
        theme,
        setTheme: (nextTheme: string) => {
          localStorage.setItem(storageKey, nextTheme);
          setThemeState(nextTheme);
        },
      }}
    >
      {children}
    </ThemeContext>
  );
}

export function useTheme(): ThemeType {
  const context = use(ThemeContext);

  if (context === null) {
    throw new Error("useTheme must be used within a ThemeProvider");
  }

  return context;
}
