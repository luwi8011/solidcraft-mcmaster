import assert from 'node:assert/strict';
import { mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { APP_FILE, autostartEntry, launchAgentPlist, REQUEST_FILE, removeHeartbeat, watchRequests, writeHeartbeat } from '../src/signal.ts';

const root = await mkdtemp(join(os.tmpdir(), 'mcmaster-signal-'));
after(() => rm(root, { recursive: true, force: true }));

test('heartbeat in seconds, as the plugin reads it; removed only by its own process', async () => {
  const folder = join(root, 'new', 'McMaster');
  await writeHeartbeat(folder, 42, '0.2.0', 1_800_000_000_999);
  assert.deepEqual(JSON.parse(await readFile(join(folder, APP_FILE), 'utf8')), { pid: 42, version: '0.2.0', heartbeat: 1_800_000_000 });
  removeHeartbeat(folder, 7);
  assert.ok(await readFile(join(folder, APP_FILE)));
  removeHeartbeat(folder, 42);
  await assert.rejects(readFile(join(folder, APP_FILE)));
  removeHeartbeat(folder, 42);
});

test('a request written the way SolidCraft writes it (temporary file, then rename) is one call', async () => {
  let calls = 0;
  const stop = watchRequests(root, () => calls++, 50);
  try {
    await writeFile(join(root, 'parts.json'), '{}');
    await writeFile(join(root, `${REQUEST_FILE}.staged`), '{"requested_at":1}');
    await rename(join(root, `${REQUEST_FILE}.staged`), join(root, REQUEST_FILE));
    await sleep(300);
    assert.equal(calls, 1);
    await writeFile(join(root, REQUEST_FILE), '{"requested_at":2}');
    await sleep(300);
    assert.equal(calls, 2);
  } finally {
    stop();
  }
  await writeFile(join(root, REQUEST_FILE), '{"requested_at":3}');
  await sleep(200);
  assert.equal(calls, 2);
});

test('autostart entry quotes the program and starts it in the tray', () => {
  assert.equal(
    autostartEntry('/home/lucas/Apps/McMaster for SolidCraft.AppImage', 'McMaster for SolidCraft'),
    '[Desktop Entry]\nType=Application\nName=McMaster for SolidCraft\nExec="/home/lucas/Apps/McMaster for SolidCraft.AppImage" --hidden\nX-GNOME-Autostart-enabled=true\n',
  );
});

test('macOS LaunchAgent starts the app hidden at login, with the path escaped for XML', () => {
  const plist = launchAgentPlist('/Applications/McMaster & Co.app/Contents/MacOS/McMaster for SolidCraft', 'com.wilsonfabrication.solidcraft-mcmaster');
  assert.match(plist, /<key>Label<\/key>\n  <string>com\.wilsonfabrication\.solidcraft-mcmaster<\/string>/);
  assert.match(plist, /<string>\/Applications\/McMaster &amp; Co\.app\/Contents\/MacOS\/McMaster for SolidCraft<\/string>\n    <string>--hidden<\/string>/);
  assert.match(plist, /<key>RunAtLoad<\/key>\n  <true\/>/);
  assert.ok(plist.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n'));
});
