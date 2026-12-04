import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { later as event, mail, START } from '../../simulator/test/helpers.ts';
import { hashOf, MailConnector } from '../src/core/connectors/mail.ts';
import { DocumentWatcher } from '../src/core/documents.ts';
import { later, setup } from './kit.ts';

const PDF = new TextEncoder().encode('%PDF-1.4 a bill');
async function up(over = {}) {
  const k = await setup(over);
  mkdirSync(k.config.documentsDir, { recursive: true });
  const watcher = new DocumentWatcher(
    k.config.documentsDir,
    k.store,
    k.appClock,
  );
  later(() => watcher.stop());
  const put = (name: string, bytes: Uint8Array | string) =>
    writeFileSync(join(k.config.documentsDir, name), bytes);
  const docs = () =>
    [...k.store.byState('headers', 'needs_look')].filter(
      (i) => i.source === 'document',
    );
  return { ...k, watcher, put, docs };
}

test('a dropped PDF becomes an item at the app time', async () => {
  const k = await up();
  await k.watcher.start();
  k.put('rates.pdf', PDF);
  await expect.poll(() => k.docs().length, { timeout: 4000 }).toBe(1);
  expect(k.docs()[0]).toMatchObject({
    title: 'rates.pdf',
    occurredAt: START,
    receivedAt: START,
    state: 'headers',
    contentHash: hashOf(PDF),
  });
});

test('a file written in two halves is taken once, complete', async () => {
  const k = await up();
  await k.watcher.start();
  k.put('slow.pdf', PDF.slice(0, 6));
  await new Promise((r) => setTimeout(r, 200));
  appendFileSync(join(k.config.documentsDir, 'slow.pdf'), PDF.slice(6));
  await expect.poll(() => k.docs().length, { timeout: 4000 }).toBe(1);
  expect(k.docs()[0]!.contentHash).toBe(hashOf(PDF));
  await new Promise((r) => setTimeout(r, 600));
  expect(k.docs()).toHaveLength(1);
});

test('a file there before the app starts is taken', async () => {
  const k = await up();
  k.put('old.pdf', PDF);
  await k.watcher.start();
  await expect.poll(() => k.docs().length, { timeout: 4000 }).toBe(1);
});

test('the same file under another name is one item', async () => {
  const k = await up();
  k.put('a.pdf', PDF);
  k.put('b.pdf', PDF);
  await k.watcher.start();
  await new Promise((r) => setTimeout(r, 1000));
  expect(k.docs()).toHaveLength(1);
});

test('the same PDF by mail and by folder is one item', async () => {
  const k = await up({
    history: [
      {
        kind: 'mail',
        mail: mail('m', START - 5, {
          attachments: [
            {
              id: 'a',
              filename: 'a.pdf',
              mimeType: 'application/pdf',
              bytes: PDF,
            },
          ],
        }),
      },
    ],
  });
  k.put('a.pdf', PDF);
  await k.watcher.start();
  await expect.poll(() => k.docs().length, { timeout: 4000 }).toBe(1);
  const connector = new MailConnector(k.config, k.store, k.appClock);
  await connector.sync();
  await connector.want(['m']);
  await connector.files('m');
  expect([
    k.docs()[0]!.duplicateOf,
    k.store.get('mail:m')!.duplicateOf,
  ]).toEqual(['mail:m', null]);
});

test.each([
  ['empty.pdf', ''],
  ['notes.pdf', 'just words'],
])('%s needs a look', async (name, content) => {
  const k = await up();
  k.put(name, content);
  await k.watcher.start();
  await expect
    .poll(() => k.docs().map((d) => [d.title, d.state]), { timeout: 4000 })
    .toEqual([[name, 'needs_look']]);
});

test('hidden files are ignored', async () => {
  const k = await up();
  k.put('.DS_Store', 'x');
  await k.watcher.start();
  await new Promise((r) => setTimeout(r, 700));
  expect(k.docs()).toEqual([]);
});

test('a missing folder is made', async () => {
  const k = await up();
  const w = new DocumentWatcher(
    join(k.config.dataDir, 'new/folder'),
    k.store,
    k.appClock,
  );
  later(() => w.stop());
  await w.start();
  writeFileSync(join(k.config.dataDir, 'new/folder/a.pdf'), PDF);
  await expect.poll(() => k.docs().length, { timeout: 4000 }).toBe(1);
});

test('a file is taken in with no time known yet only once the time is known', async () => {
  const k = await up();
  let open = () => {};
  const known = new Promise<void>((r) => {
    open = r;
  });
  const clock = {
    ready: () => known,
    now: () => k.appClock.now(),
    delay: (ms: number) => k.appClock.delay(ms),
  } as typeof k.appClock;
  const w = new DocumentWatcher(k.config.documentsDir, k.store, clock);
  later(() => w.stop());
  k.put('a.pdf', PDF);
  const started = w.start();
  await new Promise((r) => setTimeout(r, 700));
  expect(k.docs()).toEqual([]);
  open();
  await started;
  await expect.poll(() => k.docs().length, { timeout: 4000 }).toBe(1);
});

test('a file the folder watch never reported is found by looking', async () => {
  const k = await up();
  k.put('a.pdf', PDF);
  k.put('.hidden', PDF);
  await k.watcher.scan();
  expect(k.docs().map((d) => d.title)).toEqual(['a.pdf']);
});

test('looking again does not read a file that has not changed', async () => {
  const k = await up();
  k.put('a.pdf', PDF);
  await k.watcher.scan();
  k.store.upsert({ ...k.docs()[0]!, title: 'touched' });
  await k.watcher.scan();
  expect(k.docs().map((d) => d.title)).toEqual(['touched']);
});

test('looking leaves a file alone while it is still growing', async () => {
  const k = await up();
  k.put('a.pdf', PDF.slice(0, 6));
  const looking = k.watcher.scan();
  await new Promise((r) => setTimeout(r, 100));
  appendFileSync(join(k.config.documentsDir, 'a.pdf'), PDF.slice(6));
  await looking;
  expect(k.docs()).toEqual([]);
  await k.watcher.scan();
  expect(k.docs().map((d) => d.contentHash)).toEqual([hashOf(PDF)]);
});

test('the world drops documents into the folder as files', async () => {
  const { startDropping } = await import('../../simulator/src/drop.ts');
  const k = await up({
    scheduled: [
      event('d', START + 10, {
        kind: 'document',
        filename: 'rates.pdf',
        bytes: PDF,
      }),
    ],
  });
  later(startDropping(() => k.world, k.clock, k.config.documentsDir));
  await k.watcher.start();
  await k.skip(START + 10);
  await expect
    .poll(() => k.docs().map((d) => d.title), { timeout: 4000 })
    .toEqual(['rates.pdf']);
});
