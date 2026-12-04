import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { createClock } from '../apps/desktop/src/core/clock.ts';
import type { Config } from '../apps/desktop/src/core/config.ts';
import { createHost } from '../apps/desktop/src/core/host.ts';
import {
  ModelUnreachable,
  type Reader,
} from '../apps/desktop/src/core/queue.ts';
import { agent } from '../apps/desktop/test/kit.ts';
import { fullSeed } from '../apps/simulator/src/fullSeed.ts';
import { buildServer } from '../apps/simulator/src/server.ts';
import { createSession } from '../apps/simulator/src/session.ts';
import { createEngine } from '../apps/simulator/src/stories/engine.ts';
import { stories } from '../apps/simulator/src/stories/index.ts';
import { sydney } from '../apps/simulator/src/time.ts';
import { World } from '../apps/simulator/src/world.ts';
import { findGuardBreaks } from '../scripts/check-guards.ts';
import { findPrivateTerms } from '../scripts/check-private.ts';

const closing: (() => unknown)[] = [];
afterEach(async () => {
  for (const c of closing.splice(0).reverse()) await c();
});

const STORY =
  /@(tallowwood|notices\.northbank|marlo|trailping|fernlink|quillon|framewell|brightgrid|kelpie)\.example/;
const BILLS = /invoice|bill|renewal|rates|trial|receipt|payment/i;
const reads: Reader = {
  read: async (i) => ({
    kind: BILLS.test(i.title) && STORY.test(i.from ?? '') ? 'bill' : 'other',
    deadline: null,
    needsUser: false,
    fields: {},
  }),
};

