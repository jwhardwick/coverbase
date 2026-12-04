import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { expect, test } from 'vitest';
import { mail, START } from '../../simulator/test/helpers.ts';
import { MailConnector } from '../src/core/connectors/mail.ts';
import { Letters } from '../src/core/letters.ts';
import { Store } from '../src/core/store.ts';
import { setup } from './kit.ts';

const PDF = new TextEncoder().encode('%PDF-1.4 bill');
const file = (filename: string, bytes = PDF, mimeType = 'application/pdf') => ({
  id: 'att',
  filename,
  mimeType,
  bytes,
});

async function up(over: object = {}) {
  const k = await setup({
    history: [
      {
        kind: 'mail',
        mail: mail('m', START - 5, {
          text: 'Your bill is $84.10',
          html: null,
          ...over,
        }),
      },
    ],
  });
  const connector = new MailConnector(k.config, k.store, k.appClock);
  const folder = join(k.config.dataDir, 'opened');
  const letters = new Letters(k.store, connector, folder);
  await connector.sync();
  await connector.want(['m']);
  const answer = (status: number | null) => {
    k.door.handle =
      status === null
        ? null
        : (req, res) => {
            if (!req.url!.startsWith('/mail/messages/')) return false;
            res.writeHead(status).end();
            return true;
          };
  };
  const asked = () =>
    k.door.requests.filter((r) => r === 'GET /mail/messages/m').length;
  return { ...k, connector, letters, folder, answer, asked };
}

test('a mail that was never read is fetched once, and kept', async () => {
  const k = await up();
  const before = k.asked();
  const letter = { text: 'Your bill is $84.10', files: [], missing: null };
  expect(await k.letters.open('mail:m')).toEqual(letter);
  expect(await k.letters.open('mail:m')).toEqual(letter);
  expect(k.asked()).toBe(before + 1);
});

test('reading a mail keeps its words, and they outlast the mail and the app', async () => {
  const k = await up();
  await k.connector.body('m');
  k.answer(404);
  k.store.close();
  const store = new Store(join(k.config.dataDir, 'items.db'));
  try {
    const again = new Letters(
      store,
      new MailConnector(k.config, store, k.appClock),
      k.folder,
    );
    expect(await again.open('mail:m')).toMatchObject({
      text: 'Your bill is $84.10',
      missing: null,
    });
  } finally {
    store.close();
  }
});

test('the words come from the HTML when the plain version says something else', async () => {
  const k = await up({
    text: 'Lorem ipsum dolor sit amet, consectetur adipiscing elit',
    html: '<p>Your plan was renewed for another month</p>',
  });
  expect((await k.letters.open('mail:m')).text).toBe(
    'Your plan was renewed for another month',
  );
});

test('when mail does not answer, the opening words are shown, and it is asked again next time', async () => {
  const k = await up();
  k.answer(500);
  expect(await k.letters.open('mail:m')).toEqual({
    text: 'Your bill is $84.10',
    files: [],
    missing: 'unreachable',
  });
  k.answer(null);
  expect((await k.letters.open('mail:m')).missing).toBe(null);
});

test('a mail that was deleted before it was kept says so', async () => {
  const k = await up();
  k.answer(404);
  expect(await k.letters.open('mail:m')).toEqual({
    text: 'Your bill is $84.10',
    files: [],
    missing: 'gone',
  });
});

test('an item that is not here is gone', async () => {
  const k = await up();
  expect(await k.letters.open('mail:other')).toEqual({
    text: '',
    files: [],
    missing: 'gone',
  });
  expect(await k.letters.open('document:x')).toEqual({
    text: '',
    files: [],
    missing: 'gone',
  });
});

test('files that may be PDFs are listed, and only fetched when opened', async () => {
  const k = await up({
    attachments: [
      file('Invoice.pdf'),
      { ...file('logo.png', PDF, 'image/png'), id: 'logo' },
    ],
  });
  expect((await k.letters.open('mail:m')).files).toEqual([
    { id: 'att', filename: 'Invoice.pdf' },
  ]);
  expect(k.door.requests.some((r) => r.includes('/attachments/'))).toBe(false);
  const opened = (await k.letters.file('mail:m', 'att')) as { path: string };
  expect(opened.path.endsWith('/Invoice.pdf')).toBe(true);
  expect(new Uint8Array(readFileSync(opened.path))).toEqual(PDF);
});

test('a file name cannot climb out of its folder or pass for a program', async () => {
  for (const name of [
    '../../../evil.pdf',
    '/etc/evil.pdf',
    '..',
    '.hidden',
    'run.command',
    'a\\..\\b.pdf',
    '',
    `${'x'.repeat(400)}.pdf`,
    'bad\u0000.pdf',
  ]) {
    const k = await up({ attachments: [file(name)] });
    await k.letters.open('mail:m');
    const opened = (await k.letters.file('mail:m', 'att')) as { path: string };
    expect(dirname(dirname(opened.path)), name).toBe(k.folder);
    expect(opened.path, name).toMatch(/\/[^/.\0\\][^/\0\\]*\.pdf$/);
    expect(existsSync(opened.path), name).toBe(true);
  }
});

test('a file that is not a PDF is never saved', async () => {
  const k = await up({
    attachments: [file('Invoice.pdf', new TextEncoder().encode('#!/bin/sh'))],
  });
  await k.letters.open('mail:m');
  expect(await k.letters.file('mail:m', 'att')).toEqual({ failed: 'not_pdf' });
  expect(existsSync(k.folder)).toBe(false);
});

test('a file that cannot be fetched says why', async () => {
  const k = await up({ attachments: [file('Invoice.pdf')] });
  await k.letters.open('mail:m');
  k.answer(500);
  expect(await k.letters.file('mail:m', 'att')).toEqual({
    failed: 'unreachable',
  });
  k.answer(404);
  expect(await k.letters.file('mail:m', 'att')).toEqual({ failed: 'gone' });
});

test('only a file the mail lists is asked for', async () => {
  const k = await up({ attachments: [file('Invoice.pdf')] });
  await k.letters.open('mail:m');
  k.door.requests.length = 0;
  expect(await k.letters.file('mail:m', '../../x')).toEqual({ failed: 'gone' });
  expect(k.door.requests).toEqual([]);
});

test('opened files are cleared away', async () => {
  const k = await up({ attachments: [file('Invoice.pdf')] });
  await k.letters.open('mail:m');
  await k.letters.file('mail:m', 'att');
  k.letters.clear();
  expect(existsSync(k.folder)).toBe(false);
});
