import { expect, test } from 'vitest';
import { later as event, mail, START } from '../../simulator/test/helpers.ts';
import { MailConnector } from '../src/core/connectors/mail.ts';
import { setup } from './kit.ts';

const DAY = 24 * 3600_000;
const PDF = (n: number) => ({
  id: `att${n}`,
  filename: 'a.pdf',
  mimeType: 'application/pdf',
  bytes: new TextEncoder().encode(`%PDF-1.4 ${n}`),
});
const past = (id: string, days: number, over = {}) => ({
  kind: 'mail' as const,
  mail: mail(id, START - days * DAY, { text: 'Your invoice', ...over }),
});
async function up(over = {}) {
  const k = await setup(over);
  const connector = new MailConnector(k.config, k.store, k.appClock);
  const ids = () =>
    k.store
      .byState('headers')
      .map((i) => i.externalId)
      .sort();
  return { ...k, connector, ids };
}

test('the first sync lists only likely bills from the last 45 days', async () => {
  const k = await up({
    history: [
      past('new-bill', 5),
      past('new-chat', 5, { text: 'hello' }),
      past('edge', 44, { subject: 'Your renewal', text: 'hello' }),
      past('old-bill', 60),
      past('ancient-bill', 400),
    ],
  });
  await k.connector.sync();
  expect(k.ids()).toEqual(['edge', 'new-bill']);
  expect(k.connector.status()).toEqual({ lastChecked: START, failing: false });
});

test('items carry what sorting needs, and the time they happened', async () => {
  const k = await up({
    history: [
      past('a', 5, {
        subject: 'Hi',
        from: 'A <a@b.example>',
        headers: { 'List-Unsubscribe': '<x>' },
        attachments: [PDF(1)],
      }),
    ],
  });
  await k.connector.sync();
  expect(k.store.byState('headers')[0]).toMatchObject({
    id: 'mail:a',
    source: 'mail',
    title: 'Hi',
    from: 'A <a@b.example>',
    occurredAt: START - 5 * DAY,
    receivedAt: START,
    meta: {
      hasAttachment: true,
      threadId: 'a',
      headers: { 'List-Unsubscribe': '<x>' },
    },
  });
  expect(k.door.requests.some((r) => r.includes('/attachments/'))).toBe(false);
});

test('later syncs take only what is new', async () => {
  const k = await up({
    history: [past('a', 1)],
    scheduled: [
      event('n', START + 1, { kind: 'mail', mail: mail('n', START + 1) }),
    ],
  });
  await k.connector.sync();
  await k.skip(START + 1);
  k.door.requests.length = 0;
  await k.connector.sync();
  expect(k.ids()).toEqual(['a', 'n']);
  expect(k.door.requests.filter((r) => r.includes('/mail/messages/'))).toEqual([
    'GET /mail/messages/n?format=metadata',
  ]);
});

test('mail that arrives during the first sync is not missed', async () => {
  const k = await up({
    history: Array.from({ length: 150 }, (_, i) => past(`h${i}`, 1 + i / 100)),
    scheduled: [
      event('n', START + 1, { kind: 'mail', mail: mail('n', START + 1) }),
    ],
  });
  let arrived = false;
  k.door.handle = (req) => {
    if (!arrived && req.url!.includes('pageToken')) {
      arrived = true;
      k.clock.skip(START + 1);
    }
    return false;
  };
  await k.connector.sync();
  await k.connector.sync();
  expect(k.ids()).toContain('n');
  expect(k.ids()).toHaveLength(151);
});

test('a crash between pages resumes without loss or repeats', async () => {
  const k = await up({
    history: Array.from({ length: 250 }, (_, i) => past(`h${i}`, 1 + i / 100)),
  });
  let lists = 0;
  k.door.handle = (req, res) => {
    if (/\/mail\/messages\?/.test(req.url!) && ++lists === 2) {
      res.destroy();
      return true;
    }
    return false;
  };
  await k.connector.sync();
  expect([k.ids().length, k.connector.status().failing]).toEqual([100, true]);
  k.door.handle = null;
  k.door.requests.length = 0;
  await new MailConnector(k.config, k.store, k.appClock).sync();
  expect(k.ids()).toHaveLength(250);
  expect(k.door.requests.filter((r) => /messages\/h/.test(r))).toHaveLength(
    150,
  );
});

test('an expired marker resyncs from the last check, however long ago, with no repeats', async () => {
  const k = await up({
    history: [past('a', 1)],
    scheduled: Array.from({ length: 5 }, (_, i) =>
      event(`n${i}`, START + i * DAY + 1, {
        kind: 'mail',
        mail: mail(`n${i}`, START + i * DAY + 1, { text: 'Your invoice' }),
      }),
    ),
  });
  await k.connector.sync();
  await k.skip(START + 70 * DAY);
  k.door.requests.length = 0;
  await k.connector.sync();
  expect(k.ids()).toEqual(['a', 'n0', 'n1', 'n2', 'n3', 'n4']);
  expect(k.door.requests).not.toContain('GET /mail/messages/a?format=metadata');
  expect(k.connector.status().failing).toBe(false);
});

