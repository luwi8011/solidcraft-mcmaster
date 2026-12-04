# macOS port (Apple silicon + Intel)

Branch `macos-universal` on top of luwi8011/solidcraft-mcmaster `fa8cd2c` (MIT, Lucas Wilson).

## What kept it off macOS
The SolidCraft plugin itself (`plugin/`, Rust → WebAssembly component) is platform independent: SolidCraft runs
the same `mcmaster.wasm` on every OS. Only the companion Electron app was Windows/Linux-only:
- `package.json` had no `mac` electron-builder target, and CI had no macOS runner, so no Mac app was ever built.
- `findCli` only knew Windows and Linux install folders; on a Mac `solidcraft-cli` lives in
  `SolidCraft.app/Contents/MacOS/`, and apps started from Finder/at login get launchd's short PATH (no Homebrew).
- Start at login used `setLoginItemSettings({args: ['--hidden']})`; `args` is ignored on macOS, so the window would pop
  up at every login.
- Tray icon was a colour PNG (macOS menu bar wants a template image); no Dock/activate handling; the window could stay
  behind SolidCraft when the button asked for it.
- Texts ("start it from the Start menu … with Windows") in the plugin and the Workshop summary.

## Changes
- `package.json`: `build.mac` → one universal `.dmg` (`McMaster-for-SolidCraft-macOS.dmg`), hardened runtime,
  `build/entitlements.mac.plist`, Documents/Downloads usage strings; app version 0.3.0.
- `.github/workflows/release.yml`: `macos-latest` in the matrix; universal build; Developer ID signing + notarization
  when secrets exist, else ad-hoc signing; checks `lipo -archs` has x86_64 and arm64 and `codesign --verify`.
- `src/solidcraft.ts`: macOS CLI locations; `SOLIDCRAFT_CONTROL_DIR`; Mac App Store (sandboxed) control folder fallback.
- `src/main.ts`, `src/signal.ts`: LaunchAgent for start at login (hidden), menu-bar template icon
  (`static/trayTemplate*.png`), Dock icon only while the window is shown, `activate` reopens the window,
  `app.focus({steal: true})` to come in front of SolidCraft.
- `src/update.ts`: macOS doesn't self-update (Squirrel.Mac needs a `.zip` per release, which would break SolidCraft's
  "exactly one plugin .zip" rule for Install from GitHub).
- Plugin 0.2.1: platform-neutral "isn't running" text; Workshop summary lists macOS.
- Tests for all of the above; README.

## Verified on Linux (this box)
- `npm run check`, `npm test` (31/31), `cargo test` (plugin), `node scripts/build-plugin.mjs`
  (SolidCraft 0.54.1 `plugin check`: no problems; 3/3 plugin test cases pass) → `dist-plugin/mcmaster.zip`.
- electron-builder packs the macOS app for x64 and arm64 separately on Linux (Mach-O x86_64 / arm64, Info.plist,
  identical `app.asar`, no native modules); the universal merge (`@electron/universal`) only runs on macOS.
- Workflow YAML validated (action-validator). Linux app smoke run (headless) starts and runs.

## Still needs a Mac
- The universal merge, `.dmg`, signing and notarization (the workflow does this on `macos-latest`).
- Real testing on an Intel and an Apple silicon Mac: menu bar icon, LaunchAgent at login, button → window in front,
  STEP insert into SolidCraft through `solidcraft-cli mcp --connect`, Documents permission prompt.
