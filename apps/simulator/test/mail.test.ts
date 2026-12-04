import { afterEach, expect, test } from 'vitest';
import { sydney } from '../src/time.ts';
import type { Seed } from '../src/world.ts';
import { later, mail, START, seed } from './helpers.ts';
import { serve } from './serve.ts';

const DAY = 24 * 3600_000;
const open: { close(): Promise<unknown> }[] = [];
afterEach(async () => {
  for (const s of open.splice(0)) await s.close();
});
async function up(over: Partial<Seed>) {
  const s = await serve(seed(over));
  open.push(s);
  return s;
}
const old = (n: number, over = {}) => ({
  kind: 'mail' as const,
  mail: mail(`h${n}`, START - (1000 - n) * 60_000, over),
});
const pdf = {
  id: 'att1',
  filename: 'a.pdf',
  mimeType: 'application/pdf',
  bytes: new Uint8Array([37, 80, 68, 70]),
};

type MailList = { messages: { id: string }[]; nextPageToken?: string };
type MailHistory = {
  historyId: string;
  added: { id: string }[];
  nextPageToken?: string;
};
type MailProfile = { historyId: string };
type MailDoc = {
  id: string;
  threadId: string;
  payload: { headers: Record<string, string> };
};
type SentMail = { id: string; threadId: string };

test('250 messages arrive in three pages with no repeats, newest first', async () => {
  const s = await up({
    history: Array.from({ length: 250 }, (_, i) => old(i)),
  });
  const ids: string[] = [];
  let token = '';
  let pages = 0;
  do {
    const { body } = await s.get<MailList>(
      `/mail/messages?maxResults=500${token && `&pageToken=${token}`}`,
    );
    ids.push(...body.messages.map((m) => m.id));
    token = body.nextPageToken ?? '';
    pages++;
  } while (token);
  expect([pages, ids.length, new Set(ids).size, ids[0]]).toEqual([
    3,
    250,
    250,
    'h249',
  ]);
});

test('mail arriving between pages does not shift them', async () => {
  const s = await up({
    history: Array.from({ length: 150 }, (_, i) => old(i)),
    scheduled: [
      later('new', START + 1, { kind: 'mail', mail: mail('new', START + 1) }),
    ],
  });
  const first = (await s.get<MailList>('/mail/messages')).body;
  s.clock.skip(START + 1);
  const second = (
    await s.get<MailList>(`/mail/messages?pageToken=${first.nextPageToken}`)
  ).body;
  expect(second.messages[0]!.id).toBe('h49');
  expect(second.messages).toHaveLength(50);
});

test('history lists only mail added since the marker', async () => {
  const s = await up({
    history: [old(1)],
    scheduled: [1, 2].map((n) =>
      later(`n${n}`, START + n, {
        kind: 'mail',
        mail: mail(`n${n}`, START + n),
      }),
    ),
  });
  const { historyId } = (await s.get<MailProfile>('/mail/profile')).body;
  expect(
    (await s.get<MailHistory>(`/mail/history?startHistoryId=${historyId}`)).body
      .added,
  ).toEqual([]);
  s.clock.skip(START + 5);
  const { body } = await s.get<MailHistory>(
    `/mail/history?startHistoryId=${historyId}`,
  );
  expect(body.added.map((m) => m.id)).toEqual(['n1', 'n2']);
  expect(
    (await s.get<MailHistory>(`/mail/history?startHistoryId=${body.historyId}`))
      .body.added,
  ).toEqual([]);
});

test('history comes in pages, ending with a marker that covers them all', async () => {
  const s = await up({
    scheduled: Array.from({ length: 130 }, (_, n) =>
      later(`n${n}`, START + n + 1, {
        kind: 'mail',
        mail: mail(`n${n}`, START + n + 1),
      }),
    ),
  });
  const { historyId } = (await s.get<MailProfile>('/mail/profile')).body;
  s.clock.skip(START + 500);
  const a = (
    await s.get<MailHistory>(`/mail/history?startHistoryId=${historyId}`)
  ).body;
  const b = (
    await s.get<MailHistory>(
      `/mail/history?startHistoryId=${historyId}&pageToken=${a.nextPageToken}`,
    )
  ).body;
  expect([a.added.length, b.added.length, b.nextPageToken]).toEqual([
    100,
    30,
    undefined,
  ]);
});

test('a marker with unseen mail older than 30 days is gone', async () => {
  const s = await up({
    history: [old(1)],
    scheduled: [
      later('n', START + DAY, { kind: 'mail', mail: mail('n', START + DAY) }),
    ],
  });
  const { historyId } = (await s.get<MailProfile>('/mail/profile')).body;
  s.clock.skip(START + 30 * DAY);
  expect(
    (await s.get(`/mail/history?startHistoryId=${historyId}`)).status,
  ).toBe(200);
  s.clock.skip(START + 32 * DAY);
  expect(
    (await s.get(`/mail/history?startHistoryId=${historyId}`)).status,
  ).toBe(404);
});

