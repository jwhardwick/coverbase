import { expect, test } from 'vitest';
import { later as event, mail, START } from '../../simulator/test/helpers.ts';
import { BankConnector } from '../src/core/connectors/bank.ts';
import { MailConnector } from '../src/core/connectors/mail.ts';
import { Finder } from '../src/core/loop/finder.ts';
import { Notifier } from '../src/core/notify.ts';
import { Queue, type Reader } from '../src/core/queue.ts';
import { Sync } from '../src/core/sync.ts';
import { later, setup } from './kit.ts';

const MIN = 60_000;
async function up(
  over = {},
  reader: Reader = {
    read: async () => ({
      kind: 'other',
      deadline: null,
      needsUser: false,
      fields: {},
    }),
  },
) {
  const k = await setup(over);
  const queue = new Queue(k.store, reader, k.appClock, { parallel: 2 });
  const connectors = [
    new MailConnector(k.config, k.store, k.appClock),
    new BankConnector(k.config, k.store, k.appClock),
  ] as const;
  const shown: string[] = [];
  const finder = new Finder({
    store: k.store,
    clock: k.appClock,
    mail: connectors[0],
    chat: async () => ({
      role: 'assistant',
      content: null,
      tool_calls: [
        {
          id: 'c',
          function: { name: 'verdict', arguments: '{"recurring":false}' },
        },
      ],
    }),
    onFound: () => {},
  });
  const sync = new Sync({
    clock: k.appClock,
    store: k.store,
    queue,
    finder,
    mail: connectors[0],
    bank: connectors[1],
    notifier: new Notifier((n) => shown.push(n.body)),
  });
  later(async () => {
    await sync.stop();
    await queue.stop();
  });
  const count = (re: RegExp) =>
    k.door.requests.filter((r) => re.test(r)).length;
  const mails = () => count(/\/mail\/(history|messages\?)/);
  const banks = () => count(/\/bank\/transactions\?/);
  return { ...k, sync, queue, shown, mails, banks };
}
const quiet = () => new Promise((r) => setTimeout(r, 80));

test('mail is checked every 2 minutes and the bank every 5', async () => {
  const k = await up();
  k.sync.start();
  await expect.poll(() => k.clock.lastCaughtUp).toBe(START);
  k.door.requests.length = 0;
  for (let s = 30; s <= 300; s += 30) {
    await k.pass(START + s * 1000);
    await quiet();
  }
  expect([k.mails(), k.banks()]).toEqual([2, 1]);
});

test('both are checked at once after a jump', async () => {
  const k = await up();
  k.sync.start();
  await expect.poll(() => k.clock.lastCaughtUp).toBe(START);
  k.door.requests.length = 0;
  await k.skip(START + 10 * MIN);
  await expect.poll(() => [k.mails(), k.banks()]).toEqual([1, 1]);
  await expect.poll(() => k.clock.lastCaughtUp).toBe(START + 10 * MIN);
});

test('caught-up waits for reading to finish', async () => {
  let finish = () => {};
  const k = await up(
    {
      scheduled: [
        event('n', START + MIN * 5, {
          kind: 'mail',
          mail: mail('n', START + MIN * 5, { subject: 'Your bill' }),
        }),
      ],
    },
    {
      read: () =>
        new Promise((r) => {
          finish = () =>
            r({ kind: 'other', deadline: null, needsUser: false, fields: {} });
        }),
    },
  );
  k.sync.start();
  await expect.poll(() => k.clock.lastCaughtUp).toBe(START);
  await k.skip(START + MIN * 5);
  await expect.poll(() => k.store.byState('reading').length).toBe(1);
  await quiet();
  expect(k.clock.lastCaughtUp).toBe(START);
  finish();
  await expect.poll(() => k.clock.lastCaughtUp).toBe(START + MIN * 5);
});

test('a failing connector holds caught-up back until it recovers', async () => {
  const k = await up();
  k.sync.start();
  await expect.poll(() => k.clock.lastCaughtUp).toBe(START);
  k.door.handle = (req, res) => {
    if (!req.url!.startsWith('/bank')) return false;
    res.writeHead(503).end();
    return true;
  };
  await k.skip(START + 10 * MIN);
  await quiet();
  expect(k.clock.lastCaughtUp).toBe(START);
  k.door.handle = null;
  await k.sync.now();
  await expect.poll(() => k.clock.lastCaughtUp).toBe(START + 10 * MIN);
});

test('time that moves during a check is checked too before caught-up is reported for it', async () => {
  const k = await up();
  k.sync.start();
  await expect.poll(() => k.clock.lastCaughtUp).toBe(START);
  for (let i = 1; i <= 5; i++) await k.skip(START + i * 10 * MIN);
  await expect.poll(() => k.clock.lastCaughtUp).toBe(START + 50 * MIN);
});

test('opening a link leads to a check', async () => {
  const k = await up();
  k.sync.start();
  await expect.poll(() => k.clock.lastCaughtUp).toBe(START);
  k.door.requests.length = 0;
  k.sync.linkOpened();
  await expect.poll(() => [k.mails(), k.banks()]).toEqual([1, 1]);
});

test('a big arrival is one notification', async () => {
  const k = await up({
    scheduled: Array.from({ length: 60 }, (_, i) =>
      event(`n${i}`, START + 5 * MIN + i, {
        kind: 'mail',
        mail: mail(`n${i}`, START + 5 * MIN + i),
      }),
    ),
  });
  k.sync.start();
  await expect.poll(() => k.clock.lastCaughtUp).toBe(START);
  await k.skip(START + 10 * MIN);
  await expect.poll(() => k.clock.lastCaughtUp).toBe(START + 10 * MIN);
  expect(k.shown).toEqual(["60 new items. I'll tell you what needs you."]);
});

test('the very first sync does not announce old mail', async () => {
  const k = await up({
    history: Array.from({ length: 60 }, (_, i) => ({
      kind: 'mail',
      mail: mail(`h${i}`, START - i - 1),
    })),
  });
  k.sync.start();
  await expect.poll(() => k.clock.lastCaughtUp).toBe(START);
  expect(k.shown).toEqual([]);
});

test('during an outage only one retry is ever waiting', async () => {
  const k = await up();
  k.sync.start();
  await expect.poll(() => k.clock.lastCaughtUp).toBe(START);
  k.door.handle = (_req, res) => {
    res.writeHead(503).end();
    return true;
  };
  let waiting = 0;
  const delay = k.appClock.delay.bind(k.appClock);
  k.appClock.delay = (ms) => {
    waiting++;
    return delay(ms);
  };
  for (let i = 0; i < 10; i++) await k.sync.now();
  expect(waiting).toBe(2);
});
