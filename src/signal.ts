// How the McMaster-Carr button inside SolidCraft reaches this app. A SolidCraft plugin can't start a
// program, but it may read and write files in a folder granted at install: the parts folder. The app
// keeps `app.json` there with a heartbeat while it runs, and the plugin writes `open-request.json`,
// which the app watches. The names must match plugin/mcmaster-src/src/lib.rs.

import { readFileSync, rmSync, watch } from 'node:fs';
import { mkdir, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export const APP_FILE = 'app.json';
export const REQUEST_FILE = 'open-request.json';
export const HEARTBEAT_EVERY_MS = 30_000;

export async function writeHeartbeat(folder: string, pid: number, version: string, now = Date.now()): Promise<void> {
  await mkdir(folder, { recursive: true });
  const path = join(folder, APP_FILE);
  await writeFile(`${path}.tmp`, `${JSON.stringify({ pid, version, heartbeat: Math.floor(now / 1000) })}\n`);
  await rename(`${path}.tmp`, path);
}

/** Removes `app.json` when it is this process's, so a second copy that took over keeps its own. Synchronous: it runs as the app quits. */
export function removeHeartbeat(folder: string, pid: number): void {
  const path = join(folder, APP_FILE);
  try {
    const written: unknown = JSON.parse(readFileSync(path, 'utf8'));
    if (written && typeof written === 'object' && 'pid' in written && written.pid === pid) rmSync(path);
  } catch {
    // gone already, or not ours to read
  }
}

/**
 * Calls `onRequest` when the plugin writes `open-request.json`. SolidCraft writes a temporary sibling and
 * renames it, so one click can raise several events: they are folded into one call.
 */
export function watchRequests(folder: string, onRequest: () => void, settleMs = 150): () => void {
  let timer: NodeJS.Timeout | undefined;
  const watcher = watch(folder, (_event, name) => {
    if (name?.toString() !== REQUEST_FILE) return;
    clearTimeout(timer);
    timer = setTimeout(onRequest, settleMs);
  });
  return () => {
    clearTimeout(timer);
    watcher.close();
  };
}

const quote = (arg: string) => `"${arg.replace(/(["`$\\])/g, '\\$1')}"`;

/** A freedesktop autostart entry that starts the app in the tray (Linux; Windows uses login items, macOS a LaunchAgent). */
export function autostartEntry(exec: string, name: string): string {
  return ['[Desktop Entry]', 'Type=Application', `Name=${name}`, `Exec=${quote(exec)} --hidden`, 'X-GNOME-Autostart-enabled=true', ''].join('\n');
}

const xml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * A per-user LaunchAgent (~/Library/LaunchAgents/<label>.plist) that starts the app at login, hidden in the menu bar
 * (macOS). Electron's login items can't pass `--hidden` on macOS, and since macOS 13 the app can't tell it was
 * opened at login, so a plain login item would pop the window up at every login.
 */
export function launchAgentPlist(exec: string, label: string): string {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0">',
    '<dict>',
    '  <key>Label</key>',
    `  <string>${xml(label)}</string>`,
    '  <key>ProgramArguments</key>',
    '  <array>',
    `    <string>${xml(exec)}</string>`,
    '    <string>--hidden</string>',
    '  </array>',
    '  <key>RunAtLoad</key>',
    '  <true/>',
    '  <key>LimitLoadToSessionType</key>',
    '  <string>Aqua</string>',
    '  <key>ProcessType</key>',
    '  <string>Interactive</string>',
    '</dict>',
    '</plist>',
    '',
  ].join('\n');
}
