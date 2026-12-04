import { mkdirSync } from 'node:fs';
import { readdir, readFile, stat } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { type FSWatcher, watch } from 'chokidar';
import type { AppClock } from './clock.ts';
import { hashOf, isPdf } from './connectors/mail.ts';
import type { Store } from './store.ts';

const STILL_FOR_MS = 400;
const LOOK_EVERY_MS = 1_500;

export class DocumentWatcher {
  #dir: string;
  #store: Store;
  #clock: AppClock;
  #watcher: FSWatcher | null = null;
  #onAdded = new Set<() => void>();
  #seen = new Map<string, string>();
  #stopped = false;

  constructor(dir: string, store: Store, clock: AppClock) {
    this.#dir = dir;
    this.#store = store;
    this.#clock = clock;
  }

  onAdded(fn: () => void): void {
    this.#onAdded.add(fn);
  }

  async start(): Promise<void> {
    await this.#clock.ready();
    mkdirSync(this.#dir, { recursive: true });
    this.#watcher = watch(this.#dir, {
      depth: 0,
      ignored: (path) => basename(path).startsWith('.') && path !== this.#dir,
      awaitWriteFinish: { stabilityThreshold: STILL_FOR_MS, pollInterval: 50 },
    });
    this.#watcher.on('add', (path) => void this.#take(path));
    this.#watcher.on('change', (path) => void this.#take(path));
    await new Promise<void>((r) => this.#watcher!.once('ready', () => r()));
    void this.#keepLooking();
  }

  async stop(): Promise<void> {
    this.#stopped = true;
    await this.#watcher?.close();
  }

  async scan(): Promise<void> {
    const before = await this.#looks();
    const changed = [...before].filter(
      ([path, look]) => this.#seen.get(path) !== look,
    );
    if (changed.length === 0) return;
    await this.#clock.delay(STILL_FOR_MS);
    const after = await this.#looks();
    for (const [path, look] of changed) {
      if (after.get(path) === look && !this.#stopped) await this.#take(path);
    }
  }

  async #keepLooking(): Promise<void> {
    while (!this.#stopped) {
      await this.#clock.delay(LOOK_EVERY_MS);
      if (!this.#stopped) await this.scan();
    }
  }

  async #looks(): Promise<Map<string, string>> {
    const looks = new Map<string, string>();
    for (const name of await readdir(this.#dir).catch(() => [])) {
      if (name.startsWith('.')) continue;
      const path = join(this.#dir, name);
      const s = await stat(path).catch(() => null);
      if (s?.isFile()) looks.set(path, `${s.size}:${s.mtimeMs}`);
    }
    return looks;
  }

  async read(itemId: string): Promise<Uint8Array> {
    return new Uint8Array(
      await readFile(this.#store.get(itemId)!.meta.headers.path!),
    );
  }

  async #take(path: string): Promise<void> {
    let bytes: Uint8Array;
    try {
      const s = await stat(path);
      bytes = new Uint8Array(await readFile(path));
      this.#seen.set(path, `${s.size}:${s.mtimeMs}`);
    } catch {
      return;
    }
    if (this.#stopped) return;
    const hash = hashOf(bytes);
    const id = `document:${bytes.byteLength === 0 ? basename(path) : hash}`;
    if (this.#store.has(id)) return;
    const now = this.#clock.now();
    const pdf = isPdf(bytes);
    this.#store.upsert({
      id,
      source: 'document',
      externalId: hash,
      contentHash: hash,
      occurredAt: now,
      receivedAt: now,
      title: basename(path),
      from: null,
      state: pdf ? 'headers' : 'needs_look',
      priority: 0,
      attempts: 0,
      processedAt: pdf ? null : now,
      deadline: null,
      late: false,
      duplicateOf: null,
      meta: { headers: { path }, hasAttachment: true, threadId: '' },
    });
    if (pdf) this.#store.recordFiles(id, [hash]);
    for (const fn of this.#onAdded) fn();
  }
}
