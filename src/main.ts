// McMaster for SolidCraft: mcmaster.com in its own window with a thin toolbar. Every STEP saved from the site
// goes into the library folder and, with the switch on, into the design open in SolidCraft. Closing the window
// leaves the app in the tray, where the McMaster-Carr button inside SolidCraft finds it (src/signal.ts).

import { app, BaseWindow, clipboard, dialog, ipcMain, Menu, nativeImage, session, shell, Tray, WebContentsView, type DownloadItem, type WebContents } from 'electron';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { basename, dirname, join } from 'node:path';
import { defaultLibraryFolder, Library, safeFileName, uniquePath, type PartRecord } from './library.ts';
import { chromeUserAgent, componentName, isMcMasterUrl, isStepFile, resolvePartInfo } from './partinfo.ts';
import { loadSettings, saveSettings, type Settings } from './settings.ts';
import { APP_FILE, autostartEntry, HEARTBEAT_EVERY_MS, launchAgentPlist, removeHeartbeat, watchRequests, writeHeartbeat } from './signal.ts';
import { ACTIONS, type Action, type MessageKind, type ToolbarState } from './shared.ts';
import { CliMissing, controlDir, findCli, NotRunning, SolidCraftLink } from './solidcraft.ts';
import { installUpdate, startUpdates, updateKind } from './update.ts';

const APP_NAME = 'McMaster for SolidCraft';
/** The macOS LaunchAgent's label and file name; the same as the app id. */
const LAUNCH_AGENT = 'com.wilsonfabrication.solidcraft-mcmaster';
const MAC = process.platform === 'darwin';
const HOME_URL = 'https://www.mcmaster.com/';
const PARTITION = 'persist:mcmaster';
const TOOLBAR_HEIGHT = 40;
const RECENT = 15;
const STATUS_EVERY_MS = 4000;
const NOT_RUNNING_HINT = 'Open SolidCraft and turn on Preferences → Assistant → Agents through MCP → Let AI agents connect.';

if (!app.requestSingleInstanceLock()) app.quit();
app.userAgentFallback = chromeUserAgent(app.userAgentFallback);

const settingsFile = join(app.getPath('userData'), 'settings.json');
let settings: Settings;
let library: Library;
let link: SolidCraftLink;
let win: BaseWindow;
let toolbar: WebContentsView;
let site: WebContentsView;
let state: ToolbarState;
let tray: Tray;
/** Set once the app is really quitting; until then, closing the window only hides it. */
let quitting = false;
/** mcmaster.com loads when the window is first shown, so a start in the tray costs little. */
let siteLoaded = false;
let stopWatching = (): void => undefined;

function folder(): string {
  return settings.libraryFolder ?? defaultLibraryFolder(app.getPath('documents'));
}

function cli() {
  return findCli(settings.cliPath, process.platform, process.env, os.homedir());
}

function push(): void {
  const h = site.webContents.navigationHistory;
  state = { ...state, canGoBack: h.canGoBack(), canGoForward: h.canGoForward() };
  if (!toolbar.webContents.isDestroyed()) toolbar.webContents.send('state', state);
}

function say(text: string, kind: MessageKind): void {
  state.message = { text, kind };
  push();
}

async function refreshRecent(): Promise<void> {
  try {
    state.recent = (await library.recent(RECENT)).map((p) => ({ file: p.file, label: componentName(p, p.file) }));
  } catch (e) {
    say(`parts.json: ${(e as Error).message}`, 'error');
  }
}

async function refreshStatus(): Promise<void> {
  const { running, port } = await link.status();
  const found = cli();
  const next = { running, port, cli: found ? [found.command, ...found.args].join(' ') : null };
  if (JSON.stringify(next) !== JSON.stringify(state.solidcraft)) {
    state.solidcraft = next;
    push();
  }
}

