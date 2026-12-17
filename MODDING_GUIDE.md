# Гайд по разработке и сборке YandexMusicBetaMod (fork alexeev-prog)

## Что представляет собой проект

`YandexMusicBetaMod` — автоматический патчер, который берёт установщик Яндекс Музыки, вносит изменения и собирает модифицированное приложение. Форк поддерживает новые версии клиента (включая 5.112.0+) и сборку под Linux.

## Как работает патчер

Основные этапы работы патчера (`src/patcher/patcher.ts`):

1. Получение манифеста обновлений для текущей платформы (`latest.yml`, `latest-linux.yml`, `latest-mac.yml`) или использование локального установщика через `YANDEX_MUSIC_INSTALLER`.
2. Распаковка установщика (`.deb`, `.exe`, `.zip` и др.) и извлечение `app.asar`.
3. Патчинг `index.js` (main-process), `preload.js` и `package.json`.
4. Сборка модов (`renderer`, `preload`, `main`).
5. Подключение `renderer.js` и `renderer.css` ко всем HTML-страницам приложения.
6. Установка зависимостей мода и сборка релиза: `electron-builder` собирает AppImage, а `.deb` формируется собственным стабильным сборщиком на `ar`/`tar` (без зависимости от fpm и `libcrypt.so.1`).

---

## Быстрый старт

### 1. Установите Bun

```bash
bun --version
```

Если Bun не установлен, скачайте его с https://bun.sh.

### 2. Клонируйте репозиторий

```bash
git clone https://github.com/alexeev-prog/YandexMusicBetaMod.git
cd YandexMusicBetaMod
```

### 3. Установите зависимости

```bash
bun install
```

### 4. Запустите патчер

```bash
bun start
```

Полезные переменные окружения:

```bash
# Собрать конкретную версию с сервера обновлений (если она там доступна)
YANDEX_MUSIC_VERSION=5.112.0 bun start

# Использовать заранее скачанный установщик (.deb/.exe/.zip)
YANDEX_MUSIC_INSTALLER=/path/to/Yandex_Music_amd64_5.112.0.deb bun start

# Явно выбрать платформу манифеста
YANDEX_MUSIC_PLATFORM=linux bun start

# Открыть DevTools при запуске
AUTO_OPEN_DEVTOOLS=true bun start
```

Готовые артефакты сборки копируются в каталог `release/`.

---

## Структура проекта

- `src/patcher/*` — логика патчера и сборки.
- `src/mod/renderer.ts` — входная точка renderer-части мода.
- `src/mod/preload.ts` — API-мост между renderer и main (`contextBridge`).
- `src/mod/main.js` — main-process логика (IPC, настройки, скачивание, ffmpeg).
- `src/mod/features/*` — модули модов:
  - `plus-unlocker` — обход Плюса, рекламы и недоступных треков;
  - `lyrics` — тексты песен через LRCLIB и свои тексты;
  - `backgrounds` — пресеты и пользовательские фоны интерфейса;
  - `auto-best-quality` — качество воспроизведения и пресеты эквалайзера;
  - `custom-themes`, `font-changer`, `scale-changer` — кастомизация оформления;
  - `discord-RPC` — Discord Rich Presence;
  - `auto-best-quality`, `auto-liker`, `devtools`, `experiments-toggle`, `settings`.
- `src/mod/features/ui/*` — React-интерфейс бокового меню.
- `scripts/debug-copy-ui.js` — быстрый цикл обновления UI без полной пересборки.
- `tests/unit/*.test.ts` — unit-тесты на Bun (`bun test tests/unit`).
- `tests/download.test.cjs` — интеграционные тесты скачивания на Node (`node --test tests/download.test.cjs`).
- `.versions/<версия>/...` — промежуточные и итоговые файлы сборки.
- `release/` — итоговые релизные файлы (`YandexMusicMod-<версия>-<версия мода>-linux-x86_64.AppImage` и `.deb`).

---

## Архитектура выполнения после патчинга

### Main-process (`index.js` + инжект `src/mod/main.js`)

- `ipcMain.handle` и `ipcMain.on`
- настройки в `mod_settings.json` (`userData` приложения)
- скачивание треков: AES-CTR расшифровка, `ffmpeg-static`, метаданные и обложки
- запуск Discord RPC

### Preload (`preload.js` + инжект `src/mod/preload.ts`)

- безопасная прокидка IPC-методов в renderer через `window.yandexMusicMod`
- `platform`, настройки, выбор папки, скачивание, `axios`, сброс настроек

### Renderer (`src/mod/renderer.ts`)

- перехват API через `initFetchInterceptor()`
- инициализация текстов (`initLyrics`) и фонов (`initBackgrounds`)
- запуск React-интерфейса мода

### UI (`src/mod/features/ui`)

