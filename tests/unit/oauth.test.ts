import { describe, expect, test, beforeEach } from "bun:test";
import { createHmac } from "node:crypto";

import { extractOAuthToken, getOAuthToken, getClientHeader, getSecretKey, getSign, getRuntimeInfo } from "../../src/mod/features/utils/api";

const storage = new Map<string, string>();
const cookieState = { value: "" };

function installBrowserStubs() {
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
      clear: () => storage.clear(),
    },
  });
  Object.defineProperty(globalThis, "document", {
    configurable: true,
    value: {
      get cookie() {
        return cookieState.value;
      },
      set cookie(value: string) {
        const pair = value.split(";")[0] ?? "";
        const [name = "", rawValue = ""] = pair.split("=");
        const existing = new Map<string, string>();
        for (const part of cookieState.value.split("; ")) {
          if (!part) continue;
          const index = part.indexOf("=");
          if (index > 0) existing.set(part.slice(0, index), part.slice(index + 1));
        }
        if (rawValue === "" || value.includes("Expires=Thu, 01 Jan 1970")) existing.delete(name);
        else existing.set(name, rawValue);
        cookieState.value = [...existing.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
      },
    },
  });
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: {
      yandexMusicMod: { platform: "linux" },
      musicDesktop: { runtime: { platform: "linux", version: "5.132.0" } },
    },
  });
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: { userAgent: "Mozilla/5.0 (X11; Linux x86_64)" },
  });
}

describe("OAuth token extraction", () => {
  beforeEach(() => {
    storage.clear();
    cookieState.value = "";
    installBrowserStubs();
  });

  test("extractOAuthToken handles raw, JSON, object and OAuth prefix", () => {
    expect(extractOAuthToken("abc123")).toBe("abc123");
    expect(extractOAuthToken("OAuth abc123")).toBe("abc123");
    expect(extractOAuthToken('{"value":"abc123","expires":"2077-01-01"}')).toBe("abc123");
    expect(extractOAuthToken({ value: "abc123" })).toBe("abc123");
    expect(extractOAuthToken({ accessToken: "abc123" })).toBe("abc123");
    expect(extractOAuthToken("")).toBeNull();
    expect(extractOAuthToken(null)).toBeNull();
    expect(extractOAuthToken("   ")).toBeNull();
  });

  test("reads OAuth token from 5.132 cookie storage", () => {
    const payload = encodeURIComponent(JSON.stringify({ value: "cookie-token-123", expires: 365 }));
    cookieState.value = `foo=bar; oauth=${payload}`;
    expect(getOAuthToken()).toBe("OAuth cookie-token-123");
  });

  test("supports URL-encoded raw cookie values and falls back to localStorage", () => {
    cookieState.value = `oauth=${encodeURIComponent("OAuth raw-token")}`;
    expect(getOAuthToken()).toBe("OAuth raw-token");

    cookieState.value = "";
    storage.set("oauth", JSON.stringify({ value: "local-token" }));
    expect(getOAuthToken()).toBe("OAuth local-token");
  });

  test("returns null for missing or invalid token", () => {
    expect(getOAuthToken()).toBeNull();
    localStorage.setItem("oauth", JSON.stringify({ value: "" }));
    expect(getOAuthToken()).toBeNull();
    localStorage.setItem("oauth", "not-json");
    expect(getOAuthToken()).toBe("OAuth not-json");
  });

  test("client header uses runtime version and platform", () => {
    expect(getClientHeader()).toBe("YandexMusicDesktopAppLinux/5.132.0");
  });


  test("falls back to localStorage when cookie is malformed, and handles nested object", () => {
    cookieState.value = "oauth=%E0%A4%A"; // битый percent-encoding
    storage.set("oauth", JSON.stringify({ value: { value: "nested-token" } }));
    expect(getOAuthToken()).toBe("OAuth nested-token");
  });

  test("extracts token from accessToken/object variants", () => {
    expect(extractOAuthToken({ access_token: "t1" })).toBe("t1");
    expect(extractOAuthToken('"quoted-token"')).toBe("quoted-token");
    expect(extractOAuthToken({ value: "" })).toBeNull();
  });

  test("returns platform runtime info and secret key", () => {
    expect(getRuntimeInfo()).toEqual({ platform: "linux", version: "5.132.0" });
    expect(getSecretKey()).toBe("uVNvVMAvdrvjtwN0VlhEt2");
  });

  test("HMAC signature matches reference implementation", async () => {
    const data = "1700000000track-idlosslessflacencraw";
    const secret = "uVNvVMAvdrvjtwN0VlhEt2";
    const result = await getSign({ secretKey: secret, data });
    expect(result.isOk()).toBe(true);
    const expected = createHmac("sha256", secret).update(data).digest("base64").slice(0, -1);
    expect(result._unsafeUnwrap()).toBe(expected);
  });
});