async function insert(record: PartRecord): Promise<void> {
  const label = componentName(record, record.file);
  say(`Inserting ${label}…`, 'busy');
  try {
    const done = await link.insert(library.pathOf(record.file), folder(), {
      name: label,
      partNumber: record.partNumber,
      description: record.description,
    });
    const notes = [done.warning];
    if (done.occurrence !== undefined) {
      await link.startMove(done.occurrence).catch((e: unknown) => notes.push(`Move/Copy didn't open: ${(e as Error).message}`));
    }
    const note = notes.filter(Boolean).join('; ');
    say(note ? `Inserted ${done.componentName}; ${note}` : `Inserted ${done.componentName}`, note ? 'warn' : 'ok');
    // As Fusion's McMaster dialog does: the part is in, so back to SolidCraft, where Move/Copy waits on it.
    hideWindow();
  } catch (e) {
    if (e instanceof NotRunning) say(`Saved ${record.file} to the folder; SolidCraft isn't connected. ${NOT_RUNNING_HINT}`, 'warn');
    else if (e instanceof CliMissing) say(`Saved ${record.file} to the folder; solidcraft-cli not found (Locate CLI…).`, 'warn');
    else say(`Saved ${record.file}; insert failed: ${(e as Error).message}`, 'error');
  }
  void refreshStatus();
}

async function stepSaved(file: string, pageUrl: string | null, pageTitle: string | null, downloadUrl: string): Promise<void> {
  const info = resolvePartInfo({ fileName: file, urls: [pageUrl, downloadUrl], pageTitle });
  const record: PartRecord = { file, ...info, sourceUrl: pageUrl, savedAt: new Date().toISOString() };
  try {
    await library.record(record);
  } catch (e) {
    say(`Saved ${file}, but parts.json could not be written: ${(e as Error).message}`, 'error');
  }
  await refreshRecent();
  if (settings.autoInsert) await insert(record);
  else say(`Saved ${componentName(record, file)} to the folder`, 'ok');
}

function onDownload(item: DownloadItem, from: WebContents | undefined): void {
  const name = safeFileName(item.getFilename());
  const pageUrl = from && !from.isDestroyed() ? from.getURL() : null;
  const pageTitle = from && !from.isDestroyed() ? from.getTitle() : null;
  const step = isStepFile(name);
  let target: string;
  if (step) {
    // Same name, same part: a new download replaces the cached file.
    mkdirSync(folder(), { recursive: true });
    target = join(folder(), name);
  } else {
    target = uniquePath(app.getPath('downloads'), name);
  }
  item.setSavePath(target);
  say(`Downloading ${name}…`, 'busy');
  item.once('done', (_e, result) => {
    if (result !== 'completed') say(`Download ${result}: ${name}`, result === 'cancelled' ? 'info' : 'error');
    else if (step) void stepSaved(name, pageUrl, pageTitle, item.getURL());
    else say(`Saved ${basename(target)} to Downloads`, 'ok');
  });
}

/** Keeps every McMaster view on mcmaster.com; other links open in the system browser. */
function guard(contents: WebContents): void {
  contents.on('will-navigate', (e, url) => {
    if (isMcMasterUrl(url)) return;
    e.preventDefault();
    if (/^https?:/i.test(url)) void shell.openExternal(url);
  });
  contents.setWindowOpenHandler(({ url }) => {
    if (isMcMasterUrl(url) || url === 'about:blank' || url === '') {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          autoHideMenuBar: true,
          webPreferences: { partition: PARTITION, contextIsolation: true, sandbox: true, nodeIntegration: false },
        },
      };
    }
    if (/^https?:/i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  contents.on('context-menu', (_e, p) => {
    Menu.buildFromTemplate([
      { role: 'copy', enabled: p.editFlags.canCopy },
      { role: 'paste', enabled: p.editFlags.canPaste },
      { role: 'selectAll' },
      ...(p.linkURL ? [{ type: 'separator' as const }, { label: 'Copy Link', click: () => clipboard.writeText(p.linkURL) }] : []),
    ]).popup();
  });
}

function layout(): void {
  const { width, height } = win.getContentBounds();
  toolbar.setBounds({ x: 0, y: 0, width, height: TOOLBAR_HEIGHT });
  site.setBounds({ x: 0, y: TOOLBAR_HEIGHT, width, height: Math.max(0, height - TOOLBAR_HEIGHT) });
}

/** Shows the window in front of SolidCraft. */
function showWindow(): void {
  if (!siteLoaded) {
    siteLoaded = true;
    void site.webContents.loadURL(HOME_URL);
  }
  if (win.isMinimized()) win.restore();
  if (MAC) {
    // A menu-bar app has no Dock icon while hidden; with the window up it gets one, and Cmd-Tab finds it.
    void app.dock?.show();
    // macOS keeps a background app behind the active one unless it asks to take focus.
    app.focus({ steal: true });
  }
  win.show();
  // Windows lets a background app take the foreground only now and then; topmost for a moment puts it in front anyway.
  win.setAlwaysOnTop(true);
  win.focus();
  win.setAlwaysOnTop(false);
}

/** Hides the window; the app keeps waiting in the tray (the menu bar on macOS, without a Dock icon). */
function hideWindow(): void {
  win.hide();
  if (MAC) app.dock?.hide();
}

function beat(): void {
  writeHeartbeat(folder(), process.pid, app.getVersion()).catch((e: unknown) => say(`Could not write ${APP_FILE}: ${(e as Error).message}`, 'error'));
}

/** The heartbeat and the watch for the button's requests live in the parts folder, which the plugin is granted. */
function listen(): void {
  stopWatching();
  mkdirSync(folder(), { recursive: true });
  stopWatching = watchRequests(folder(), showWindow);
  beat();
}

function applyStartAtLogin(): void {
  if (!app.isPackaged) return; // a development run must not register itself
  if (process.platform === 'linux') {
    const file = join(app.getPath('appData'), 'autostart', 'solidcraft-mcmaster.desktop');
    if (!settings.startAtLogin) return rmSync(file, { force: true });
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, autostartEntry(process.env.APPIMAGE ?? process.execPath, APP_NAME));
  } else if (MAC) {
    // Rewritten on every start, so it follows the app when it is moved (e.g. out of Downloads into Applications).
    const file = join(os.homedir(), 'Library', 'LaunchAgents', `${LAUNCH_AGENT}.plist`);
    if (!settings.startAtLogin) return rmSync(file, { force: true });
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, launchAgentPlist(process.execPath, LAUNCH_AGENT));
  } else {
    // Named, or the Run entry is "electron.app.Electron" (Electron's default app id).
    app.setLoginItemSettings({ openAtLogin: settings.startAtLogin, args: ['--hidden'], name: APP_NAME });
  }
}

