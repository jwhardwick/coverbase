import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { expect, test, vi } from 'vitest';
import { buildServer } from '../../simulator/src/server.ts';
import { createSession } from '../../simulator/src/session.ts';
import { seedFrom } from '../../simulator/src/stories/engine.ts';
import { insurance } from '../../simulator/src/stories/insurance.ts';
import { sydney } from '../../simulator/src/time.ts';
import { createClock } from '../src/core/clock.ts';
import type { Config } from '../src/core/config.ts';
import { createHost } from '../src/core/host.ts';
import type { Reader } from '../src/core/queue.ts';
import { agent, later, tempDir } from './kit.ts';

const plain: Reader = {
  read: async () => ({
    kind: 'bill',
    deadline: null,
    needsUser: false,
    fields: {},
  }),
};

async function up(reader: Reader = plain) {
  const dir = tempDir();
  const session = createSession({
    preparedDir: join(dir, 'prepared'),
    documentsDir: join(dir, 'documents'),
    stories: [insurance],
    seed: () => seedFrom([insurance]),
  });
  const server = buildServer({
    world: session.world,
    clock: session.clock,
    stories: session.stories,
    session,
  });
  const base = await server.listen({ port: 0, host: '127.0.0.1' });
  later(() => server.close());
  const config: Config = {
    mailUrl: `${base}/mail`,
    bankUrl: `${base}/bank`,
    clockUrl: `${base}/clock`,
    linkMapUrl: null,
    documentsDir: join(dir, 'documents'),
    modelUrl: base,
    apiKey: '',
    dataDir: join(dir, 'app'),
  };
  const clock = createClock(config, { retryMs: 20 });
  later(() => clock.close());
  const host = createHost(config, {
    clock,
    reader,
    chat: agent,
    notify: () => {},
  });
  later(() => host.stop());
  const start = () => host.start();
  const titles = () =>
    host
      .app()
      ?.store.recent(50)
      .map((i) => i.title) ?? [];
  const caughtUp = () => session.clock.lastCaughtUp;
  const post = (id: string) =>
    fetch(`${base}/panel/reset`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id }),
    });
  return { dir, session, config, clock, host, start, titles, caughtUp, post };
}
const OFFER = 'Your Tallowwood contents insurance renewal offer';

test('reset starts the app again, empty, at that date', async () => {
  const k = await up();
  await k.start();
  await expect.poll(k.caughtUp).toBe(sydney('2026-02-02'));
  k.session.clock.skip(sydney('2026-03-06'));
  await expect.poll(() => k.titles().filter((t) => t === OFFER).length).toBe(2);
  const before = k.host.app();
  expect((await k.post('day-one')).status).toBe(200);
  await expect
    .poll(() => k.host.app() !== before && k.titles().length > 0)
    .toBe(true);
  expect(k.titles().filter((t) => t === OFFER)).toHaveLength(1);
  await expect.poll(k.caughtUp).toBe(sydney('2026-02-02'));
});

test('a read in flight during reset is stopped and its result is not kept', async () => {
  let release = () => {};
  let aborted = false;
  const reader: Reader = {
    read: (_i, signal) =>
      new Promise((r) => {
        signal.addEventListener('abort', () => {
          aborted = true;
        });
        release = () =>
          r({
            kind: 'bill',
            deadline: null,
            needsUser: true,
            fields: { from: 'old' },
          });
      }),
  };
  const k = await up(reader);
  await k.start();
  await expect
    .poll(() => k.host.app()?.store.byState('reading').length)
    .toBe(2);
  const old = release;
  await k.post('rates-due');
  await expect.poll(() => aborted).toBe(true);
  old();
  await expect.poll(() => k.host.app()?.clockNow()).toBe(sydney('2026-02-26'));
  await expect
    .poll(() => (k.host.app()?.store.byState('reading').length ?? 0) > 0)
    .toBe(true);
  expect(k.host.app()!.store.byState('read', 'waiting_user')).toEqual([]);
  expect(k.caughtUp()).toBeNull();
});

test('a saved folder is copied, and the original is left as it was', async () => {
  const k = await up();
  await k.start();
  await expect.poll(k.caughtUp).toBe(sydney('2026-02-02'));
  const folder = join(k.dir, 'prepared', 'rates-due');
  await k.host.stop();
  mkdirSync(folder, { recursive: true });
  cpSync(join(k.config.dataDir, 'items.db'), join(folder, 'items.db'));
  writeFileSync(
    join(folder, 'about.json'),
    JSON.stringify({ seedVersion: k.session.seedVersion }),
  );
  const original = readFileSync(join(folder, 'items.db'));

  let reads = 0;
  const again = createHost(k.config, {
    clock: k.clock,
    reader: {
      read: async (i) => {
        reads++;
        return plain.read(i, new AbortController().signal);
      },
    },
    chat: agent,
    notify: () => {},
  });
  later(() => again.stop());
  k.session.reset('rates-due');
  await again.start();
  await expect.poll(k.caughtUp).toBe(sydney('2026-02-26'));
  expect([reads, again.app()!.store.counts().total]).toEqual([0, 2]);
  expect(readFileSync(join(folder, 'items.db')).equals(original)).toBe(true);
});