async function startBoth(reader: Reader | null = reads, modelUrl?: string) {
  const dir = mkdtempSync(join(tmpdir(), 'accept-'));
  closing.push(() => rmSync(dir, { recursive: true, force: true }));
  const session = createSession({
    preparedDir: join(dir, 'prepared'),
    documentsDir: join(dir, 'documents'),
  });
  const server = buildServer({
    world: session.world,
    clock: session.clock,
    stories: session.stories,
    session,
    slowMs: 50,
  });
  const base = await server.listen({ port: 0, host: '127.0.0.1' });
  closing.push(() => server.close());
  const config: Config = {
    mailUrl: `${base}/mail`,
    bankUrl: `${base}/bank`,
    clockUrl: `${base}/clock`,
    linkMapUrl: `${base}/links`,
    documentsDir: join(dir, 'documents'),
    modelUrl: modelUrl ?? base,
    apiKey: '',
    dataDir: join(dir, 'app'),
  };
  const clock = createClock(config, { retryMs: 20 });
  closing.push(() => clock.close());
  const shown: string[] = [];
  const order: string[] = [];
  const launch = () => {
    const host = createHost(config, {
      clock,
      reader: reader
        ? {
            ...(reader.skim ? { skim: reader.skim } : {}),
            read: (i, s) => {
              order.push(i.externalId);
              return reader.read(i, s);
            },
          }
        : undefined,
      chat: agent,
      notify: (n) => shown.push(n.body),
    });
    closing.push(() => host.stop());
    return host;
  };
  const post = async (path: string, body: object) => {
    const r = await fetch(base + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`);
  };
  const press = async (company: string, button: string) => {
    const page = await (await fetch(`${base}/pages/${company}`)).text();
    const formVersion = /name="formVersion" value="(\d+)"/.exec(page)![1]!;
    const r = await fetch(`${base}/pages/${company}/${button}`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: `formVersion=${formVersion}`,
    });
    if (!r.ok) throw new Error(`${company}/${button}: ${r.status}`);
  };
  const caughtUp = () =>
    expect
      .poll(() => session.clock.lastCaughtUp === session.clock.now(), {
        timeout: 60_000,
        interval: 25,
      })
      .toBe(true);
  const skip = async (date: string, time?: string) => {
    session.clock.skip(sydney(date, time));
    await caughtUp();
  };
  const host = launch();
  await host.start();
  return {
    session,
    host,
    launch,
    post,
    press,
    skip,
    caughtUp,
    shown,
    order,
    base,
    config,
  };
}
const billed = (m: { from: string; subject: string }) =>
  STORY.test(m.from) && BILLS.test(m.subject);
const sameView = (w: World) => JSON.stringify([w.mails(), w.txns()]);

test('1. the same actions give exactly the same mail and bank data', () => {
  const a = new World(fullSeed(), createEngine(stories));
  a.apply({ type: 'advance', at: a.now, to: sydney('2026-02-10') });
  a.apply({ type: 'payBill', at: a.now, billId: 'rates-q3' });
  a.apply({ type: 'advance', at: a.now, to: sydney('2026-04-12') });
  const b = World.replay(
    fullSeed(),
    structuredClone(a.actions),
    createEngine(stories),
  );
  expect(sameView(b) === sameView(a)).toBe(true);
});

test('2. with everything going wrong at once, the app still ends with every bill and every payment the world holds', async () => {
  const k = await startBoth();
  await k.caughtUp();
  for (const name of ['duplicates', 'lateMail', 'newIdOnSettle', 'bankSlow'])
    await k.post('/panel/fault', { name, on: true });
  await k.skip('2026-02-12');
  await k.post('/panel/fault', { name: 'mailDown', on: true });
  k.session.clock.skip(sydney('2026-03-20'));
  await expect
    .poll(() => k.host.app()!.mail.status().failing, { timeout: 5_000 })
    .toBe(true);
  for (const name of ['mailDown', 'lateMail', 'duplicates', 'bankSlow'])
    await k.post('/panel/fault', { name, on: false });
  await k.skip('2026-03-28');
  const store = k.host.app()!.store;
  const arrived = k.session
    .world()
    .mails()
    .filter((m) => m.at > sydney('2026-02-02'));
  expect(
    arrived
      .filter((m) => billed(m) && !store.has(`mail:${m.id}`))
      .map((m) => m.subject),
  ).toEqual([]);
  const open = store
    .payments()
    .filter((p) => p.status !== 'withdrawn')
    .map((p) => [p.id, p.status, p.cents])
    .sort();
  expect(open).toEqual(
    k.session
      .world()
      .txns()
      .map((t) => [t.id, t.status.toLowerCase(), t.cents])
      .sort(),
  );
}, 120_000);

test('3. skip to 12 April: no bill lost, nothing read twice, one summary, stories read first', async () => {
  const k = await startBoth();
  await k.caughtUp();
  k.order.length = 0;
  k.shown.length = 0;
  const from = k.session.world().mails().length;
  await k.skip('2026-04-12', '23:00');
  const arrived = k.session.world().mails().slice(from);
  expect(arrived.length).toBeGreaterThan(1_000);
  expect(new Set(k.order).size).toBe(k.order.length);
  expect(
    arrived
      .filter((m) => billed(m) && !k.order.includes(m.id))
      .map((m) => m.subject),
  ).toEqual([]);
  expect(k.order.length).toBeLessThan(arrived.length / 5);
  expect(
    k.shown.filter((t) => t.includes('new items')).length,
  ).toBeLessThanOrEqual(1);
  const story = arrived.filter((m) => STORY.test(m.from));
  const last = story
    .map((m) => [k.order.indexOf(m.id), m.subject] as const)
    .sort((a, b) => b[0] - a[0])[0]!;
  expect(last[0], last[1]).toBeLessThan(200);
}, 120_000);

test('3. with the model down every bill is still fetched, and the app stays usable', async () => {
  const k = await startBoth({
    read: async () => {
      throw new ModelUnreachable('down');
    },
  });
  k.session.clock.skip(sydney('2026-04-12', '23:00'));
  const recent = () =>
    k.session
      .world()
      .mails()
      .filter((m) => m.at > sydney('2026-02-27') && billed(m));
  await expect
    .poll(
      () =>
        recent()
          .filter((m) => !k.host.app()!.store.has(`mail:${m.id}`))
          .map((m) => m.subject),
      { timeout: 60_000 },
    )
    .toEqual([]);
  const app = k.host.app()!;
  await expect
    .poll(() => app.view())
    .toMatchObject({ modelReachable: false, connected: true });
  expect(app.store.any('needs_look')).toBe(false);
  expect(await app.queue.urgent(async () => 'answered')).toBe('answered');
  expect(await app.link('https://account.trailping.example/devices')).toContain(
    '/pages/trailping/devices',
  );
}, 120_000);

test('4. quitting in the middle of the backlog and starting again resumes', async () => {
  let left = Infinity;
  const k = await startBoth({
    read: async (i, s) => {
      if (left-- <= 0) await new Promise(() => {});
      return reads.read(i, s);
    },
  });
  await k.caughtUp();
  k.order.length = 0;
  left = 5;
  k.session.clock.skip(sydney('2026-03-20'));
  const reading = () => k.host.app()!.store.byState('reading').length;
  await expect
    .poll(() => k.order.length > 5 && reading() === k.order.length - 5, {
      timeout: 30_000,
    })
    .toBe(true);
  await new Promise((r) => setTimeout(r, 500));
  const begun = new Set(k.order);
  await k.host.stop();
  left = Infinity;
  const again = k.launch();
  await again.start();
  await k.caughtUp();
  const arrived = k.session
    .world()
    .mails()
    .filter((m) => m.at > sydney('2026-02-02') && m.at <= sydney('2026-03-20'));
  expect(
    arrived
      .filter((m) => billed(m) && !k.order.includes(m.id))
      .map((m) => m.subject),
  ).toEqual([]);
  const twice = k.order.filter((id, i) => k.order.indexOf(id) !== i);
  expect(twice.length).toBeGreaterThan(0);
  expect(twice.filter((id) => !begun.has(id))).toEqual([]);
}, 120_000);

test('5. branches are reached from the panel, the pages and sent mail, and the charges follow', async () => {
  const k = await startBoth();
  await k.caughtUp();
  const send = (to: string, text: string) =>
    k.host
      .app()!
      .mail.send({ clientId: `${to}:${text}`, to, subject: 'Hello', text });
  const choose = async (option: string) => {
    const { replies } = (await (
      await fetch(`${k.base}/panel/state`)
    ).json()) as { replies: { id: string }[] };
    await k.post('/panel/reply', { id: replies[0]!.id, option });
  };
  await k.post('/panel/pay', { id: 'rates-q3' });
  await k.press('trailping', 'pause');
  await k.skip('2026-02-25', '10:00');
  await send('help@fernlink.example', 'Can you match $65?');
  await choose('discount');
  await k.skip('2026-03-06', '10:00');
  await k.press('framewell', 'cancel');
  await k.post('/panel/setting', {
    story: 'trial',
    id: 'outcome',
    option: 'charged',
  });
  await k.press('marlo', 'cancel');
  await send(
    'service@tallowwood.example',
    'Robin Ellery, TW-4471902. Could you match $440?',
  );
  await choose('offer');
  await k.press('tallowwood', 'card');
  await k.skip('2026-04-10', '10:00');
  const charged = (name: string) =>
    k.host
      .app()!
      .store.payments()
      .filter(
        (p) => p.description === name && p.createdAt > sydney('2026-02-02'),
      )
      .map((p) => p.cents)
      .sort((a, b) => a - b);
  expect({
    rates: charged('Northbank City Council'),
    tracker: charged('TrailPing'),
    internet: charged('Fernlink'),
    tool: charged('Framewell'),
    trial: charged('Marlo Office'),
    insurance: charged('Tallowwood Insurance'),
    quillon: charged('Quillon AI'),
  }).toEqual({
    rates: [-32840],
    tracker: [-500, -500],
    internet: [-7400, -7400],
    tool: [-3142],
    trial: [-16900],
    insurance: [-45100],
    quillon: [],
  });
}, 120_000);

test('6. play never passes a step before the app has caught up', async () => {
  const k = await startBoth();
  await k.caughtUp();
  const ahead: number[] = [];
  let last = k.session.clock.now();
  k.session.clock.on((s) => {
    if (s.now > last && k.session.clock.lastCaughtUp! < last) ahead.push(s.now);
    last = s.now;
  });
  k.session.clock.stopAtMoments = false;
  k.session.clock.play();
  await expect
    .poll(() => k.session.clock.now() > sydney('2026-02-06'), {
      timeout: 60_000,
    })
    .toBe(true);
  k.session.clock.pause();
  expect(ahead).toEqual([]);
}, 120_000);

test('7. a deadline that passes during a skip is reported as missed', async () => {
  const k = await startBoth({
    read: async (i) =>
      i.title.includes('free trial of Marlo')
        ? {
            kind: 'trial',
            deadline: sydney('2026-03-20', '23:59'),
            needsUser: true,
            fields: {},
          }
        : { kind: 'other', deadline: null, needsUser: false, fields: {} },
  });
  await k.caughtUp();
  await k.skip('2026-04-01');
  const trial = k.host.app()!.store.byState('waiting_user')[0]!;
  expect([trial.title, trial.late]).toEqual([
    expect.stringContaining('Marlo'),
    true,
  ]);
}, 120_000);

test('8. the guards hold and the private-term search runs over the whole repo', async () => {
  expect(findGuardBreaks(resolve('apps/desktop/src'))).toEqual([]);
  expect(
    await findPrivateTerms(resolve('.'), [
      'a term that is nowhere'.split('').reverse().join(''),
    ]),
  ).toEqual([]);
});

test('8. nothing the app stores or sends gives the world away', async () => {
  const k = await startBoth();
  await k.skip('2026-04-12', '23:00');
  const app = k.host.app()!;
  const stored = JSON.stringify([
    app.store.recent(5_000),
    app.store.payments(),
  ]);
  expect(
    stored.match(
      /simulat\w*|127\.0\.0\.1|localhost|\bfake\b|\bmock\b|\bdemo\b/i,
    ),
  ).toBeNull();
}, 120_000);

test('a mail outage in the middle of a backlog loses nothing, with the real reader', async () => {
  const model = createServer((req, res) => {
    req.resume();
    req.on('end', () =>
      setTimeout(() => {
        const content = JSON.stringify({
          kind: 'other',
          company: null,
          amount: null,
          due_date: null,
          needs_decision: false,
          readable: true,
          summary: '',
        });
        res
          .writeHead(200, { 'content-type': 'application/json' })
          .end(JSON.stringify({ choices: [{ message: { content } }] }));
      }, 20),
    );
  });
  await new Promise<void>((r) => model.listen(0, '127.0.0.1', r));
  closing.push(
    () =>
      new Promise((r) => {
        model.closeAllConnections();
        model.close(r);
      }),
  );
  const k = await startBoth(
    null,
    `http://127.0.0.1:${(model.address() as { port: number }).port}`,
  );
  await k.caughtUp();
  k.session.clock.skip(sydney('2026-03-10'));
  await expect
    .poll(() => k.host.app()!.store.byState('queued', 'unskimmed').length, {
      timeout: 20_000,
      interval: 5,
    })
    .toBeGreaterThan(3);
  await k.post('/panel/fault', { name: 'mailDown', on: true });
  await new Promise((r) => setTimeout(r, 1_500));
  expect(k.host.app()!.store.byState('needs_look').length).toBeLessThan(3);
  await k.post('/panel/fault', { name: 'mailDown', on: false });
  await k.caughtUp();
  expect(k.host.app()!.store.byState('needs_look').length).toBeLessThan(3);
}, 120_000);

test('3. with a skim, every email listed is either read or kept as skipped, and bills are always read', async () => {
  const skimmed: number[] = [];
  const k = await startBoth({
    ...reads,
    skim: async (items) => {
      skimmed.push(items.length);
      return new Set();
    },
  });
  await k.caughtUp();
  k.order.length = 0;
  const from = k.session.world().mails().length;
  await k.skip('2026-04-12', '23:00');
  const arrived = k.session.world().mails().slice(from);
  const store = k.host.app()!.store;
  const states = arrived.map((m) => store.get(`mail:${m.id}`)?.state);
  expect(
    states.every((s) => s === undefined || s === 'read' || s === 'skipped'),
  ).toBe(true);
  expect(
    arrived
      .filter(
        (m) =>
          /invoice|bill|renewal|rates notice|payment/i.test(m.subject) &&
          STORY.test(m.from) &&
          store.get(`mail:${m.id}`)?.state !== 'read',
      )
      .map((m) => m.subject),
  ).toEqual([]);
  expect(Math.max(0, ...skimmed)).toBeLessThanOrEqual(10);
  expect(k.order.length).toBeLessThan(arrived.length / 5);
}, 120_000);