function makeTray(): void {
  // macOS menu bar: a black-and-clear "Template" image, which macOS tints for light and dark menu bars.
  const icon = nativeImage.createFromPath(join(app.getAppPath(), 'static', MAC ? 'trayTemplate.png' : 'tray.png'));
  tray = new Tray(icon);
  tray.setToolTip(APP_NAME);
  tray.on('click', showWindow);
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Open McMaster-Carr', click: showWindow },
      {
        label: process.platform === 'win32' ? 'Start with Windows' : 'Start at login',
        type: 'checkbox',
        checked: settings.startAtLogin,
        click: (item) => {
          settings.startAtLogin = item.checked;
          applyStartAtLogin();
          saveSettings(settingsFile, settings).catch((e: unknown) => say((e as Error).message, 'error'));
        },
      },
      { type: 'separator' },
      { label: 'Quit', click: () => app.quit() },
    ]),
  );
}

async function act(action: Action, arg: unknown): Promise<void> {
  const nav = site.webContents.navigationHistory;
  switch (action) {
    case 'back':
      if (nav.canGoBack()) nav.goBack();
      return;
    case 'forward':
      if (nav.canGoForward()) nav.goForward();
      return;
    case 'home':
      void site.webContents.loadURL(HOME_URL);
      return;
    case 'reload':
      site.webContents.reload();
      return;
    case 'set-auto-insert':
      settings.autoInsert = arg === true;
      state.autoInsert = settings.autoInsert;
      await saveSettings(settingsFile, settings);
      push();
      return;
    case 'open-folder': {
      mkdirSync(folder(), { recursive: true });
      const error = await shell.openPath(folder());
      if (error) say(error, 'error');
      return;
    }
    case 'change-folder': {
      const picked = await dialog.showOpenDialog(win, { title: 'McMaster parts folder', defaultPath: folder(), properties: ['openDirectory', 'createDirectory'] });
      const chosen = picked.filePaths[0];
      if (picked.canceled || !chosen) return;
      const old = folder();
      settings.libraryFolder = chosen;
      await saveSettings(settingsFile, settings);
      library = new Library(chosen);
      state.folder = chosen;
      removeHeartbeat(old, process.pid);
      listen();
      await refreshRecent();
      say(`Parts folder: ${chosen}. Give the McMaster-Carr plugin this folder too (SolidCraft: Preferences › Plugins).`, 'info');
      return;
    }
    case 'insert-again': {
      const record = typeof arg === 'string' ? await library.find(arg) : undefined;
      if (record) await insert(record);
      return;
    }
    case 'restart-update':
      if (state.update) installUpdate();
      return;
    case 'locate-cli': {
      const picked = await dialog.showOpenDialog(win, { title: 'Locate solidcraft-cli', properties: ['openFile'] });
      const chosen = picked.filePaths[0];
      if (picked.canceled || !chosen) return;
      settings.cliPath = chosen;
      await saveSettings(settingsFile, settings);
      await refreshStatus();
      return;
    }
  }
}

