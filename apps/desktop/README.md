# Titan Launcher

Desktop companion for [titan.tf](https://titan.tf): pre-install and update Titan's
custom content (materials, models, sounds, maps) so joining a server needs no
downloads, manage your TF2 `custom` folder, browse live Titan servers and play TF2.

Tauri v2 (Rust) + React 19 + Vite + TypeScript, styled with the shared `@hype/ui`
(shadcn, monochrome, Geist, dark/light).

![Content](docs/screenshots/content-installing.png)

## Features

| Area | What it does |
| --- | --- |
| Game detection | Finds Steam via the registry + `libraryfolders.vdf` (Windows), `~/.steam`, `~/.local/share/Steam`, Flatpak and Snap (Linux), `~/Library/Application Support/Steam` and the Windows Steam inside CrossOver and Whisky bottles, Wine apps (Sikarugir, Kegworks, Wineskin, Porting Kit) and plain Wine (`~/.wine`, other `~/*wine*` folders and `~/Games`) (macOS; Play and Connect then go to the Steam in that bottle, see `src-tauri/src/steam/bottles.rs`); reads `appmanifest_440.acf`; validates `tf/gameinfo.txt`; manual override in Settings. |
| Play | The sidebar's one PLAY button (#1505) opens a menu with Play, Servers and Idle mode (`play-menu.tsx`). Play starts TF2 with your launch options. While Steam notes TF2 as running it reads PLAYING with a Stop button (Windows), which posts `WM_CLOSE` to the game's window, the same as its X (`src-tauri/src/play.rs`). The launcher never opens, reads or changes the game's process, except for Idle mode's TF2 (next row). For 5 minutes after a join of your own it notices when TF2 ends or its window stops answering, and writes that to its log; when Steam wrote a crash file for TF2 meanwhile, or the window had hung, it offers to join again and sends titan.tf one client error with the map, the seconds since the join, crash file yes/no, hung yes/no and the launcher's version, never the server's address (#5270, `src-tauri/src/join/ended.rs`). |
| Idle mode | In PLAY's menu (#1505), also in Settings → Game (#1211), both on one state (`use-idle-mode.ts`): pick any live Titan server without a password (the last pick is remembered) and Start runs TF2 in the background on it through Steam's own `-applaunch`, with Valve's own options only: `-windowed -w 640 -h 480 -condebug -low -novid -nosound -nojoy -nostartupsound -nobrowser +fps_max 30 +connect <address>` (the address comes from the server list, never the UI; never `-insecure`, no game file changes). Not `-textmode`: VAC-secured servers refuse such a client (#1593). TF2 saves the size as the player's own, so the launcher notes screen size and window mode first (`idle-borrowed.json` next to its settings) and puts them back once TF2 has loaded, when it closes, at the next launcher start and before PLAY or a join (`idle/borrow.rs`); without those values, so also outside Windows, TF2 starts at the player's size. `tf/console.log` tells why a join failed (`idle/console.rs`); only what Idle mode's TF2 wrote is cut from it, and none of its lines leave the PC. On Windows its window is kept minimized while it loads and joins (at most 90 seconds, `idle/keep.rs`); after that it is the player's. A TF2 that is open already is taken over (Windows, #1593): it joins the server unless it is on it, is minimized, and Stop leaves it open; elsewhere it has to be closed first. A full server can't be picked, nor one with only the seats kept for Titan+ and staff by a player without them (#4289). While signed in, the launcher asks titan.tf whether TF2 is on a server (`/api/core/me/game`): PLAY's menu shows Joining, Running on, or what went wrong with Try again, and one message says so when it never joined, or when Steam hasn't opened TF2 after a minute. Once it is on the server and minimized, Windows is asked to run it at low power (efficiency mode and below-normal priority of the running process; TF2 saves none of it), and at its own speed again when the player opens the window, on Stop and when the launcher quits. While it runs, PLAY itself reads IDLE MODE with the server and Stop. Stop (Windows) posts `WM_CLOSE` to every window of TF2's process (`tf_win64.exe`/`tf.exe`) and ends the process only if it is still there 10 s later; elsewhere, Steam's own Stop closes it. Titan counts the player as AFK (`src-tauri/src/idle.rs`). Stop also ends a start that Steam still holds. Mock: `?mock=idle#settings`, also `idle-starting`, `idle-late`, `idle-joining`, `idle-not-joined`, `idle-left` and `idle-kept`. |
| Idle mode's Auto | The first choice in the same list (#1691), for signed-in players: titan.tf names the live server that needs players most (`POST /api/servers/auto-seed/next` with this PC's pings) and the launcher asks again when told, at most once a minute. A move is a `steam://connect/` link to the TF2 that runs, with the address from the launcher's own list. The menu and Settings show the server, its extra XP and why (`idle-mode.ts`). Auto ends, and titan.tf is told (`/stop`), on Stop, PLAY, a join of your own, sign-out, when TF2 closes and when the launcher quits (`src-tauri/src/idle/auto.rs`). Mock: `?mock=signed-in,idle-auto#settings`. |
| Titan content | Packs from `GET /api/content/packs`; install / update / verify / repair / uninstall into `tf/custom/titan-<pack>/`. Per-file sha256, delta updates (only changed files), parallel downloads with HTTP Range resume and retry + exponential backoff, progress events, cancel, disk-space check (incl. copies on volumes without hard links), reused files re-hashed, atomic swap (stage in `tf/titan_staging/packs/<pack>`, then rename; an interrupted swap is recovered on the next run). A file that two packs hold is downloaded once and stored once, as a hard link (`src-tauri/src/content/shared.rs`). Collections put the maps and the models and sounds of a game mode on one card: it installs only the parts that are missing, and suggests the other half once. |
| Download progress and speed | While something downloads, a card in the sidebar shows how far it is, the speed and the time left on every page; a click opens Downloads. Downloads also shows both speeds and the city the packs come from, read from the downloads' own `cf-ray` header (`src-tauri/src/content/speed.rs`, `src/lib/network-speed.ts`). The upload speed is only tested on a click: about 4 MB to `POST /api/content/upload-test`, which keeps nothing (`src-tauri/src/upload_test.rs`). Nothing is measured while TF2 runs. |
| HUDs and mods | mysthud, the Machine Attacks upgrade stations, Particle Reduction, the menu backgrounds and the Titan spray, downloaded from where their authors publish them and checked against known SHA-256 hashes (`src-tauri/src/content/mods/`), then unpacked into `tf/custom/titan-<key>/`. Same install, update, verify, repair and uninstall as the packs; mysthud follows its GitHub releases. Clear Payload Bar has no download: the launcher makes it from the player's own TF2 file (`content/mods/payload_bar/`), only next to TF2's default HUD. A HUD asks before it turns another one off, waits while Steam says TF2 is running, and files a player edited are kept on update. |
| HUDs | The HUD in use and the parked ones, also those a player added by hand. "Use this" parks the one in use in `tf/custom_disabled` and swaps the other in, all or nothing: the moves are noted in `tf/titan_staging/hud-swap.json` first, so a switch that was cut off is put right at the next start. Save as a zip, show in folder, turn off, delete with a question. The Builder tab (`#huds/builder`) is titan.tf's own HUD builder (`packages/site/src/components/tf2/hud/`) with an install as its last step: titan.tf turns the layout into TF2's files, the launcher puts them into `tf/custom` in a folder of their own and parks the HUD that was in use (`src-tauri/src/custom/built_hud.rs`). The layout and its fonts stay in that folder (`Edit in builder`), and TF2's own fonts on the board are read from the player's TF2. Whether TF2 runs comes from Steam's own note (registry, `registry.vdf`), never from the game's process. |
| Game settings | Downloads, TF2 tools (#844): field of view, crosshair, hit sounds, graphics, frame limit, connection and more as switches, sliders and lists, saved at once, with Undo for one or all. The launcher writes only `tf/cfg/titan-launcher.cfg`; `autoexec.cfg` and `config.cfg` are read, never changed. PLAY adds `+exec titan-launcher` after your launch options, so it runs after `autoexec.cfg`; the page says when both set the same thing. Joins from outside PLAY and Idle mode start TF2 without the file (`src-tauri/src/game_settings/`, mock scenarios `settings-autoexec`, `settings-too-long` and `settings-fail`). |
| Hit and kill sounds | Downloads, TF2 tools (#844), at `#downloads/sounds`: GameBanana's hit sounds and kill sounds to search, listen to (one at a time, at the page's own volume) and use with one click, with the author and a link to the page. The sound goes in as plain 16-bit WAV at `tf/custom/0-titan-hitsound/sound/ui/hitsound.wav` or `tf/custom/0-titan-killsound/sound/ui/killsound.wav`; a download with several sounds asks which. The page says what else in `tf/custom` brings one and which wins, and turns the sound on in Game settings when it was off. Needs TF2 closed (`src-tauri/src/content/mods/gamebanana/sounds/`, mock scenarios `sounds-down` and `sounds-lose`). |
| Files of a download | Every download's page lists its files as a branch tree with search, before and after install. |
| Installations | Lists folders and `.vpk`s (multi-chunk VPKs grouped) in `tf/custom` + `tf/custom_disabled` with type detection (HUD, hitsound, skin/model, map, sounds, config, Titan pack — VPK directory trees are parsed), where each one comes from (a Titan pack or mod from Downloads, TF2 itself, or added by hand), sizes, a branch tree with search of the files in each folder or VPK, read only when its row is opened (`src-tauri/src/custom/files.rs`), enable/disable, reveal in file manager, delete with confirmation, file-conflict detection, zip backup/restore (only Titan backups; zip-slip and zip-bomb safe; installed Titan packs are kept; the replaced folders go to `tf/titan_staging/pre-restore/<ts>`, newest 3 kept; rollback on failure). Titan pack folders are removed from the content page, and folder changes never race a pack install. |
| Servers | Servers in PLAY's menu is titan.tf's Play page (`/servers`) in the window (#944), with the real ping from this PC handed to it (`src-tauri/src/ping.rs`). Home's live servers and Quick connect use the list from `GET /api/servers` (name = live hostname), refreshed by `servers` hints of the live stream (`GET /api/live`, at most every 5 s) and polled every 30 s only while the stream is not open, favorites (also in the tray "Quick connect" menu), `steam://connect/<alias or ip:port>` (the alias only when it is a dialable host; display-name aliases like "titan.tf HK | MvM" use the address, see `src/lib/servers.ts`; saved favourites that stop matching are repaired from the list by server id or name), launch with configurable options (`steam://rungameid/440//<options>`). |
| Parties | Signed in, the player's party stands in a bar under every page of the launcher, with its members, chat and invites in a window above it, and Home lists who wants to play what (#2202). It is the website's own code (`packages/site/src/components/servers`) in a chunk of its own, read only when signed in (`party-bars.tsx`, `want-parts.tsx`); a titan.tf page in the window shows the website's bar instead. "Your server is ready" and Join now connect as the Connect buttons do (`src/lib/site-join.ts`). |
| Feed and profiles | titan.tf pages inside the window: the feed and Studio in the sidebar, and profiles, notifications and other site links wherever the launcher opens one. It is the site itself in its own webview (`src-tauri/src/site_view.rs`), signed in with the launcher's session, with no access to the launcher's commands. Windows and macOS; on Linux these pages open in the browser. |
| Account | Optional Sign in with Steam through the website; session stored in the OS keyring (Keychain / Credential Manager / Secret Service; portable mode: a DPAPI-sealed file); balances and unread notifications from `/api/core/me`. |
| Windows notifications | What is new in the bell as a Windows notification with the same icon and text, also while the launcher is minimized or in the tray (#1532, `src-tauri/src/notices/`). Several of one kind make one with a count. A click opens the page inside the launcher. Quiet while TF2 runs (what came meanwhile stays in the bell), nothing old at the start, and reading one anywhere takes it away; so does signing out. Settings → Notifications has the switches of the titan.tf account: on or off, quiet in a game, message text (off) and one per category. Mock: `?mock=signed-in#settings`, with `notices-off`, `notices-blocked` or `notice-clicked`. |
| App | Settings (TF2 path, launch options, concurrency, auto-update content while TF2 is closed, close to tray — off by default on Linux, where many desktops show no tray icon —, Quit), system tray, auto-updater, rotating logs. |

## Development

```sh
bun install                      # from the repo root
cd apps/desktop
bun run dev                      # UI only, in a browser at http://localhost:1420 (mocked backend)
bun run tauri dev                # full app (needs the Rust toolchain + OS deps below)
```

`bun run dev` runs the React UI with an in-memory mock of every Rust command
(`src/lib/mock.ts`, selected when `isTauri()` is false), including simulated
download progress and sign-in, so the UI can be built and screenshotted without
the native shell. Add `?mock=no-tf2,account-offline,servers-error,signed-in,no-auto-update`
(any subset) to the URL for error and edge states. `bun run e2e` (or
`bun run test:e2e:desktop` from the root) runs the Playwright checks on top of
it at the minimum window size (see docs/TESTING.md).

The app talks to `https://titan.tf` by default. For a local backend set
`TITAN_SITE_URL=http://localhost:3001` at build time (empty means unset), or
change the site URL in `settings.json` (`<config dir>/tf.titan.desktop/settings.json`,
key `siteUrl`; only `https`, or `http` on localhost, is accepted). The site URL
can't be changed from the UI / IPC: the session is bound to the origin that
issued it and is never sent anywhere else (sign in again after changing it).

### Rust checks

The toolchain is pinned in `src-tauri/rust-toolchain.toml` (rustup installs it
on first use; CI reads the same file), so a new stable release can't break
`clippy -D warnings` on unrelated PRs. Bump it in its own PR.

```sh
cd apps/desktop/src-tauri
cargo test                       # VDF/ACF parsing, manifest diffing, VPK parsing, downloads (local HTTP server), backups…
cargo clippy --all-targets -- -D warnings
```

### OS prerequisites

- **Linux:** `libwebkit2gtk-4.1-dev build-essential curl wget file libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev libdbus-1-dev` (Secret Service for the keyring needs a running keyring daemon such as GNOME Keyring or KWallet).
- **Windows:** Microsoft C++ Build Tools + WebView2 (bundled bootstrapper installs it).
- **macOS:** Xcode Command Line Tools.

## Building

```sh
cd apps/desktop
bun run tauri build              # release bundles for the current OS
bun run tauri build --debug      # faster debug build
bun run tauri build --no-bundle  # binary only
```

`bun run tauri` is `scripts/tauri.mjs`: for `tauri build` it remaps the
builder's CARGO_HOME, RUSTUP_HOME and repository folder (`--remap-path-prefix`
in CARGO_ENCODED_RUSTFLAGS) so the panic-location paths rustc writes into the
binary carry no home folder or account name. Build releases through it, not
with a bare `cargo build`.

| OS | Output (`src-tauri/target/release/bundle/`) |
| --- | --- |
| Windows | `msi/`, `nsis/` |
| macOS | `macos/Titan Launcher.app`, `dmg/` |
| Linux | `deb/`, `rpm/`, `appimage/` |

CI: `.github/workflows/desktop-check.yml` (called by `suites.yml` on every PR
touching the app) runs clippy and `cargo test` on Linux, Idle mode's tests on
Windows (some of them change TF2's video settings in the registry, so they only
run there) plus the UI e2e;
`.github/workflows/desktop.yml` reruns it and releases (see Releasing below).

### Releasing

Windows (x64: NSIS installer, MSI and the portable zip, see Portable mode) and
macOS (Apple Silicon: DMG and updater tarball) release from this repository on
GitHub-hosted runners, which are free for a public repository.

1. Bump `version` in `src-tauri/tauri.conf.json` (and `Cargo.toml`), write
   `release-notes/<version>.md` (the text of the GitHub release; the run fails
   if it is missing or empty), merge to `main`.
2. When the Desktop jobs of that push's "CI suites" run are green, an admin runs
   `bun scripts/release/tag-launcher.ts` (`--dry` only looks). It tags the newest
   commit of `main` whose launcher was built and tested, and refuses when that
   version has a tag already or has no notes. Never tag by hand: a tag whose
   checks fail is used up (#3076).
   Only admins can create `desktop-v*` tags (tag ruleset), and the `release`
   environment only accepts those tags.
3. `desktop.yml` runs the checks, builds Windows with no secret, puts the build
   over an older launcher (update test), then signs and publishes: the GitHub
   release of the tag, the versioned files under
   `https://downloads.titan.tf/launcher/releases/<version>/` (write-once), and
   last `https://downloads.titan.tf/launcher/latest.json`, which installed
   launchers and https://titan.tf/downloads read. The run checks that the tag is
   the app version, that the commit is on `main`, that the version is newer than
   the one live, and that the live feed and every file it points at answer.
4. The Mac build has its own jobs in the same run (`mac-build`, `mac-update`,
   `mac-sign`, `mac-publish`) with the same steps. Windows never waits for them:
   the Mac files are added to the release once it is out and they are built,
   tested and signed. Until then titan.tf/downloads keeps the last Mac disk
   image with its own version, and installed Macs stay on theirs. Free Mac
   machines are often short: when GitHub has none, the job ends without ever
   starting, and `desktop-mac-later.yml` starts it again 20 minutes after each
   try (after 24 tries every four hours) until it gets one; pushes to main start
   it, because GitHub's timer runs hours late. A Mac build or update test that
   ran and failed leaves the run red and the release without Mac files.
5. A manual run (Actions, Desktop release) builds and tests both platforms and keeps the
   bundles as workflow artifacts for 7 days, without signing or publishing.

Secrets live only in the `release` environment of this repository:
`TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` (the
updater key, used only by the `sign` jobs), `R2_ACCESS_KEY_ID` and
`R2_SECRET_ACCESS_KEY` (a token for the `titan-downloads` bucket only, used
only by the `publish` jobs), and the variable `R2_ACCOUNT_ID`. The `build`
jobs, which run install and build scripts, hold none of them.

### Code signing

- **macOS:** set `APPLE_CERTIFICATE` (base64 .p12), `APPLE_CERTIFICATE_PASSWORD`,
  `APPLE_SIGNING_IDENTITY`, and for notarization `APPLE_ID`, `APPLE_PASSWORD`
  (app-specific), `APPLE_TEAM_ID`. Deep links (`titan-desktop://`) only register
  from a bundled `.app`.
- **Windows:** configure `bundle.windows.certificateThumbprint` / `signCommand`
  (e.g. Azure Trusted Signing) — unsigned installers trigger SmartScreen.
- **Linux:** none required.

### Auto-updates

The updater (tauri-plugin-updater) verifies every update with a minisign key.

1. `bun run tauri signer generate -w ~/.tauri/titan-desktop.key`
2. The public key (contents of the `.pub` file) is `plugins.updater.pubkey`
   in `tauri.conf.json`, the key tauri-cli signs against. The private key and
   its password are the `TAURI_SIGNING_PRIVATE_KEY` and
   `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` secrets of the `release` environment.
3. `desktop.yml` compiles the committed key in as `TITAN_UPDATER_PUBKEY`
   (`option_env!`); a build without it reports "updates are not configured"
   instead of failing. Updates come from the static `latest.json` on the
   downloads origin (`https://downloads.titan.tf/launcher/latest.json`, the
   endpoint in `tauri.conf.json`, written by `scripts/release/desktop-assets.ts`;
   optional `TITAN_UPDATER_ENDPOINT` overrides it, empty = unset). Mac builds
   from 0.2.25 on read `latest-mac.json` beside it: a feed has one version for
   every system, and only a release with a Mac build writes that file. Older
   Macs read `latest.json`; a release without a Mac build keeps the last Mac
   files in it, so they get that version once and are up to date from then on.
4. `tauri.conf.json` turns `bundle.createUpdaterArtifacts` on; the release
   builds turn it off and the `sign` job signs the finished installers with the
   pinned signer in `scripts/release/signer` (own lockfile), then checks each
   signature against the committed public key. A local `tauri build` without
   `TAURI_SIGNING_PRIVATE_KEY` needs `--no-sign` or
   `--config '{"bundle":{"createUpdaterArtifacts":false}}'`.
5. Minisign covers the artifact, not the `version` in `latest.json`: whoever
   controls the update JSON could offer an *older* signed build as "newer".
   Keep the JSON on the release host (not the web app), and rotate the updater
   key after shipping a security fix so vulnerable builds stop verifying. The
   release run refuses a version that is not newer than the live one.

### Portable mode (Windows)

`titan-launcher-portable-x64.zip` holds `titan-desktop.exe`, an empty file
named `portable` and a `README.txt` for players (`scripts/release/portable-README.txt`).

- **Marker:** a *file* named `portable` next to the exe turns portable mode on
  (a folder of that name does not). Without it the same exe is the installed app.
- **Data folder:** everything goes to `data\` next to the exe: `config`
  (settings.json), `data`, `logs`, `cache` and `webview` (the WebView2 profile). Nothing
  goes to AppData or, but for the two switches below, the registry; there is no
  Start menu entry or uninstaller;
  deleting the folder removes it. TF2 content still goes into TF2's folder.
- **Sign-in:** no `titan-desktop://` link is needed. The browser comes back to
  `http://127.0.0.1:<port>/auth` on a port the launcher opened for that one
  sign-in (RFC 8252 loopback; the server accepts it only with an S256 code
  challenge). The session is `data\data\session.bin`, sealed with DPAPI for the
  Windows user: on another PC or account it asks to sign in again.
- **Link toggle:** `titan-desktop://` links from the website work only after
  Settings turns them on, which registers `HKCU\Software\Classes\titan-desktop`
  for this exe; turning it off removes that key again, only while it still points
  at this exe. Off by default.
- **Windows notifications:** off until Settings turns them on, since Windows
  shows them only for an app with a key in the registry:
  `HKCU\Software\Classes\AppUserModelId\tf.titan.desktop.portable` (name and
  icon). Turning them off removes the key again.
- **Updates in place:** the launcher reads
  `https://downloads.titan.tf/launcher/latest-portable.json`
  (`{version, notes, pub_date, url, signature}`, written by
  `scripts/release/portable-feed.ts`), checks the zip's minisign signature with
  the updater key, and puts the new exe in place of its own (the running one
  becomes `titan-desktop.exe.old`, removed at the next start). `data\` is not
  touched.

The release fails unless the zip writes only into its own folder:
`scripts/release/portable-test.ps1` (update job of `desktop.yml`) unzips it on
a clean runner, runs it, and fails on `%APPDATA%\tf.titan.desktop`,
`%LOCALAPPDATA%\tf.titan.desktop` or `HKCU:\Software\Classes\titan-desktop`, or
when `data\` is missing.

## Architecture

```
src-tauri/src/
  lib.rs        plugin wiring, setup (state, tray, deep links), command registry
  error.rs      AppError (thiserror) → { code, message } for the UI
  settings.rs   settings.json (atomic writes), validation
  account_settings.rs  theme, auto-update and launch options on the titan.tf account
  state.rs      AppState: settings, HTTP client, session, cancellable jobs
  api.rs        backend client (session cookie added in Rust, never exposed to JS)
  auth.rs       Steam sign-in via browser + titan-desktop://auth deep link, OS keyring
  steam/        Steam root + library discovery, KeyValues (VDF/ACF) parser
  tf2.rs        install validation, tf/custom paths
  content/      manifest types + delta plan, resumable verified downloads, install pipeline
  content/mods/ the HUDs and mods: catalog, archive checks and unpacking, player edits
  custom/       Installations: tf/custom listing, file lists and conflicts, VPK reader, zip backup/restore
  launcher.rs   servers, steam:// connect + launch
  game_settings/ TF2's settings in the launcher's own config
  favorites.rs  saved favourite servers, repaired from the server list
  live.rs       live stream (GET /api/live, with the session cookie) passed to the UI over a channel
  notices/      Windows notifications: own live stream, what to show, toasts, switches
  tray.rs       tray menu (open, quick connect, launch, quit)
  updater.rs    update check/install
src/
  lib/tauri.ts  typed invoke/listen with isTauri() guard → lib/mock.ts in browsers
  lib/types.ts  command + event contracts
  lib/live.ts   live stream client (shared @hype/contracts/live-connection), hint table in lib/live-topics.ts
  pages/        content, custom, account, settings
```

Security notes:

- Capabilities (`src-tauri/capabilities/main.json`) grant only the app's own
  commands (generated `allow-*` permissions from `build.rs`), event
  listen/unlisten and the open/save file dialogs. No shell, fs or http plugin is
  exposed to the webview.
- CSP: `default-src 'self'`, scripts from the bundle only, `connect-src` limited to IPC;
  all network traffic happens in Rust. The live stream too: `live_stream` opens
  `GET /api/live` in Rust and hands the webview only the event text (hints such
  as "servers changed", never data or the cookie); the UI refetches through the
  normal commands. It runs while the window is shown, pauses while it is hidden
  in the tray, and reconnects on sign-in and sign-out. On Windows `notices/`
  keeps a second one (`?launcher=1`) while somebody is signed in and
  notifications are allowed.
- A Windows notification's link holds only a random key
  (`titan-desktop://notice/<key>`) that works once. The page it opens comes
  from the server's answer and must be a path of titan.tf.
- Manifests are re-validated client-side: paths (no `..`, absolute paths, drive
  letters, hidden files, Windows device names, `.part`/`.tmp`, file/folder
  clashes, odd characters), https CDN URLs (no IP literals, ports or
  credentials), per-file / per-pack size and file-count caps, response size.
  Every write goes through `join_safe`; downloads never follow https → http
  redirects.
- The Installations commands accept only names listed in the folder (no names
  Windows would normalise, like `...`).
- The session cookie lives in the OS keyring, bound to the origin that issued
  it; it never reaches the webview or the deep link (see below).

## Sign in with Steam

PKCE code exchange (RFC 7636 / RFC 8252), so the session never travels in a URL:

1. `start_sign_in` creates a random `state` and a PKCE verifier (memory only)
   and opens `${SITE}/api/auth/steam/sign-in?callbackURL=titan-desktop://auth?state=<state>&codeChallenge=<S256(verifier)>&codeChallengeMethod=S256`
   in the system browser.
2. After Steam OpenID the server redirects to
   `titan-desktop://auth?state=<state>&code=<one-time code>` (60 s, single use).
   `packages/auth` trusts only `titan-desktop://auth`, refuses `titan-desktop:`
   callbacks without a code challenge and never appends the cookie for them.
3. Single-instance forwards the URL to the running app, which ignores links
   whose `state` doesn't match the sign-in it started, and says so for one that
   comes too late (10 min after the browser was last opened), then POSTs
   `{code, codeVerifier}` to `/api/auth/steam/desktop/exchange`. Only the
   `*.session_token` / `*.session_data` pairs of the response are kept, in the
   keyring, with the site origin. Any previous session is revoked first.

Another app that claims the `titan-desktop:` scheme, a process list or browser
history only ever sees a code that is useless without the verifier.

## Content packs (backend)

Packs are served by `apps/server` at `/api/content` and generated with:

```sh
CONTENT_CDN_URL=https://fastdl.example/tf bun apps/server/scripts/build-content-manifest.ts \
  [--root game/tf] [--pack core:Titan Core=materials,models,sound] [--pack maps:Titan Maps=maps] \
  --stock <server>/tf --stock <server>/hl2 \
  [--dry-run] [--out manifests.json] [--concurrency 1-32] [--allow-empty]
```

`--stock` names the folders with TF2's own `*_dir.vpk` files. A pack in
`tf/custom` wins over the game on every server, so a build stops when a file has
the path of one of TF2's own, apart from the few in `MEANT_REPLACEMENTS`
(`src/services/content/stock-files.ts`). The workflow `launcher-packs.yml` checks
the live packs every day.

File URLs are `${CONTENT_CDN_URL}/<path relative to tf/>?v=<sha256 prefix>`, the
FastDL layout plus a per-version query so caches can't serve stale bytes. They
must be https on a DNS host (no IP, port or credentials); set
`CONTENT_CDN_HOSTS=fastdl.example,…` on the server to allow only those hosts.
A pack whose folders are empty fails the run (`--allow-empty` unpublishes it
instead); symlinks are reported, not followed.

A pack can also be built from what a game server loads instead of from folders:
`mode-ff2=ff2:<server>/tf/addons/sourcemod` is the Freak Fortress pack, and
`<key>=mode:<server>/tf/addons/sourcemod` a game-mode pack (`mode-mvm`,
`mode-vsh`, `mode-szf`, …, or `all`) from `src/services/content/mode-packs.ts`.
A game-mode pack holds the mode's maps plus the models, materials, sounds and
particles its plugins, configs, plugin sources and file lists in this repo
name, with each model's companion files and textures:

```sh
bun apps/server/scripts/build-content-manifest.ts \
  --pack all=mode:<server>/tf/addons/sourcemod --root <content>/tf \
  --stock <server>/tf --stock <server>/hl2 \
  --base-url 'https://downloads.example/content/{pack}' --dry-run --out modes.json
```

Stock TF2 files and files of `core`, `mode-mvm` and (for `mode-vsh`) `mode-ff2`
are left out (`mode-mvm` itself leaves out only `core`); with `--dry-run`, pass those packs' live manifests and the pack's
own with `--published <file>`. The run lists the files that are named but not
under the root. `modes.json` lists what to upload for each pack. Maps that the
root lacks stay as published. `maps-mvm` holds the maps of the servers' rotation
(`game/server/rotations/mvm.txt`) and no other: build and publish it again when
that list changes. `mode-mvm` has no maps (they are `maps-mvm` and `maps-ma`), and keeps every published file the root lacks, unless `core` has the
same file. Its file lists are in `game/custom/mvm/`; an MvM server's `tf` folder
has their files in `custom/`, where the build looks too.

Every pack has a `target`: `tf` (default, `tf/custom/titan-<key>/`) or
`pictures` (the player's Pictures folder, never TF2). `GET /api/content/packs`
lists only `tf` packs unless asked with `?targets=tf,pictures`, so launchers
that predate targets never install a `pictures` pack into TF2. The We Are
Titan pack (`weare-titan`, every visible picture of the /weare wall) follows the
wall by itself: the `weare-pack` job publishes it again once a day and when
staff take a picture off. Build the first one, or one the job held back because
many pictures were gone at once, from the gallery database with:

```sh
bun apps/server/scripts/build-weare-pack.ts [--dry-run] [--out pack.json] \
  [--limit n] [--concurrency 1-32] [--cache file] [--allow-missing]
```

The same answer has `collections`: which packs belong to one game mode
(`src/services/content/collections.ts`). A pack that is not published is left
out, so a collection can be listed before its packs are. A new collection needs
no launcher release, and launchers that predate them show the plain list.

The manifest endpoint answers `If-None-Match` from a small projection (the
ETag is the hash of the exact JSON body), caches serialized manifests in
memory, sends `Cache-Control: no-cache` and is rate limited per IP.
