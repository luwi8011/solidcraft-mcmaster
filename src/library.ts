// The library folder: every saved STEP file plus `parts.json`, which remembers what each file is.
// SolidCraft's Parts Library panel can show the same folder, so it works with this app closed too.

import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join, posix } from 'node:path';

export interface PartRecord {
  /** File name inside the library folder. */
  file: string;
  partNumber: string | null;
  description: string | null;
  /** The McMaster page it was saved from. */
  sourceUrl: string | null;
  /** ISO time of the last save. */
  savedAt: string;
}

interface PartIndex {
  version: 1;
  parts: PartRecord[];
}

export const INDEX_FILE = 'parts.json';

export function defaultLibraryFolder(documents: string): string {
  return join(documents, 'SolidCraft', 'McMaster');
}

const WINDOWS_RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i;

/** A download's name made safe as a file name on Windows, macOS and Linux (and for SolidCraft's path checks). */
export function safeFileName(name: string): string {
  const base = posix.basename(name.replace(/\\/g, '/'))
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .replace(/[. ]+$/, '');
  if (base === '' || base.startsWith('.')) return `_${base}`;
  return WINDOWS_RESERVED.test(base) ? `_${base}` : base;
}

/** `name.ext` in `folder`, or `name (2).ext`, … when that file exists. */
export function uniquePath(folder: string, name: string): string {
  const dot = name.lastIndexOf('.');
  const [stem, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
  let path = join(folder, name);
  for (let n = 2; existsSync(path); n++) path = join(folder, `${stem} (${n})${ext}`);
  return path;
}

export class Library {
  /** Index writes, one after another, so two downloads finishing together both land. */
  private queue: Promise<unknown> = Promise.resolve();

  readonly folder: string;

  constructor(folder: string) {
    this.folder = folder;
  }

  pathOf(file: string): string {
    return join(this.folder, file);
  }

  async ensureFolder(): Promise<void> {
    await mkdir(this.folder, { recursive: true });
  }

  private async load(): Promise<PartIndex> {
    let text: string;
    try {
      text = await readFile(join(this.folder, INDEX_FILE), 'utf8');
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return { version: 1, parts: [] };
      throw e;
    }
    const index = JSON.parse(text) as PartIndex;
    if (!Array.isArray(index.parts)) throw new Error(`${INDEX_FILE} has no "parts" list`);
    return index;
  }

  private async save(index: PartIndex): Promise<void> {
    await this.ensureFolder();
    const path = join(this.folder, INDEX_FILE);
    await writeFile(`${path}.tmp`, `${JSON.stringify(index, null, 2)}\n`);
    await rename(`${path}.tmp`, path);
  }

  private serial<T>(job: () => Promise<T>): Promise<T> {
    const run = this.queue.then(job, job);
    this.queue = run.catch(() => undefined);
    return run;
  }

  /** Adds or replaces the record for `record.file`; the newest save comes first. */
  record(record: PartRecord): Promise<void> {
    return this.serial(async () => {
      const index = await this.load();
      index.parts = [record, ...index.parts.filter((p) => p.file !== record.file)];
      await this.save(index);
    });
  }

  find(file: string): Promise<PartRecord | undefined> {
    return this.serial(async () => (await this.load()).parts.find((p) => p.file === file));
  }

  /** The newest `limit` records whose file is still in the folder. */
  recent(limit: number): Promise<PartRecord[]> {
    return this.serial(async () => (await this.load()).parts.filter((p) => existsSync(this.pathOf(p.file))).slice(0, limit));
  }
}
