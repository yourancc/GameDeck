# GameDeck · Local Game Library

[简体中文](README.md) · **English**

A NetEase Cloud Music–styled desktop game manager: cover wall, one-click launch, category filters, one-click removal, and CLI/SKILL based adding. The UI ships with 简体中文 / English (Folders → Language, applied instantly).

![GameDeck demo: dropping 3 shortcuts at once → cover wall → category filter → game detail → list view → language switch](docs/demo.gif)

<sub>Recorded from the real app — it opens with a batch drag & drop (three shortcuts imported in one gesture, 61 → 64 games), not a mockup. Re-record with `GAMEDECK_SHOT=1 GAMEDECK_SHOT_MODE=demo` plus optional `GAMEDECK_DEMO_DROP="path1;path2"` (files to "drop" into the window), then `node scripts/make-demo-gif.cjs --w 700 --fps 6`.</sub>

## Repository

Source: <https://github.com/yourancc/GameDeck> (private, default branch `master`)

```powershell
git clone https://github.com/yourancc/GameDeck.git
cd GameDeck
npm install          # first time only; the npmmirror Electron mirror is much faster in CN
npm start
```

The repository holds **code only**: `data/` (library, cover cache, RAWG key), `node_modules/` and `dist/` are all in `.gitignore` and never uploaded. On a new machine just scan your folders again to rebuild the library.

## Quick start

```powershell
npm start            # run in development
npm run pack:win     # build the single-file exe (output in dist/)
```

Closing the window minimizes to the tray; quit from the tray menu. The library starts empty — add scan folders under "Folders" and hit scan to import in bulk.

## Features

