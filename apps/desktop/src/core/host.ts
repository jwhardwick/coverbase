import {
  cpSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { type AppOptions, createApp } from './app.ts';
import type { Config } from './config.ts';

const FILES = ['items.db', 'items.db-wal', 'items.db-shm'];

export function createHost(config: Config, options: AppOptions) {
  const { clock } = options;
  let app: ReturnType<typeof createApp> | null = null;
  let changing: Promise<void> = Promise.resolve();
  let stopped = false;
  let giveUp = () => {};
  const stopping = new Promise<void>((r) => {
    giveUp = r;
  });
  const listeners = new Set<() => void>();
  const changed = () => {
    for (const fn of listeners) fn();
  };

  const open = async () => {
    await Promise.race([clock.ready(), stopping]);
    if (stopped) return;
    settleData(config, clock.world());
    const next = createApp(config, options);
    next.sync.onChecked(changed);
    next.queue.onDone(changed);
    next.queue.onIdle(changed);
    next.onCommitments(changed);
    app = next;
    await next.start();
    changed();
  };
  const close = async () => {
    const old = app;
    app = null;
    await old?.stop();
  };
  const off = clock.onWorld(() => {
    app?.hold();
    changing = changing
      .catch(() => {})
      .then(close)
      .then(open);
    changing.catch(changed);
  });

  return {
    app: () => app,
    start(): Promise<void> {
      changing = changing.then(open);
      changing.catch(changed);
      return changing;
    },
    async stop(): Promise<void> {
      stopped = true;
      off();
      giveUp();
      app?.hold();
      await changing.catch(() => {});
      await close();
    },
    onChange(fn: () => void): void {
      listeners.add(fn);
    },
  };
}

function settleData(
  config: Config,
  world: { id: number; folder: string | null } | null,
): void {
  if (!world) return;
  mkdirSync(config.dataDir, { recursive: true });
  const marker = join(config.dataDir, 'world.json');
  const known = readMarker(marker);
  if (known === world.id) return;
  for (const f of FILES) rmSync(join(config.dataDir, f), { force: true });
  if (world.folder)
    cpSync(join(world.folder, 'items.db'), join(config.dataDir, 'items.db'));
  writeFileSync(`${marker}.new`, JSON.stringify({ id: world.id }));
  renameSync(`${marker}.new`, marker);
}

function readMarker(path: string): number | null {
  try {
    return (JSON.parse(readFileSync(path, 'utf8')) as { id: number }).id;
  } catch {
    return null;
  }
}
