import { simpleParser } from 'mailparser';
import { expect, test } from 'vitest';
import { forOpenRouter, messageOf, pointedAt } from '../src/translate.ts';

const RAW = [
  'From: =?UTF-8?Q?Kettle_&_Co?= <billing@kettle.example>',
  'To: Sam Reed <sam@home.example>',
  'Subject: =?UTF-8?Q?Your_renewal_=E2=80=94_new_price?=',
  'Date: Tue, 03 Nov 2026 09:15:00 +1100',
  'List-Unsubscribe: <https://kettle.example/u>,',
  ' <mailto:u@kettle.example>',
  'MIME-Version: 1.0',
  'Content-Type: multipart/mixed; boundary="b1"',
  '',
  '--b1',
  'Content-Type: multipart/alternative; boundary="b2"',
  '',
  '--b2',
  'Content-Type: text/plain; charset=utf-8',
  '',
  'Your plan renews on 1 December at $24.00 a month.',
  '--b2',
  'Content-Type: text/html; charset=utf-8',
  '',
  '<p>Your plan renews on 1 December at <b>$24.00</b> a month.</p>',
  '--b2--',
  '--b1',
  'Content-Type: application/pdf; name="invoice.pdf"',
  'Content-Disposition: attachment; filename="invoice.pdf"',
  'Content-Transfer-Encoding: base64',
  '',
  Buffer.from('%PDF-1.4 invented').toString('base64'),
  '--b1--',
  '',
].join('\r\n');

test('a raw message reads like the mail the app expects', async () => {
  const { message, files } = messageOf(
    4211,
    '1849300112233',
    1_793_600_000_000,
    await simpleParser(RAW),
  );
  expect(message).toMatchObject({
    id: '4211',
    threadId: '1849300112233',
    historyId: '4211',
    internalDate: 1_793_600_000_000,
  });
  expect(message.payload.headers).toMatchObject({
    From: 'Kettle & Co <billing@kettle.example>',
    To: 'Sam Reed <sam@home.example>',
    Subject: 'Your renewal — new price',
    'List-Unsubscribe': '<https://kettle.example/u>, <mailto:u@kettle.example>',
  });
  expect(message.payload.text).toContain('$24.00 a month');
  expect(message.payload.html).toContain('<b>$24.00</b>');
  expect(message.payload.attachments).toEqual([
    { id: '0', filename: 'invoice.pdf', mimeType: 'application/pdf', size: 17 },
  ]);
  expect(Buffer.from(files[0]!.bytes).toString()).toBe('%PDF-1.4 invented');
});

test('plain mail has no html, and a message outside a thread is its own thread', async () => {
  const raw = 'From: a@b.example\r\nSubject: hi\r\n\r\nhello\r\n';
  const { message } = messageOf(7, undefined, 0, await simpleParser(raw));
  expect(message.threadId).toBe('7');
  expect(message.payload.html).toBeNull();
  expect(message.payload.attachments).toEqual([]);
});

test('page links point back at the bridge', () => {
  const page = {
    data: [],
    links: {
      prev: null,
      next: 'https://api.up.com.au/api/v1/transactions?page%5Bafter%5D=x',
    },
  };
  expect(
    pointedAt(
      page,
      'https://api.up.com.au/api/v1',
      'http://127.0.0.1:4820/bank',
    ),
  ).toEqual({
    data: [],
    links: {
      prev: null,
      next: 'http://127.0.0.1:4820/bank/transactions?page%5Bafter%5D=x',
    },
  });
  expect(pointedAt({ errors: [] }, 'a', 'b')).toEqual({ errors: [] });
});

test('the larger model keeps its own name and its thinking, whatever the small one is swapped for', () => {
  expect(
    forOpenRouter(
      { model: 'basecompute/qwen3.6-35b-a3b', reasoning_effort: 'low' },
      'other/small',
    ),
  ).toMatchObject({
    model: 'qwen/qwen3.6-35b-a3b',
    reasoning: { effort: 'low' },
  });
  expect(
    forOpenRouter(
      { model: 'basecompute/qwen3.5-9b', reasoning_effort: 'none' },
      'other/small',
    ),
  ).toMatchObject({ model: 'other/small', reasoning: { effort: 'none' } });
});