- боковое меню с поиском и настройками
- карточки разделов: загрузка, тексты, оформление, интеграции, система
- состояние сохраняется в `mod_settings.json` через `window.yandexMusicMod.*`

---

## Добавление собственного мода

### Шаг 1. Создайте модуль фичи

Создайте папку `src/mod/features/compact-player` и файл `compact-player.ts`:

```ts
const STYLE_ID = "yandex-music-mod-compact-player-style";

async function syncCompactPlayerStyle() {
  const enabled = (await window.yandexMusicMod.getStorageValue("compact-player/enabled")) === true;
  document.getElementById(STYLE_ID)?.remove();
  if (!enabled) return;

  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = `div[class*="PlayerBar_root_"] { min-height: 56px !important; }`;
  document.head.appendChild(style);
}

window.yandexMusicMod.onStorageChanged((key: string) => {
  if (key === "compact-player/enabled") void syncCompactPlayerStyle();
});

void syncCompactPlayerStyle();
```

Файл `index.ts`:

```ts
import "./compact-player";
```

### Шаг 2. Подключите мод в renderer

Добавьте импорт в `src/mod/renderer.ts`:

```ts
import "./features/compact-player";
```

`initFetchInterceptor()` должен запускаться раньше фич, которые модифицируют API-ответы.

### Шаг 3. Добавьте карточку в UI

Используйте `ExpandableCard`, `Switch`, `Label` и `window.yandexMusicMod.getStorageValue/setStorageValue`. Готовый пример — `src/mod/features/ui/components/backgrounds.tsx`.

### Шаг 4. Соберите и проверьте

```bash
bun run typecheck
bun run ui:build
bun start
```

Быстрая перекомпиляция UI без полной сборки:

```bash
bun run ui:dev
```

Скрипт автоматически выбирает последнюю версию из `.versions/` (или берёт `YANDEX_MUSIC_VERSION`). После обновления файлов перезапустите окно приложения.

---

## Новые API мода

### Тексты песен

- Настройки: `lyrics/enabled`, `lyrics/preferSynced`, `lyrics/unlockNonMusic`.
- Перехват: `GET /tracks/{id}/lyrics` → синтетический `downloadUrl` `/mod-lyrics/{id}?format=TEXT|LRC`.
- Источники: свои тексты (IndexedDB `yandex-music-mod-lyrics`) → кэш → LRCLIB.

### Фоны интерфейса

- Настройки: `backgrounds/enabled`, `backgrounds/preset`, `backgrounds/blur`, `backgrounds/dim`, `backgrounds/fit`.
- Пресеты: `aurora`, `ocean`, `sunset`, `graphite`, `violet`, `emerald`; своё изображение хранится в IndexedDB `yandex-music-mod-backgrounds`.

### Скачивание

- Настройки: `download/quality` (`lossless` / `nq` / `lq`), `download/embedCover`, `download/embedMetadata`.
- Поддерживаемые форматы: FLAC (`lossless`) и MP3 (320 / 128 kbps).
- Main-process сам выбирает расширение и кодек по `downloadInfo.codec`, расшифровывает `encraw` (AES-CTR) и собирает файл через `ffmpeg-static`.

---

## Хранение настроек

Настройки сохраняются в `mod_settings.json` в директории `electron.app.getPath("userData")`.

Формат ключей:

- `downloadFolderPath`
- `download/quality`
- `lyrics/enabled`
- `backgrounds/enabled`
- `custom-themes/accent`

Используйте префикс (`namespace`), чтобы избежать конфликтов между модами.

---

## Типовые проблемы

### Изменения в `main.js` не видны после `bun ui:dev`

Это нормально: `bun ui:dev` обновляет только renderer. Пересоберите приложение через `bun start` или отредактируйте `.versions/<версия>/mod/index.js` и перезапустите Electron.

### Не скачиваются треки

1. Проверьте, что `ffmpeg-static` установлен (`node_modules/ffmpeg-static/ffmpeg`).
2. Убедитесь, что `electron-builder` распаковал `ffmpeg-static` (`asarUnpack` в патчере).
3. Проверьте логи main-процесса: ошибки начинаются с `[Download]`.

### Новая зависимость не работает в `main.js`

`main.js` встраивается как обычный JS-текст:

- используйте `require(...)`, а не `import`;
- добавьте зависимость в `dependencies` корневого `package.json`;
- патчер переносит runtime-зависимости в `package.json` модифицированного приложения.

---

## Полезные приёмы

- DevTools: `Ctrl+Shift+I`
- запуск без сборки инсталлятора: закомментируйте вызов `electron-builder` в `src/patcher/patcher.ts` и запустите `bunx electron .versions/<версия>/mod`.
- Проверка типов: `bun run typecheck`.
- Сборка Linux-релиза: `bun run build:linux` (артефакты появятся в `release/`).
- Тесты: `bun test` (unit + интеграционные), `bun run test:network` (сетевой preview-тест, требует доступа к API Яндекса).