| Feature | Where | Notes |
| --- | --- | --- |
| Cover wall | Left sidebar → Wall | Grid and list views; hover reveals a red play button, double-click also launches |
| One-click launch | Card ▶ / red button in the bottom bar / double-click | Prefers the `.lnk` (keeps the working directory), otherwise runs the exe directly |
| Playtime | Right side of the bottom bar | Polls every 5s across the whole library, writes total time / launch count / last played on exit; the bottom bar shows the live "this run" timer |
| Languages | Top of the Folders page | 简体中文 / English switch, text and time formats update immediately (game and category names stay as-is); stored as `ui.lang` in `config.json` |
| Categories | Left sidebar → Categories | Tags are the categories; clicking a tag on the detail page cross-filters, editable in the edit dialog |
| One-click removal | Detail page / bottom bar "Remove" | Three choices: ① run the game's uninstaller (default; if none is found the install folder is opened so you can delete it yourself) ② move the whole folder to the recycle bin ③ remove from library only |
| Folder management | Left sidebar → Folders | Add multiple scan roots, toggle them, set scan depth (1–5), then "Scan these folders" to discover games in bulk |
| Health check | Left sidebar → Health check | Broken launch targets, suspected duplicate installs, leftover folders, missing covers |
| Add games | Top bar "＋ Add game", scan, CLI | All three write to the same store |
| Drag & drop import | Drop files anywhere in the window | Accepts **exe / .lnk shortcut / game folder / Steam link (`steam://`, `.url`, store page)**; select several icons and drag them together — the overlay shows "Drop to add N"; dedupe only by exe / shortcut / appid (not by install folder, so desktop shortcuts don't collide); covers and descriptions are filled in afterwards |
| Steam games | Drop a `steam://` link, or enter an appid | Name/description/genres/portrait cover come from the Steam store API; launching uses `steam://rungameid`, uninstalling uses Steam's own uninstaller; an existing entry with the same game just gets the appid attached |
| Covers | Detail page "Change cover / Search cover" | "Search cover" runs RAWG → Bangumi → VNDB → Baidu Images for a portrait image; you can also pick a local file |
| Metadata card | Middle of the detail page | Shows every field fetched from RAWG (original title / genres / developer / publisher / platforms / release / rating / Metacritic / playtime / stores / ESRB / tags / website), with one click to merge genres into categories |
| Tray / hotkey | — | `Alt+Space` summons the window and focuses search (falls back to `Ctrl+Alt+G` if taken) |

Shortcuts: `Ctrl+F` search, `Esc` close dialog / clear search, `F5` reload library, `Alt+←` back.

## How playtime is measured

`scripts/playtime.cjs` is a standalone module (unit-testable without Electron): `node scripts/test-playtime-real.cjs`.

1. **Candidate process names**: every "plausible exe" inside the install folder counts as a signature (up to 16, two levels deep), so launcher-style games (`Launcher.exe` / `开始游戏.exe`) and renamed Unity builds are matched. Uninstallers and `setup/update/crash/vcredist` are excluded.
2. **Generic runtimes are ignored**: `msedgewebview2` / `chrome` / `python` / `dotnet` and friends run everywhere; counting them would make WebView2-shell games look permanently "playing".
3. **Same-name exe disambiguation**: when several games share `Project.exe`, the real process path is resolved and matched against the install folder, so launching one game no longer credits two.
4. **Polling and settlement**: one `tasklist` per 5s covers the whole library (~150 ms for 250+ processes); two consecutive misses count as exit and are persisted; `flush()` on quit settles every open session.
5. **Externally launched games count too**: starting from the desktop or the Steam client works, because matching is by process rather than by "launched from GameDeck".

## Data

```
data/
├─ library.json        # the library (shared by GUI and CLI)
├─ config.json         # scan folders + RAWG key + UI language
├─ covers/             # cover cache <id>.jpg
├─ thumbs/             # 360px-wide thumbnails <id>.jpg (first paint loads these only)
├─ meta/               # fetched metadata cache <id>.json (7 days)
├─ aliases.json        # Chinese name → English/Japanese aliases
└─ icon.png            # tray icon generated at runtime
```

`config.json`:

```json
{
  "version": 1,
  "depth": 3,
  "ui": { "lang": "zh-CN" },
  "scanRoots": [
    { "path": "D:\\game", "enabled": true },
    { "path": "E:\\game", "enabled": false }
  ]
}
```

Main fields of one `library.json` record:

```json
{
  "id": "g_60cd5c0bb6",
  "name": "Split Fiction",
  "tags": ["Co-op", "Action Adventure", "AAA"],
  "group": "Disk D",
  "dir": "D:\\steam\\steamapps\\common\\Split Fiction",
  "exe": "D:\\steam\\...\\SplitFiction.exe",
  "lnk": "D:\\GameShortcuts\\Split Fiction.lnk",
  "sizeBytes": 94122729472,
  "desc": "Hazelight co-op action adventure",
  "playCount": 0, "playSeconds": 0, "lastPlayedAt": null,
  "favorite": false, "source": "md"
}
```

## CLI

```powershell
node cli\gamedeck.cjs list --sort size --limit 10
node cli\gamedeck.cjs add --name "Hollow Knight" --exe "D:\game\Hollow\Hollow.exe" --tags "Action,Indie"
node cli\gamedeck.cjs add --lnk "%USERPROFILE%\Desktop\Hollow Knight.lnk"   # takes the name from the shortcut
node cli\gamedeck.cjs stats --json
node cli\gamedeck.cjs roots --add "F:\games" --depth 3
node cli\gamedeck.cjs scan --import          # scan the folders configured in config.json
node cli\gamedeck.cjs remove "Hollow Knight" --uninstall
```

The three removal modes (same as the UI):

| Command | Behaviour |
| --- | --- |
| `remove "name" --uninstall` | Looks for `unins000.exe` / `uninstall*.exe` / `*uninstall*.exe` in the game folder (two levels deep), scores candidates by name and size, then runs one; if none exists it prints and opens the install folder (exit code 5) |
| `remove "name" --files` | Moves the whole folder to the recycle bin (restorable) |
| `remove "name"` | Removes from the library only |

Full command list and agent conventions: `SKILL.md`.

## Layout

```
main.js               Electron main: window/library/launch/playtime/removal/covers/scan/tray
preload.js            contextBridge whitelist API
src/index.html        Vue template (no build step, global Vue build)
src/styles.css        Cloud-Music-style styling
src/app.js            renderer logic
src/i18n.js           i18n: zh-CN / en-US dictionaries + runtime whole-sentence substitution
cli/gamedeck.cjs      CLI
scripts/store.cjs     data layer (shared by GUI and CLI)
scripts/playtime.cjs  playtime tracker (pure Node, unit-testable)
scripts/lnk.cjs       Windows shortcut reader (CLI)
scripts/steam.cjs     Steam support: link parsing / store API / official covers / install dir lookup
scripts/import-md.js  import from the game list markdown
scripts/png.cjs       runtime PNG icon generator
SKILL.md              agent usage notes
```

## Metadata and covers (results are cached)

The "Folders" page has a **Metadata sources** block: fill in a RAWG key (already configured) and hit "Fill metadata" to run the whole library through:

| Order | Source | Notes |
| --- | --- | --- |
| 1 | **RAWG** (rawg.io) | The default source. `api.rawg.io` requires a key (free, rawg.io/apidocs) set in the UI or via `RAWG_API_KEY`. On a hit it writes description, rating, ratings count, release date, **genres / tags / platforms / developers / publishers / stores / ESRB / Metacritic / average playtime / website / Reddit** |
| 2 | **Bangumi** (bgm.tv) | No key, best Chinese coverage. The Chinese description **overwrites** the old one; the portrait cover (`lain.bgm.tv`) is downloaded and archived |
| 3 | **VNDB** (api.vndb.org) | No key, visual novels only. English descriptions only, so it is used **only when no description exists** |

### Fetch and override rules

- **Source priority × candidate names**: RAWG tries every candidate name (own name + aliases from `data/aliases.json`) first, then Bangumi, then VNDB. Otherwise a Chinese name missing on RAWG would fall through to Bangumi and aliases would never reach RAWG.
- **Chinese descriptions win**: RAWG descriptions are mostly English and are used as body text only when no Chinese description exists yet; the English draft is stored in `meta.descRaw` and can be expanded on the detail page. Bangumi's Chinese text always overwrites.
- **Genres → categories**: RAWG `genres` are translated (Action→动作, Indie→独立, RPG→角色扮演 …) and merged into `tags`, so sidebar counts follow; the metadata card also offers a manual "Import genres into tags" (idempotent).
- **RAWG images never replace an existing cover**: `background_image` is often an in-game screenshot and is only used when there is no cover at all.

### Detail page metadata card

The card shows every importable field: original title, genres, developer, publisher, platforms, release, RAWG rating and rating count, Metacritic, average playtime, stores, ESRB, ratings count, tags, website/Metacritic/Reddit links. Two buttons at the top right: `Import genres into tags`, `Fetch again`.

### Covers

- Priority: RAWG / Bangumi / VNDB portrait art → Baidu Images (scored by portrait ratio, size, source site) → a `cover.*` / `封面.*` bundled in the game folder (`node scripts/covers-from-dir.cjs`) → a generated placeholder.
- Obscure/test builds (e.g. only a test package exists) have no real cover anywhere. Instead of advertising screenshots, `scripts/gen-placeholder.py` draws a dark gradient with a vertical title, so the wall still looks systematic; replace it later with "Change cover".
- Cards crop covers to 2:3; adjust `.grid`'s `minmax(216px, 1fr)` in `src/styles.css` to change the size.

```powershell
node scripts/enrich-meta.cjs --all [--force] [--covers-only]   # batch metadata
node scripts/cover-search.cjs                                  # search one cover (same as the GUI)
node scripts/repair-desc.cjs                                   # backfill Chinese descriptions from the list
node scripts/covers-from-dir.cjs [--apply]                     # harvest bundled covers
python scripts/gen-placeholder.py data/ph-list.json            # draw placeholder covers
```

Steam: `store.steampowered.com/api/appdetails` and `cdn.cloudflare.steamstatic.com` work locally; `steamdb.info` is Cloudflare-403. So Steam games (`steam://rungameid/<appid>`, `.url`, store links, bare appids) use the official store API plus the official portrait cover `library_600x900.jpg` (exactly 2:3); everything else goes through RAWG / Bangumi / VNDB / Baidu.

## Packaging into a single exe (portable)

```powershell
npm i                       # electron + electron-builder
npm run pack:win            # output: dist\GameDeck-1.0.0-portable.exe
```

- Single file, no install, double-click to run; the binary (~105 MB) contains **no** game data or covers.
- The data folder defaults to a `data` directory **next to the exe** (`library.json`, `covers\`, `meta\` `steam\` caches). Drop the exe into this project's `GameDeck` folder and it reuses the existing library; to move machines, copy `exe + data`.
- The data folder can be moved to any drive under "Folders → Data folder": the library and covers are migrated, then the app restarts; "Reset to default" returns to `data` next to the exe. A custom path is stored in `data-path.txt` beside the exe.
- Or force it with an environment variable: `set GAMEDECK_HOME=D:\GameDeckData`.
- If the first build stalls on downloads: `$env:ELECTRON_MIRROR='https://npmmirror.com/mirrors/electron/'; $env:ELECTRON_BUILDER_BINARIES_MIRROR='https://npmmirror.com/mirrors/electron-builder-binaries/'`.

### Startup speed: prefer the unpacked build

| Form | Time to window | Why |
| --- | --- | --- |
| Portable single exe | **6.9 s** | NSIS unpacks 105 MB into 358 MB under `%TEMP%\GameDeck` on every launch and cleans up on exit |
| Unpacked build (`dist\win-unpacked`, or the `dist\GameDeck-1.0.0-win-x64.zip` extracted) | **0.45 s** | runs in place, nothing to unpack |

Use the extracted zip day to day (put `GameDeck.exe` next to the data folder, or point "Data folder" at it after the first run); hand out the single exe when sharing.

### First-paint covers

`data\thumbs\` holds 360 px-wide JPEG thumbnails (61 files, 2 MB total, vs 43.5 MB of originals); the wall loads only those with `loading="lazy"` and fills in missing ones in batches 1.5 s after start, without blocking the window. To rebuild:

```powershell
.\node_modules\electron\dist\electron.exe scripts\gen-thumbs.cjs          # only missing/stale
.\node_modules\electron\dist\electron.exe scripts\gen-thumbs.cjs --force  # rebuild all
```

## Known trade-offs

- Games without a cover get a generated dark placeholder (gradient + vertical title + category chip) so a wall of 56 games is never empty.
- Covers come from RAWG → Bangumi → VNDB → Baidu Images; obscure/test builds have no real cover anywhere, so a placeholder beats an ad image or screenshot.
- Cards crop to 2:3 (23 originals in the library already match); a few landscape screenshots lose their sides — replace them on the detail page.
- Playtime matching is by exe names found in the install folder, not only `game.exe`; launchers are covered, but launches that are pure cloud streaming with no local exe only count as launch events.
- "Run uninstaller" depends on the game shipping one: 9 of 56 games have it (LoL, Where Winds Meet, Black Desert, RPG Maker titles…); the rest (Steam direct installs, Battle.net, pure portable builds) open the install folder so you can delete manually or use "Move to recycle bin".
- After uninstalling, the folder is polled every 5 s to confirm deletion (folder gone, or no exe for 3 consecutive scans) for up to 20 minutes; `F5` refreshes manually meanwhile.
- Scanning infers games from folder names + exes; same-named different versions each get an entry, and subfolders of already-imported games are skipped to avoid duplicates.