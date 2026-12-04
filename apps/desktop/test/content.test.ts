import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { buildPdf } from '../../../scripts/pdf.ts';
import { mail, START } from '../../simulator/test/helpers.ts';
import { MailConnector } from '../src/core/connectors/mail.ts';
import { ContentLoader } from '../src/core/content.ts';
import { DocumentWatcher } from '../src/core/documents.ts';
import { SourceUnreachable, Unreadable } from '../src/core/queue.ts';
import { later, setup } from './kit.ts';

const page = {
  heading: 'Water bill',
  rows: [['Amount due', '$84.10']] as [string, string][],
  body: [],
};
const pdf = (bytes: Uint8Array) => ({
  id: 'a',
  filename: 'a.pdf',
  mimeType: 'application/pdf',
  bytes,
});
async function up(over: object) {
  const k = await setup({
    history: [{ kind: 'mail', mail: mail('m', START - 5, over) }],
  });
  const connector = new MailConnector(k.config, k.store, k.appClock);
  const docs = new DocumentWatcher(k.config.documentsDir, k.store, k.appClock);
  await connector.sync();
  await connector.want(['m']);
  const loader = new ContentLoader(connector, docs);
  return {
    ...k,
    loader,
    docs,
    load: () => loader.load(k.store.get('mail:m')!),
  };
}

test('an attachment downloads only when its item is read', async () => {
  const k = await up({
    attachments: [
      pdf(await buildPdf({ file: '', kind: 'text', pages: [page] })),
    ],
  });
  const downloads = () =>
    k.door.requests.filter((r) => r.includes('/attachments/')).length;
  expect(downloads()).toBe(0);
  const c = await k.load();
  expect(downloads()).toBe(1);
  expect(c.text).toContain('hello');
  expect(c.text).toContain('$84.10');
  expect(c.images).toEqual([]);
});

test('a mail with no body and no PDF cannot be read', async () => {
  const k = await up({ text: '  ', html: '<p></p>' });
  await expect(k.load()).rejects.toThrow(Unreadable);
});

test('a 5 MB body is cut to 24,000 characters', async () => {
  const k = await up({ text: 'x'.repeat(5_000_000) });
  const c = await k.load();
  expect([c.text.length, c.truncated]).toEqual([24_000, true]);
});

test('a very long mail does not push its PDF out', async () => {
  const k = await up({
    text: 'x'.repeat(100_000),
    attachments: [
      pdf(await buildPdf({ file: '', kind: 'text', pages: [page] })),
    ],
  });
  const c = await k.load();
  expect([c.text.length <= 24_000, c.text.includes('$84.10')]).toEqual([
    true,
    true,
  ]);
});

test('a scan comes as an image', async () => {
  const k = await up({
    text: 'attached',
    attachments: [
      pdf(await buildPdf({ file: '', kind: 'scan', pages: [page] })),
    ],
  });
  const c = await k.load();
  expect(c.images).toEqual([
    expect.stringMatching(/^data:image\/jpeg;base64,/),
  ]);
});

test('a PDF that is damaged is left out, and the mail is still read', async () => {
  const k = await up({
    text: 'see attached',
    attachments: [pdf(new TextEncoder().encode('%PDF-1.4 broken'))],
  });
  expect((await k.load()).text).toContain('see attached');
});

test('a document is read from the folder', async () => {
  const k = await up({});
  mkdirSync(k.config.documentsDir, { recursive: true });
  writeFileSync(
    join(k.config.documentsDir, 'rates.pdf'),
    await buildPdf({ file: '', kind: 'text', pages: [page] }),
  );
  later(() => k.docs.stop());
  await k.docs.start();
  await expect
    .poll(
      () => k.store.byState('headers').some((i) => i.source === 'document'),
      { timeout: 4000 },
    )
    .toBe(true);
  const doc = k.store.byState('headers').find((i) => i.source === 'document')!;
  expect((await k.loader.load(doc)).text).toContain('$84.10');
});

test('the built insurance offer reads the same in the app', async () => {
  const k = await up({
    attachments: [
      pdf(
        new Uint8Array(
          readFileSync(
            new URL(
              '../../../seed/pdf/tallowwood-2026-renewal-offer.pdf',
              import.meta.url,
            ),
          ),
        ),
      ),
    ],
  });
  expect((await k.load()).text).toContain('$431.90');
});

test('mail being down is not the fault of the item', async () => {
  const k = await up({ text: 'hello' });
  k.door.handle = (_req, res) => {
    res.writeHead(503).end();
    return true;
  };
  await expect(k.load()).rejects.toThrow(SourceUnreachable);
  k.door.handle = (_req, res) => {
    res.destroy();
    return true;
  };
  await expect(k.load()).rejects.toThrow(SourceUnreachable);
  k.door.handle = (_req, res) => {
    res.writeHead(404).end();
    return true;
  };
  await expect(k.load()).rejects.toThrow(Unreadable);
});

test('a document that has gone cannot be read', async () => {
  const k = await up({});
  const doc = {
    ...k.store.get('mail:m')!,
    id: 'document:x',
    source: 'document' as const,
    meta: {
      headers: { path: join(k.config.dataDir, 'gone.pdf') },
      hasAttachment: true,
      threadId: '',
    },
  };
  k.store.upsert(doc);
  await expect(k.loader.load(doc)).rejects.toThrow(Unreadable);
});

test('what is in the mail and in each file can be told apart', async () => {
  const k = await up({
    attachments: [
      pdf(await buildPdf({ file: '', kind: 'text', pages: [page] })),
    ],
  });
  const c = await k.load();
  expect(c.parts.map((p) => p.name)).toEqual(['', 'a.pdf']);
  expect([
    c.parts[0]!.text.includes('$84.10'),
    c.parts[1]!.text.includes('$84.10'),
  ]).toEqual([false, true]);
});