test('an outage is remembered, and over when mail answers again', async () => {
  const k = await up({
    history: [past('a', 1)],
    scheduled: [
      event('n', START + 1, { kind: 'mail', mail: mail('n', START + 1) }),
    ],
  });
  await k.connector.sync();
  await k.skip(START + 5);
  k.door.handle = (_req, res) => {
    res.writeHead(503).end();
    return true;
  };
  await k.connector.sync();
  expect(k.connector.status()).toEqual({ lastChecked: START, failing: true });
  k.door.handle = null;
  await k.connector.sync();
  expect(k.connector.status()).toEqual({
    lastChecked: START + 5,
    failing: false,
  });
  expect(k.ids()).toEqual(['a', 'n']);
});

test('my own sent mail is kept but never waits to be read', async () => {
  const k = await up();
  await k.connector.sync();
  await k.connector.send({
    clientId: 'c',
    to: 'x@y.example',
    subject: 's',
    text: 't',
  });
  await k.connector.sync();
  expect([k.ids(), k.store.byState('read').map((i) => i.title)]).toEqual([
    [],
    ['s'],
  ]);
});

test('HTML wins when the plain text is filler, and loses when they agree', async () => {
  const k = await up({
    history: [
      past('filler', 1, {
        text: 'Hey Beatrice,\n\nLorem ipsum dolor sit amet',
        html: '<style>p{color:red}</style><p>Payment for your plan is due in two days. Discount ends soon &amp; reverts.</p>',
      }),
      past('same', 2, {
        text: 'Payment for your plan is due in two days.',
        html: '<p>Payment for your plan is due in <b>two</b> days.</p>',
      }),
      past('html-only', 3, { text: null, html: '<p>Only<br>here</p>' }),
      past('empty', 4, { text: null, html: null }),
    ],
  });
  const body = (id: string) => k.connector.body(id);
  expect(await body('filler')).toMatchObject({
    chosen: 'html',
    text: 'Payment for your plan is due in two days. Discount ends soon & reverts.',
  });
  expect(await body('same')).toMatchObject({
    chosen: 'text',
    text: 'Payment for your plan is due in two days.',
  });
  expect(await body('html-only')).toMatchObject({
    chosen: 'html',
    text: 'Only\nhere',
  });
  expect(await body('empty')).toMatchObject({ text: '' });
});

test('a forwarded copy with the same PDF is marked as a copy', async () => {
  const k = await up({
    history: [
      past('orig', 9, { attachments: [PDF(1)] }),
      past('fwd', 2, { attachments: [{ ...PDF(1), id: 'other' }] }),
    ],
  });
  await k.connector.sync();
  await k.connector.files('fwd');
  await k.connector.files('orig');
  expect([
    k.store.get('mail:fwd')?.duplicateOf,
    k.store.get('mail:orig')?.duplicateOf,
  ]).toEqual(['mail:orig', null]);
});

test('a PDF labelled as a generic file is recognised, and other files are left alone', async () => {
  const k = await up({
    history: [
      past('a', 1, {
        attachments: [
          {
            ...PDF(1),
            filename: '4100771',
            mimeType: 'application/octet-stream',
          },
          {
            id: 'x',
            filename: 'x.bin',
            mimeType: 'application/octet-stream',
            bytes: new Uint8Array([1, 2, 3]),
          },
          {
            id: 'i',
            filename: 'logo.png',
            mimeType: 'image/png',
            bytes: new Uint8Array([4]),
          },
        ],
      }),
    ],
  });
  await k.connector.sync();
  expect((await k.connector.files('a')).map((f) => f.filename)).toEqual([
    '4100771',
  ]);
  expect(k.door.requests.some((r) => r.endsWith('/attachments/i'))).toBe(false);
});

test('when the answer to a send is lost, the retry does not send twice', async () => {
  const k = await up();
  k.door.dropAnswerTo = /send/;
  const sent = await k.connector.send({
    clientId: 'c9',
    to: 'x@y.example',
    subject: 's',
    text: 't',
  });
  expect(k.door.requests.filter((r) => r.includes('send'))).toHaveLength(2);
  expect(k.world.mails().map((m) => m.id)).toEqual([sent.id]);
});

test('a send that is refused is reported, not retried', async () => {
  const k = await up();
  await expect(
    k.connector.send({ clientId: 'c', to: '', subject: 's', text: 't' }),
  ).rejects.toThrow('400');
  expect(k.door.requests.filter((r) => r.includes('send'))).toHaveLength(1);
});

test('two syncs at once do the work once', async () => {
  const k = await up({ history: [past('a', 1)] });
  await Promise.all([k.connector.sync(), k.connector.sync()]);
  expect(
    k.door.requests.filter((r) => r === 'GET /mail/messages/a?format=metadata'),
  ).toHaveLength(1);
});

test('a message that has gone since it was listed is passed over', async () => {
  const k = await up({ history: [past('a', 1), past('gone', 2)] });
  k.door.handle = (req, res) => {
    if (!req.url!.includes('/messages/gone')) return false;
    res.writeHead(404).end();
    return true;
  };
  await k.connector.sync();
  expect([k.ids(), k.connector.status().failing]).toEqual([['a'], false]);
});

test('stopping gives up on a request in hand', async () => {
  const k = await up({ history: [past('a', 1)] });
  k.door.handle = () => true;
  const syncing = k.connector.sync();
  await expect.poll(() => k.door.requests.length).toBe(1);
  const began = performance.now();
  k.connector.stop();
  await syncing;
  expect(performance.now() - began).toBeLessThan(1_000);
});