test('a marker with nothing unseen never expires', async () => {
  const s = await up({ history: [old(1)] });
  const { historyId } = (await s.get<MailProfile>('/mail/profile')).body;
  s.clock.skip(START + 60 * DAY);
  expect(
    (await s.get(`/mail/history?startHistoryId=${historyId}`)).status,
  ).toBe(200);
});

test('attachments are listed without bytes and fetched separately', async () => {
  const s = await up({
    history: [
      old(1, { attachments: [pdf], headers: { 'List-Unsubscribe': '<x>' } }),
    ],
  });
  const { body } = await s.get<MailDoc>('/mail/messages/h1');
  expect(body).toMatchObject({
    id: 'h1',
    threadId: 'h1',
    internalDate: START - 999 * 60_000,
    payload: {
      text: 'hello',
      html: null,
      attachments: [
        { id: 'att1', filename: 'a.pdf', mimeType: 'application/pdf', size: 4 },
      ],
    },
  });
  expect(body.payload.headers).toMatchObject({
    From: 'news@paper.example',
    Subject: 'h1',
    'List-Unsubscribe': '<x>',
  });
  expect(JSON.stringify(body)).not.toContain('bytes');
  expect((await s.get('/mail/messages/h1/attachments/att1')).body).toEqual(
    pdf.bytes,
  );
  expect((await s.get('/mail/messages/h1/attachments/nope')).status).toBe(404);
  expect((await s.get('/mail/messages/nope')).status).toBe(404);
});

test('sending twice with one clientId sends once', async () => {
  const s = await up({});
  const m = {
    clientId: 'c1',
    to: 'help@tallowwood.example',
    subject: 'Hi',
    text: 'Could you match $440?',
  };
  const a = await s.post<SentMail>('/mail/messages/send', m);
  const b = await s.post<SentMail>('/mail/messages/send', m);
  expect(b.body).toEqual(a.body);
  expect(s.world.mails().map((x) => [x.id, x.from, x.to])).toEqual([
    [a.body.id, 'robin.ellery@mailbox.example', ['help@tallowwood.example']],
  ]);
});

test('a reply keeps its conversation', async () => {
  const s = await up({ history: [old(1)] });
  const { body } = await s.post<SentMail>('/mail/messages/send', {
    clientId: 'c1',
    to: 'a@b.example',
    subject: 'Re',
    text: 'x',
    threadId: 'h1',
  });
  expect(body.threadId).toBe('h1');
  expect(
    (
      await s.post('/mail/messages/send', {
        clientId: 'c2',
        to: 'a@b.example',
        subject: 'x',
        text: 'x',
        threadId: 'nope',
      })
    ).status,
  ).toBe(404);
  expect(
    (await s.post('/mail/messages/send', { clientId: 'c3', subject: 'x' }))
      .status,
  ).toBe(400);
});

test('search understands words, OR, from:, after:, before: and has:attachment', async () => {
  const s = await up({
    history: [
      {
        kind: 'mail',
        mail: mail('bill', sydney('2025-06-01'), {
          subject: 'Your Invoice',
          from: 'Acme <pay@acme.example>',
        }),
      },
      {
        kind: 'mail',
        mail: mail('rates', sydney('2025-09-01'), {
          text: 'council rates due',
          attachments: [pdf],
        }),
      },
      {
        kind: 'mail',
        mail: mail('chat', sydney('2026-01-05'), { text: 'lunch?' }),
      },
    ],
  });
  const find = async (q: string) =>
    (
      await s.get<MailList>(`/mail/messages?q=${encodeURIComponent(q)}`)
    ).body.messages.map((m) => m.id);
  expect(await find('invoice OR rates')).toEqual(['rates', 'bill']);
  expect(await find('from:acme.example')).toEqual(['bill']);
  expect(await find('after:2025/09/01')).toEqual(['chat', 'rates']);
  expect(await find('before:2025/09/01')).toEqual(['bill']);
  expect(await find('(invoice OR rates) after:2025/07/01')).toEqual(['rates']);
  expect(await find('(lunch OR "council rates") before:2026/01/01')).toEqual([
    'rates',
  ]);
  expect(await find('"rates council"')).toEqual([]);
  expect(await find('from:"acme.example"')).toEqual(['bill']);
  expect(await find('has:attachment council')).toEqual(['rates']);
  expect(await find('has:attachment lunch')).toEqual([]);
});