test('the app started again in the same world keeps what it knew', async () => {
  const k = await up();
  await k.start();
  await expect.poll(k.caughtUp).toBe(sydney('2026-02-02'));
  await k.host.stop();
  let reads = 0;
  const again = createHost(k.config, {
    clock: k.clock,
    reader: {
      read: async (i) => {
        reads++;
        return plain.read(i, new AbortController().signal);
      },
    },
    chat: agent,
    notify: () => {},
  });
  later(() => again.stop());
  await again.start();
  await expect.poll(() => again.app()?.store.counts().total).toBe(2);
  expect(reads).toBe(0);
});

test('without a clock address nothing is ever cleared', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: sydney('2026-02-02', '09:00') });
  later(() => vi.useRealTimers());
  const k = await up();
  const config = { ...k.config, clockUrl: null };
  mkdirSync(config.dataDir, { recursive: true });
  const clock = createClock(config);
  later(() => clock.close());
  const first = createHost(config, {
    clock,
    reader: plain,
    chat: agent,
    notify: () => {},
  });
  await first.start();
  await expect.poll(() => first.app()?.store.counts().total).toBe(2);
  await first.stop();
  const second = createHost(config, {
    clock,
    reader: {
      read: async () => {
        throw new Error('read again');
      },
    },
    chat: agent,
    notify: () => {},
  });
  later(() => second.stop());
  await second.start();
  expect(second.app()!.store.counts().total).toBe(2);
  expect(existsSync(join(config.dataDir, 'world.json'))).toBe(false);
});

test("only the app's own data is cleared, not other files beside it", async () => {
  const k = await up();
  mkdirSync(k.config.dataDir, { recursive: true });
  writeFileSync(join(k.config.dataDir, 'keep.txt'), 'x');
  await k.start();
  await k.post('rates-due');
  await expect.poll(() => k.host.app()?.clockNow()).toBe(sydney('2026-02-26'));
  expect(existsSync(join(k.config.dataDir, 'keep.txt'))).toBe(true);
});

test('two resets in a row end in the last one', async () => {
  const k = await up();
  await k.start();
  await expect.poll(k.caughtUp).toBe(sydney('2026-02-02'));
  await k.post('rates-due');
  await k.post('renewal-arrives');
  await expect.poll(k.caughtUp, { timeout: 4000 }).toBe(sydney('2026-03-04'));
  expect(k.host.app()!.clockNow()).toBe(sydney('2026-03-04'));
});

test('quitting before the clock was ever reached does not hang', async () => {
  const k = await up();
  const config = { ...k.config, clockUrl: 'http://127.0.0.1:9/clock' };
  const clock = createClock(config, { retryMs: 20 });
  later(() => clock.close());
  const host = createHost(config, {
    clock,
    reader: plain,
    chat: agent,
    notify: () => {},
  });
  void host.start();
  const began = performance.now();
  await host.stop();
  expect(performance.now() - began).toBeLessThan(500);
});

test('a damaged marker is treated as another world, and later resets still work', async () => {
  const k = await up();
  mkdirSync(k.config.dataDir, { recursive: true });
  writeFileSync(join(k.config.dataDir, 'world.json'), '');
  await k.start();
  await expect.poll(k.caughtUp).toBe(sydney('2026-02-02'));
  await k.post('rates-due');
  await expect.poll(k.caughtUp, { timeout: 4000 }).toBe(sydney('2026-02-26'));
});

test('an open that fails does not stop the next reset', async () => {
  const k = await up();
  mkdirSync(join(k.config.dataDir, 'items.db', 'x'), { recursive: true });
  writeFileSync(
    join(k.config.dataDir, 'world.json'),
    JSON.stringify({ id: k.session.world().epoch }),
  );
  await k.start().catch(() => {});
  expect(k.host.app()).toBeNull();
  (await import('node:fs')).rmSync(join(k.config.dataDir, 'items.db'), {
    recursive: true,
  });
  await k.post('rates-due');
  await expect.poll(k.caughtUp, { timeout: 4000 }).toBe(sydney('2026-02-26'));
});
