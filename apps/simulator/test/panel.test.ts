import { request } from 'node:http';
import { afterEach, expect, test } from 'vitest';
import { createEngine, seedFrom } from '../src/stories/engine.ts';
import { stories } from '../src/stories/index.ts';
import { sydney } from '../src/time.ts';
import { later, mail, START } from './helpers.ts';
import { serve } from './serve.ts';

const open: { close(): Promise<unknown> }[] = [];
afterEach(async () => {
  for (const s of open.splice(0)) await s.close();
});
type PanelState = {
  coming: { id: string; title: string }[];
  choices: unknown[];
  replies: { id: string; chosen: string }[];
  bills: unknown[];
  faults: string[];
};

async function up() {
  const seed = seedFrom(stories, {
    history: [],
    scheduled: [
      later('bg:1', START + 60_000, {
        kind: 'mail',
        mail: mail('noise', START + 60_000),
      }),
    ],
  });
  const s = await serve(seed, createEngine(stories), stories);
  open.push(s);
  return {
    ...s,
    state: async () => (await s.get<PanelState>('/panel/state')).body,
  };
}

test('state shows the clock, connection, what is coming, choices and bills', async () => {
  const s = await up();
  const st = await s.state();
  expect(st).toMatchObject({
    now: START,
    mode: 'paused',
    connected: false,
    caughtUp: false,
    faults: [],
    bills: [{ id: 'rates-q3', cents: 32840 }],
  });
  expect(st.coming[0]).toMatchObject({ title: 'Brightgrid final bill' });
  expect(st.coming.some((c: { id: string }) => c.id.startsWith('bg:'))).toBe(
    false,
  );
  expect(st.choices).toEqual([
    expect.objectContaining({
      story: 'trial',
      id: 'outcome',
      chosen: 'cancelled',
    }),
  ]);
});

test('connected and caught up follow the app', async () => {
  const s = await up();
  s.clock.attach('app');
  expect(await s.state()).toMatchObject({ connected: true, caughtUp: false });
  s.clock.caughtUp(START, s.world.epoch);
  expect(await s.state()).toMatchObject({ caughtUp: true });
});

test('a pending reply shows its rule, and can be changed', async () => {
  const s = await up();
  s.clock.skip(sydney('2026-02-27', '10:00'));
  await s.post('/mail/messages/send', {
    clientId: 'c',
    to: 'help@fernlink.example',
    subject: 'Price',
    text: 'Can you match $65?',
  });
  const [r] = (await s.state()).replies;
  expect(r).toMatchObject({
    company: 'Fernlink',
    rule: 'asks for a better price',
    chosen: 'refuse',
    at: sydney('2026-03-02', '10:00'),
  });
  expect(
    (await s.post('/panel/reply', { id: r!.id, option: 'discount' })).status,
  ).toBe(200);
  expect((await s.state()).replies[0]!.chosen).toBe('discount');
  expect(
    (await s.post('/panel/reply', { id: r!.id, option: 'nope' })).status,
  ).toBe(400);
});

test('paying, choosing and breaking things', async () => {
  const s = await up();
  expect((await s.post('/panel/pay', { id: 'rates-q3' })).status).toBe(200);
  expect((await s.state()).bills).toEqual([]);
  expect((await s.post('/panel/pay', { id: 'rates-q3' })).status).toBe(400);
  expect(
    (
      await s.post('/panel/setting', {
        story: 'trial',
        id: 'outcome',
        option: 'silent',
      })
    ).status,
  ).toBe(200);
  expect(
    (await s.post('/panel/fault', { name: 'mailDown', on: true })).status,
  ).toBe(200);
  expect((await s.state()).faults).toEqual(['mailDown']);
  expect(
    (await s.post('/panel/fault', { name: 'explode', on: true })).status,
  ).toBe(400);
});

test('add accepts an email with a PDF, a payment and a document', async () => {
  const s = await up();
  const pdf = Buffer.from('%PDF-1.4 hi').toString('base64');
  await s.post('/panel/add', {
    type: 'mail',
    from: 'Ada <ada@a.example>',
    subject: 'Hello',
    text: 'Hi',
    pdf: { filename: 'a.pdf', base64: pdf },
  });
  const m = s.world.mails().at(-1)!;
  expect([
    m.from,
    m.subject,
    m.attachments[0]!.filename,
    Buffer.from(m.attachments[0]!.bytes).toString(),
  ]).toEqual(['Ada <ada@a.example>', 'Hello', 'a.pdf', '%PDF-1.4 hi']);
  await s.post('/panel/add', {
    type: 'payment',
    description: 'Mystery Co',
    cents: -4200,
  });
  expect(s.world.txns().at(-1)).toMatchObject({
    description: 'Mystery Co',
    cents: -4200,
    status: 'HELD',
  });
  await s.post('/panel/add', {
    type: 'document',
    filename: '../../x.pdf',
    base64: pdf,
  });
  expect(s.world.documents.at(-1)).toMatchObject({ filename: 'x.pdf' });
});

test.each([
  { type: 'mail', from: '', subject: 'x', text: 'x' },
  { type: 'payment', description: 'x', cents: 1.5 },
  { type: 'payment', description: '', cents: 1 },
  { type: 'document', filename: '', base64: 'x' },
  { type: 'what' },
])('add refuses %j', async (body) => {
  const s = await up();
  expect((await s.post('/panel/add', body)).status).toBe(400);
});

test('two identical additions are two things', async () => {
  const s = await up();
  for (let i = 0; i < 2; i++)
    await s.post('/panel/add', {
      type: 'payment',
      description: 'Cafe',
      cents: -500,
    });
  expect(s.world.txns().filter((t) => t.description === 'Cafe')).toHaveLength(
    2,
  );
});

test('adding something moves the clock a moment, so a paused app looks', async () => {
  const s = await up();
  await s.post('/panel/add', {
    type: 'payment',
    description: 'Cafe',
    cents: -500,
  });
  expect(s.clock.now()).toBe(START + 1_000);
  s.clock.mode = 'live';
  await s.post('/panel/add', {
    type: 'payment',
    description: 'Cafe',
    cents: -500,
  });
  expect(s.clock.now()).toBe(START + 62_000);
});

test('pressing a button on a company page moves the clock a moment too', async () => {
  const s = await up();
  const v = /value="(\d+)"/.exec(
    await (await fetch(`${s.base}/pages/trailping`)).text(),
  )![1]!;
  await fetch(`${s.base}/pages/trailping/pause`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: `formVersion=${v}`,
  });
  expect(s.clock.now()).toBe(START + 1_000);
});

test('the panel page is there', async () => {
  const s = await up();
  const r = await fetch(`${s.base}/panel`);
  expect([r.status, r.headers.get('content-type')]).toEqual([
    200,
    expect.stringContaining('text/html'),
  ]);
});

test.each([
  ['a foreign origin', { origin: 'https://evil.example' }],
  ['a foreign host', { host: 'evil.example' }],
  ['no origin of its own', { origin: 'null' }],
])('refuses %s', async (_name, headers) => {
  const s = await up();
  const status = await new Promise<number>((resolve, reject) => {
    const r = request(`${s.base}/panel/state`, { headers }, (res) => {
      res.resume();
      resolve(res.statusCode!);
    });
    r.on('error', reject);
    r.end();
  });
  expect(status).toBe(403);
});
