import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer, type Socket } from 'node:net';
import { createInterface } from 'node:readline';
import os from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { appPort, controlCalls, controlDir, controlToken, DEFAULT_CONTROL_PORT, findCli, isListening, SolidCraftLink } from '../src/solidcraft.ts';

const root = await mkdtemp(join(os.tmpdir(), 'mcmaster-sc-unit-'));
after(() => rm(root, { recursive: true, force: true }));

/** A control channel that answers each request with `answer`, after an event line, and records what came in. */
async function fakeApp(answer: (req: { id: number; method: string }) => object) {
  const seen: { id: number; method: string; params: unknown; token: string }[] = [];
  const server = createServer((socket: Socket) => {
    createInterface({ input: socket }).on('line', (line) => {
      const req = JSON.parse(line) as { id: number; method: string; params: unknown; token: string };
      seen.push(req);
      socket.write('{"event":"design.changed","params":{"revision":3}}\n');
      socket.write(`${JSON.stringify({ id: req.id, ...answer(req) })}\n`);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as { port: number };
  return { port, seen, close: () => server.close() };
}

test('control calls: token on every request, events skipped, results in order', async () => {
  const app = await fakeApp((req) => ({ ok: true, result: { method: req.method } }));
  try {
    const results = await controlCalls(app.port, 'tok', [
      { method: 'engine.execute', params: { command: 'select.set', params: { items: [{ type: 'occurrence', path: [2] }] } } },
      { method: 'ui.start', params: { command: 'solid.move' } },
    ]);
    assert.deepEqual(results, [{ method: 'engine.execute' }, { method: 'ui.start' }]);
    assert.deepEqual(
      app.seen.map((r) => [r.id, r.method, r.token]),
      [
        [1, 'engine.execute', 'tok'],
        [2, 'ui.start', 'tok'],
      ],
    );
  } finally {
    app.close();
  }
});

test('control calls: a refusal stops the rest and names the method', async () => {
  const app = await fakeApp(() => ({ ok: false, error: 'no occurrence [9]' }));
  try {
    await assert.rejects(
      controlCalls(app.port, 'tok', [
        { method: 'engine.execute', params: {} },
        { method: 'ui.start', params: {} },
      ]),
      /engine\.execute: no occurrence \[9\]/,
    );
    assert.equal(app.seen.length, 1);
  } finally {
    app.close();
  }
});

test('control token: the variable, else the port token file', async () => {
  const dir = join(root, 'tokens');
  await mkdir(dir);
  await writeFile(join(dir, '27880.token'), 'abc123\n');
  assert.equal(await controlToken(dir, 27880, {}), 'abc123');
  assert.equal(await controlToken(dir, 27880, { SOLIDCRAFT_CONTROL_TOKEN: 'env' }), 'env');
  await assert.rejects(controlToken(dir, 27881, {}));
});

test('startMove: selects the placement, and says so when Move/Copy opened nothing', async () => {
  const dir = join(root, 'move');
  await mkdir(dir);
  let started: object = { dialog: null, pending: false, status: null, tool: null, windows: [] };
  const app = await fakeApp((req) => ({ ok: true, result: req.method === 'ui.start' ? started : null }));
  try {
    await writeFile(join(dir, 'current.port'), String(app.port));
    const link = new SolidCraftLink({ controlDir: dir, cli: () => null, env: { SOLIDCRAFT_CONTROL_TOKEN: 'tok' }, clientName: 't', clientVersion: '0' });
    // A grounded placement: ui.start answers without an error and opens nothing.
    await assert.rejects(link.startMove(2), /Move\/Copy did not open/);
    started = { dialog: { kind: 'Move' }, tool: null, windows: [] };
    await link.startMove(5);
    const select = app.seen.filter((r) => r.method === 'engine.execute').at(-1)?.params;
    assert.deepEqual(select, { command: 'select.set', params: { items: [{ type: 'occurrence', path: [5] }] } });
    assert.deepEqual(app.seen.at(-1)?.params, { command: 'solid.move' });
  } finally {
    app.close();
  }
});

test('control folder per system', () => {
  assert.equal(controlDir('win32', { LOCALAPPDATA: 'C:\\Users\\lucas\\AppData\\Local' }, 'C:\\Users\\lucas'), 'C:\\Users\\lucas\\AppData\\Local\\SolidCraft\\control');
  assert.equal(controlDir('linux', {}, '/home/lucas'), '/home/lucas/.local/share/solidcraft/control');
  assert.equal(controlDir('linux', { XDG_DATA_HOME: '/data' }, '/home/lucas'), '/data/solidcraft/control');
  assert.equal(controlDir('linux', { SOLIDCRAFT_CONTROL_DIR: '/run/sc' }, '/home/lucas'), '/run/sc');
});

test('control folder on macOS: the DMG build, else the Mac App Store build when only it wrote a port', () => {
  const dmg = '/Users/lucas/Library/Application Support/SolidCraft/control';
  const mas = '/Users/lucas/Library/Containers/io.tangencylabs.solidcraft/Data/Library/Application Support/SolidCraft/control';
  const has = (...files: string[]) => (p: string) => files.includes(p);
  assert.equal(controlDir('darwin', {}, '/Users/lucas', has()), dmg);
  assert.equal(controlDir('darwin', {}, '/Users/lucas', has(`${dmg}/current.port`)), dmg);
  assert.equal(controlDir('darwin', {}, '/Users/lucas', has(`${mas}/current.port`)), mas);
  assert.equal(controlDir('darwin', {}, '/Users/lucas', has(`${dmg}/current.port`, `${mas}/current.port`)), dmg);
  assert.equal(controlDir('darwin', { SOLIDCRAFT_CONTROL_DIR: '/tmp/c' }, '/Users/lucas', has(`${mas}/current.port`)), '/tmp/c');
});

test('port: current.port when the app wrote one, else the default', async () => {
  const dir = join(root, 'control');
  assert.equal(await appPort(dir), DEFAULT_CONTROL_PORT);
  await mkdir(dir);
  await writeFile(join(dir, 'current.port'), '27879\n');
  assert.equal(await appPort(dir), 27879);
  await writeFile(join(dir, 'current.port'), 'garbage');
  assert.equal(await appPort(dir), DEFAULT_CONTROL_PORT);
});

test('listening probe', async () => {
  const server = createServer((s) => s.destroy());
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as { port: number };
  assert.equal(await isListening(port), true);
  await new Promise((resolve) => server.close(resolve));
  assert.equal(await isListening(port), false);
});

test('CLI: configured, then PATH, then install folders, then uvx', { skip: process.platform === 'win32' }, async () => {
  const bin = join(root, 'bin');
  const home = join(root, 'home');
  await mkdir(bin);
  await mkdir(join(home, '.local', 'bin'), { recursive: true });
  const exe = async (p: string) => {
    await writeFile(p, '#!/bin/sh\n');
    await chmod(p, 0o755);
    return p;
  };

  assert.equal(findCli(null, 'linux', { PATH: bin }, home), null);
  const uvx = await exe(join(home, '.local', 'bin', 'uvx'));
  assert.deepEqual(findCli(null, 'linux', { PATH: bin }, home), { command: uvx, args: ['solidcraft'] });
  const local = await exe(join(home, '.local', 'bin', 'solidcraft-cli'));
  assert.deepEqual(findCli(null, 'linux', { PATH: bin }, home), { command: local, args: [] });
  const onPath = await exe(join(bin, 'solidcraft-cli'));
  assert.deepEqual(findCli(null, 'linux', { PATH: bin }, home), { command: onPath, args: [] });
  assert.deepEqual(findCli(null, 'linux', { PATH: bin, SOLIDCRAFT_CLI: uvx }, home), { command: uvx, args: ['solidcraft'] });
  assert.deepEqual(findCli(local, 'linux', { PATH: bin, SOLIDCRAFT_CLI: uvx }, home), { command: local, args: [] });
  assert.deepEqual(findCli(join(root, 'gone'), 'linux', { PATH: bin }, home), { command: onPath, args: [] });
});

test('CLI on macOS: inside SolidCraft.app in ~/Applications, before uvx; PATH first', { skip: process.platform === 'win32' }, async () => {
  const bin = join(root, 'mac-bin');
  const home = join(root, 'mac-home');
  const macos = join(home, 'Applications', 'SolidCraft.app', 'Contents', 'MacOS');
  await mkdir(bin);
  await mkdir(macos, { recursive: true });
  await mkdir(join(home, '.local', 'bin'), { recursive: true });
  const exe = async (p: string) => {
    await writeFile(p, '#!/bin/sh\n');
    await chmod(p, 0o755);
    return p;
  };
  const uvx = await exe(join(home, '.local', 'bin', 'uvx'));
  assert.deepEqual(findCli(null, 'darwin', { PATH: bin }, home), { command: uvx, args: ['solidcraft'] });
  const bundled = await exe(join(macos, 'solidcraft-cli'));
  assert.deepEqual(findCli(null, 'darwin', { PATH: bin }, home), { command: bundled, args: [] });
  const onPath = await exe(join(bin, 'solidcraft-cli'));
  assert.deepEqual(findCli(null, 'darwin', { PATH: bin }, home), { command: onPath, args: [] });
});
