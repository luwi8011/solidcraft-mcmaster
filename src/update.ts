// Self-update from GitHub Releases (electron-updater). Only the NSIS installer and the AppImage can replace
// themselves; the portable .exe, the .deb, the macOS .dmg and dev runs never check. (macOS updates would need a
// Squirrel.Mac .zip in each release, and SolidCraft's Install from GitHub needs mcmaster.zip to be the only .zip.)

import electronUpdater from 'electron-updater';

export type UpdateKind = 'nsis' | 'appimage';

/** Which self-updating package is running, or null when this build can't update itself. */
export function updateKind(platform: NodeJS.Platform, env: NodeJS.ProcessEnv, packaged: boolean): UpdateKind | null {
  if (!packaged) return null;
  if (platform === 'win32') return env.PORTABLE_EXECUTABLE_FILE ? null : 'nsis';
  if (platform === 'linux') return env.APPIMAGE ? 'appimage' : null;
  return null;
}

/** Checks once, downloads in the background and calls `ready` with the version when it can be installed. */
export function startUpdates(ready: (version: string) => void, failed: (message: string) => void): void {
  const { autoUpdater } = electronUpdater;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('update-downloaded', (info) => ready(info.version));
  autoUpdater.on('error', (e) => failed(e.message));
  void autoUpdater.checkForUpdates().catch((e: unknown) => failed((e as Error).message));
}

/** Quits, installs the downloaded update and starts the new version. */
export function installUpdate(): void {
  electronUpdater.autoUpdater.quitAndInstall();
}