async function start(): Promise<void> {
  settings = await loadSettings(settingsFile);
  library = new Library(folder());
  link = new SolidCraftLink({
    controlDir: () => controlDir(process.platform, process.env, os.homedir()),
    cli,
    env: process.env,
    clientName: 'solidcraft-mcmaster',
    clientVersion: app.getVersion(),
  });
  state = {
    solidcraft: { running: false, port: 0, cli: null },
    autoInsert: settings.autoInsert,
    folder: folder(),
    recent: [],
    message: null,
    canGoBack: false,
    canGoForward: false,
    update: null,
  };

  const siteSession = session.fromPartition(PARTITION);
  siteSession.on('will-download', (_e, item, from) => onDownload(item, from));
  app.on('web-contents-created', (_e, contents) => {
    if (contents.session === siteSession) guard(contents);
  });

  win = new BaseWindow({ width: 1400, height: 900, title: APP_NAME, autoHideMenuBar: true, show: false });
  toolbar = new WebContentsView({
    webPreferences: { preload: join(app.getAppPath(), 'dist', 'toolbar', 'preload.cjs'), contextIsolation: true, sandbox: true },
  });
  site = new WebContentsView({ webPreferences: { partition: PARTITION, contextIsolation: true, sandbox: true, nodeIntegration: false } });
  win.contentView.addChildView(toolbar);
  win.contentView.addChildView(site);
  layout();
  win.on('resize', layout);
  win.on('close', (e) => {
    if (quitting) return;
    e.preventDefault();
    hideWindow();
  });

  site.webContents.on('page-title-updated', (_e, title) => win.setTitle(`${title} — ${APP_NAME}`));
  site.webContents.on('did-navigate', push);
  site.webContents.on('did-navigate-in-page', push);
  toolbar.webContents.on('did-finish-load', push);

  ipcMain.on('action', (e, action: unknown, arg: unknown) => {
    if (e.sender !== toolbar.webContents || !ACTIONS.includes(action as Action)) return;
    act(action as Action, arg).catch((err: unknown) => say((err as Error).message, 'error'));
  });

  void toolbar.webContents.loadFile(join(app.getAppPath(), 'static', 'toolbar.html'));
  listen();
  setInterval(beat, HEARTBEAT_EVERY_MS);
  // Ozone's headless backend (smoke runs with no display) has no tray, and GTK aborts when asked for one.
  if (app.commandLine.getSwitchValue('ozone-platform') !== 'headless') makeTray();
  applyStartAtLogin();
  // Started with the computer: wait in the tray until the button in SolidCraft (or the tray) asks.
  if (!process.argv.includes('--hidden')) showWindow();
  else if (MAC) app.dock?.hide();

  await refreshRecent();
  await refreshStatus();
  setInterval(() => void refreshStatus(), STATUS_EVERY_MS);

  if (updateKind(process.platform, process.env, app.isPackaged)) {
    startUpdates(
      (version) => {
        state.update = version;
        push();
      },
      (message) => console.error(`update check failed: ${message}`),
    );
  }
}

app.on('second-instance', () => {
  if (win) showWindow();
});
// macOS: opening the app again (Finder, Launchpad, Spotlight, the Dock) while it runs activates it instead of
// starting a second copy.
// A start at login (--hidden) stays hidden even if macOS sends an activate as it launches.
const hiddenStart = process.argv.includes('--hidden');
const launchedAt = Date.now();
app.on('activate', () => {
  if (hiddenStart && Date.now() - launchedAt < 5000) return;
  if (win) showWindow();
});
app.on('before-quit', () => {
  quitting = true;
});
app.on('will-quit', () => {
  stopWatching();
  if (settings) removeHeartbeat(folder(), process.pid);
  link?.close();
});
app.whenReady().then(start, (e: unknown) => {
  dialog.showErrorBox(APP_NAME, (e as Error).message);
  app.quit();
});
