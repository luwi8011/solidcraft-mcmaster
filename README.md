# McMaster for SolidCraft

Click **McMaster-Carr** on SolidCraft's Insert tab, pick a part on mcmaster.com, click Save on its 3D STEP, and the
part is inserted into the open [SolidCraft](https://solidcraft.io) design with its part number and description filled
in. Every saved part is also kept in a folder, so you can insert it again later. Windows, macOS (Apple silicon and Intel)
and Linux.

It has two pieces: an app (a browser window for mcmaster.com that waits in the tray, or the menu bar on a Mac) and a small SolidCraft plugin
(the button). SolidCraft plugins can't start programs, so the button asks the running app to show its window.

> **The plugin alone does nothing: it also needs the free McMaster for SolidCraft app.** If you found this on the
> SolidCraft Workshop, install the app first (see [Download](#download) below: Windows installer, macOS disk image, Linux
> AppImage or .deb), start it once, then add the button.

![The app: a toolbar above mcmaster.com, after inserting a screw](docs/screenshots/app-window.png)

1. The **McMaster-Carr** button on SolidCraft's Insert tab opens the window:

   ![McMaster-Carr on the Insert tab, with its Run dialog](docs/screenshots/insert-button.png)

2. On a part's page, choose **3-D STEP** in the CAD list and click Download:

   ![McMaster's CAD file type list](docs/screenshots/choose-step.png)

3. The part appears in the open design, named with its part number and description:

   ![The screw in the SolidCraft browser, next to a bracket](docs/screenshots/part-inserted.png)

*The toolbar after saving a part, with the Recent parts list and the saved status:*

![Toolbar after a STEP save](docs/screenshots/toolbar-after-save.png)

> **Early version (0.x).** It is covered by automated tests but has not yet been tried on many machines. Expect rough edges,
> and please [open an issue](https://github.com/luwi8011/solidcraft-mcmaster/issues) if something breaks.

## Download

| System | File | Updates itself |
|---|---|---|
| Windows installer (recommended) | [McMaster-for-SolidCraft-Setup.exe](https://github.com/luwi8011/solidcraft-mcmaster/releases/latest/download/McMaster-for-SolidCraft-Setup.exe) | yes |
| Windows, no install | [McMaster-for-SolidCraft-Portable.exe](https://github.com/luwi8011/solidcraft-mcmaster/releases/latest/download/McMaster-for-SolidCraft-Portable.exe) | no |
| macOS, Apple silicon and Intel (one universal app) | [McMaster-for-SolidCraft-macOS.dmg](https://github.com/luwi8011/solidcraft-mcmaster/releases/latest/download/McMaster-for-SolidCraft-macOS.dmg) | no |
| Linux AppImage (recommended) | [McMaster-for-SolidCraft.AppImage](https://github.com/luwi8011/solidcraft-mcmaster/releases/latest/download/McMaster-for-SolidCraft.AppImage) | yes |
| Linux .deb (Debian, Ubuntu) | [McMaster-for-SolidCraft.deb](https://github.com/luwi8011/solidcraft-mcmaster/releases/latest/download/McMaster-for-SolidCraft.deb) | no |
| SolidCraft plugin (the button) | [mcmaster.zip](https://github.com/luwi8011/solidcraft-mcmaster/releases/latest/download/mcmaster.zip) | through SolidCraft |

All versions are on the [releases page](https://github.com/luwi8011/solidcraft-mcmaster/releases).

The plugin (the button) is also on the [SolidCraft Workshop](https://workshop.solidcraft.io/plugin/luwi8011/mcmaster); the app is not, so download it above.

### Install

- **Windows:** run `McMaster-for-SolidCraft-Setup.exe` (or just double-click the portable .exe). The app is **not code
  signed**, so Windows SmartScreen shows "Windows protected your PC". Click **More info → Run anyway**.
- **macOS (13 Ventura or later):** open `McMaster-for-SolidCraft-macOS.dmg` and drag **McMaster for SolidCraft** into
  **Applications**. The same app runs natively on Apple silicon and Intel Macs. Unless the release was built with a
  Developer ID certificate it is **not notarized**, so the first start is refused ("Apple could not verify…"): open
  **System Settings → Privacy & Security**, click **Open Anyway** next to the app, then confirm. If macOS instead says
  the app "is damaged", run `xattr -dr com.apple.quarantine "/Applications/McMaster for SolidCraft.app"` once. When asked,
  allow it to use the **Documents** folder (the parts folder is there). It waits in the menu bar, not the Dock.
- **Linux AppImage:** make it executable (`chmod +x McMaster-for-SolidCraft.AppImage`) and run it.
- **Linux .deb:** `sudo apt install ./McMaster-for-SolidCraft.deb`.
- **The button:** start the app once (it makes its parts folder), then in SolidCraft open **Preferences › Plugins**,
  choose **Install from GitHub** and enter `luwi8011/solidcraft-mcmaster` (or **Install plugin…** and pick
  `mcmaster.zip`). When it asks for the **mcmaster** folder, choose the app's parts folder,
  `Documents/SolidCraft/McMaster`, with read and write. The **Insert** tab then has a **McMaster-Carr** button.

The Windows installer and AppImage check GitHub for a newer version when they start, download it in the background, and
the toolbar then shows "Update x.y.z ready, restart to install". It is also installed when you quit. On macOS, download
the new .dmg and replace the app (a self-updating Mac build would need a second `.zip` in every release, and SolidCraft's
Install from GitHub needs `mcmaster.zip` to be the release's only `.zip`).

## Using it

- Click **McMaster-Carr** on the Insert tab, then **Run** in the small window it opens. The McMaster window comes to
  the front. The app has to be running: it starts with the computer and waits in the tray (on macOS: the menu bar, with a nut
  icon; menu: **Open McMaster-Carr**, **Start with Windows** / **Start at login**, **Quit**). On macOS, start at login is
  a LaunchAgent, `~/Library/LaunchAgents/com.wilsonfabrication.solidcraft-mcmaster.plist`, which macOS lists under
  **System Settings → General → Login Items**. Closing its window only hides it. If the
  app isn't running, the button says so in SolidCraft instead.
- Inserting needs SolidCraft's **Preferences → Assistant → Agents through MCP → Let AI agents connect** on.
  The toolbar dot turns green when it is.
- Save a STEP (3-D STEP) from any McMaster part. It goes to `Documents/SolidCraft/McMaster/` and, with
  **Insert into design** on, into the open design at the origin, named `<part number> <description>`, with
  part number, description and BOM type "purchased" set.
- Other downloads (PDF, DWG) go to the normal Downloads folder.
- `parts.json` in the parts folder lists every saved part. **Recent parts → Insert again** reuses the saved file.
- SolidCraft closed or switch off: the part is still saved; drag it in from SolidCraft's Parts Library panel
  pointed at the same folder.
- `solidcraft-cli` is found on PATH, in SolidCraft's install folder (on macOS inside `SolidCraft.app`, in
  `/Applications` or `~/Applications`, or `/usr/local/bin` after SolidCraft's Install CLI command in its Help menu), through
  `SOLIDCRAFT_CLI`, or `uvx solidcraft` (also Homebrew's on a Mac); else **Locate CLI…** appears. SolidCraft's control
  folder follows `SOLIDCRAFT_CONTROL_DIR`, and on macOS the Mac App Store build's (sandboxed) folder is used when only it
  is there. Settings live in the app's user-data folder (`settings.json`).

## Development

```sh
npm ci
npm run check            # TypeScript, sources and tests
npm test                 # unit tests (node --test)
npm run test:solidcraft  # against a real headless SolidCraft (uvx solidcraft)
npm run dist             # installers into release/ (build machines do this: .github/workflows/release.yml)
npm run build:plugin     # the SolidCraft plugin: Rust → WebAssembly, plugin check + test cases, dist-plugin/mcmaster.zip
```

The plugin (`plugin/mcmaster-src/`, Rust; `plugin/mcmaster/` holds `plugin.json`, the icon and the test cases) needs
Rust with the `wasm32-unknown-unknown` target and `wasm-tools`. Keep one version everywhere: `package.json`,
`plugin/mcmaster/plugin.json`, `plugin/mcmaster-src/Cargo.toml` and `solidcraft-workshop.json` all say the release's
version, and the tag is `v<version>`. The SolidCraft Workshop lists a release only when its tag matches
`solidcraft-workshop.json` (v0.3.0 was skipped for that). How the button reaches the app: the app keeps `app.json` (a heartbeat every
30 s) in the parts folder and watches it for `open-request.json`, which the plugin writes (`src/signal.ts`). The
plugin refuses with "isn't running" when the heartbeat is older than two minutes. Running it writes no change into
the design: no undo step and no unsaved mark.

Releases: push a `v*` tag; GitHub Actions builds the Windows NSIS installer + portable .exe, the universal macOS
.dmg (on a macOS runner: x86_64 and arm64 merged into one app; signed and notarized when the `MAC_CERTIFICATE_P12_BASE64`,
`MAC_CERTIFICATE_PASSWORD`, `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD` and `APPLE_TEAM_ID` secrets are set, else signed
ad hoc), the Linux AppImage + .deb and the plugin, and attaches them to a GitHub release together with `latest.yml`, `latest-linux.yml`
and the `.blockmap` files the in-app updater reads. File names are fixed (no version number) so the
`releases/latest/download/` links above keep working, and `mcmaster.zip` is the release's only `.zip`, which
SolidCraft's Install from GitHub needs.

No display? `electron-headless` (a workspace wrapper) runs the app with Ozone's headless backend for smoke tests, and
the screenshots in `docs/screenshots/` were captured that way with `webContents.capturePage()` on the real windows.

Layout: `src/main.ts` (window, tray, downloads, toolbar actions), `src/partinfo.ts` (part number and description),
`src/update.ts` (self-update), `src/library.ts` (folder + `parts.json`), `src/signal.ts` (the button's requests),
`src/mcp.ts` (MCP client), `src/solidcraft.ts` (finding the app and CLI, inserting), `src/toolbar/` +
`static/toolbar.html` (toolbar).

## License and credits

[MIT](LICENSE), Copyright (c) 2026 Lucas Wilson.

This project is independent. It is not affiliated with or endorsed by McMaster-Carr Supply Company or by Tangency Labs
(the makers of SolidCraft). McMaster-Carr and SolidCraft are trademarks of their owners. The app only shows
mcmaster.com in a browser window; it does not scrape the site or use any McMaster API.
