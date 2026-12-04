import { expect, test } from 'vitest';
import { later as event, START, txn } from '../../simulator/test/helpers.ts';
import { BankConnector } from '../src/core/connectors/bank.ts';
import { setup } from './kit.ts';

const DAY = 24 * 3600_000;
const held = { status: 'HELD' as const, settledAt: null };
const past = (id: string, days: number, over = {}) => ({
  kind: 'txn' as const,
  txn: txn(id, START - days * DAY, over),
});
const at = (id: string, days: number, effect: Parameters<typeof event>[2]) =>
  event(id, START + days * DAY, effect);
async function up(over = {}) {
  const k = await setup(over);
  const bank = new BankConnector(k.config, k.store, k.appClock);
  const get = (id: string) => bank.payments().find((p) => p.id === id);
  const to = async (days: number) => {
    await k.skip(START + days * DAY);
    await bank.sync();
  };
  return { ...k, bank, get, to };
}

test('the first sync takes the whole history', async () => {
  const k = await up({
    history: Array.from({ length: 230 }, (_, i) => past(`t${i}`, 1 + i * 3)),
  });
  await k.bank.sync();
  expect([k.bank.payments().length, k.bank.status()]).toEqual([
    230,
    { lastChecked: START, failing: false },
  ]);
});

test('a payment carries what the bank says', async () => {
  const k = await up({
    history: [
      past('t', 1, {
        cents: -3110,
        hold: { cents: -3000 },
        description: 'Framewell',
      }),
    ],
  });
  await k.bank.sync();
  expect(k.get('t')).toEqual({
    id: 't',
    status: 'settled',
    cents: -3110,
    heldCents: -3000,
    description: 'Framewell',
    createdAt: START - DAY,
    settledAt: START - DAY,
    replacedBy: null,
    cardSuffix: '8820',
    foreign: null,
  });
});

test('a held payment that settles at another amount updates in place', async () => {
  const k = await up({
    history: [past('t', 1, { ...held, cents: -3000 })],
    scheduled: [at('s', 1, { kind: 'settle', txnId: 't', cents: -3110 })],
  });
  await k.bank.sync();
  expect(k.get('t')).toMatchObject({
    status: 'held',
    cents: -3000,
    heldCents: null,
  });
  await k.to(2);
  expect(k.bank.payments()).toHaveLength(1);
  expect(k.get('t')).toMatchObject({
    status: 'settled',
    cents: -3110,
    heldCents: -3000,
    settledAt: START + DAY,
  });
});

test('a payment held for longer than 14 days is still followed', async () => {
  const k = await up({
    history: [past('t', 1, held)],
    scheduled: [at('s', 40, { kind: 'settle', txnId: 't', cents: -1200 })],
  });
  await k.bank.sync();
  await k.to(30);
  expect(k.get('t')?.status).toBe('held');
  await k.to(41);
  expect(k.get('t')?.status).toBe('settled');
});

test('payments made while the app was closed for six weeks are all found', async () => {
  const k = await up({
    scheduled: Array.from({ length: 42 }, (_, i) =>
      at(`n${i}`, i, { kind: 'txn', txn: txn(`n${i}`, START + i * DAY) }),
    ),
  });
  await k.bank.sync();
  await k.to(42);
  expect(k.bank.payments()).toHaveLength(42);
});

test('a held payment that vanishes is withdrawn', async () => {
  const k = await up({
    history: [past('t', 1, held)],
    scheduled: [at('r', 1, { kind: 'removeTxn', txnId: 't' })],
  });
  await k.bank.sync();
  await k.to(2);
  expect(k.get('t')).toMatchObject({ status: 'withdrawn', replacedBy: null });
});

const swap = (over: object = {}, days = 1) => [
  at('r', days, { kind: 'removeTxn', txnId: 't' }),
  at('n', days + 0.1, {
    kind: 'txn',
    txn: txn('t2', START + (days + 0.1) * DAY, { cents: -1290, ...over }),
  }),
];

test('a replacement with the same merchant and nearly the same amount is linked', async () => {
  const k = await up({ history: [past('t', 1, held)], scheduled: swap() });
  await k.bank.sync();
  await k.to(2);
  expect(k.get('t')).toMatchObject({ status: 'withdrawn', replacedBy: 't2' });
});

test('a replacement that turns up in a later check is linked', async () => {
  const k = await up({ history: [past('t', 1, held)], scheduled: swap() });
  await k.bank.sync();
  await k.to(1.05);
  expect(k.get('t')).toMatchObject({ status: 'withdrawn', replacedBy: null });
  await k.to(2);
  expect(k.get('t')?.replacedBy).toBe('t2');
});

test.each([
  ['another merchant', { description: 'Cafe' }, 1],
  ['an amount over 10% away', { cents: -1330 }, 1],
  ['more than five days later', {}, 5],
])('not linked: %s', async (_name, over, days) => {
  const k = await up({
    history: [past('t', 1, held)],
    scheduled: swap(over, days),
  });
  await k.bank.sync();
  await k.to(days + 1);
  expect(k.get('t')).toMatchObject({ status: 'withdrawn', replacedBy: null });
});

test('a payment known before the hold vanished is not its replacement', async () => {
  const k = await up({
    history: [past('t', 1, held), past('weekly', 3)],
    scheduled: [at('r', 1, { kind: 'removeTxn', txnId: 't' })],
  });
  await k.bank.sync();
  await k.to(2);
  expect(k.get('t')?.replacedBy).toBeNull();
});

test('two possible replacements link to neither', async () => {
  const k = await up({
    history: [past('t', 1, held)],
    scheduled: [
      ...swap(),
      at('n2', 1.2, { kind: 'txn', txn: txn('t3', START + 1.2 * DAY) }),
    ],
  });
  await k.bank.sync();
  await k.to(2);
  expect(k.get('t')?.replacedBy).toBeNull();
});

test('settling under a new id in one go is linked', async () => {
  const k = await up({
    history: [past('t', 1, held)],
    scheduled: [
      at('s', 1, { kind: 'settle', txnId: 't', cents: -1200, newId: 't2' }),
    ],
  });
  await k.bank.sync();
  await k.to(2);
  expect([k.get('t')?.replacedBy, k.get('t2')?.status]).toEqual([
    't2',
    'settled',
  ]);
});

test('when the bank is busy it waits, then carries on from the same page', async () => {
  const k = await up({
    history: Array.from({ length: 150 }, (_, i) => past(`t${i}`, 1 + i)),
  });
  let refusals = 0;
  k.door.handle = (req, res) => {
    if (req.url!.includes('page%5Bafter%5D') && refusals++ < 2) {
      res.writeHead(429).end();
      return true;
    }
    return false;
  };
  await k.bank.sync();
  expect(k.bank.payments()).toHaveLength(150);
  expect(
    new Set(k.door.requests.filter((r) => r.includes('/transactions?'))).size,
  ).toBe(2);
});

test('an outage is remembered and nothing is withdrawn because of it', async () => {
  const k = await up({ history: [past('t', 1, held)] });
  await k.bank.sync();
  k.door.handle = (_req, res) => {
    res.writeHead(503).end();
    return true;
  };
  await k.to(20);
  expect([k.bank.status(), k.get('t')?.status]).toEqual([
    { lastChecked: START, failing: true },
    'held',
  ]);
  k.door.handle = null;
  await k.bank.sync();
  expect(k.bank.status()).toEqual({
    lastChecked: START + 20 * DAY,
    failing: false,
  });
});

test('a first sync cut short picks up where it stopped', async () => {
  const k = await up({
    history: Array.from({ length: 250 }, (_, i) => past(`t${i}`, 1 + i)),
  });
  let pages = 0;
  k.door.handle = (req, res) => {
    if (req.url!.includes('/transactions?') && ++pages === 3) {
      res.destroy();
      return true;
    }
    return false;
  };
  await k.bank.sync();
  expect(k.bank.payments()).toHaveLength(200);
  k.door.handle = null;
  await new BankConnector(k.config, k.store, k.appClock).sync();
  expect([
    k.bank.payments().length,
    k.door.requests.filter((r) => r.includes('/transactions?')).length,
  ]).toEqual([250, 4]);
});

test('payments made while a first sync was cut short are not lost', async () => {
  const k = await up({
    history: Array.from({ length: 250 }, (_, i) => past(`t${i}`, 1 + i)),
    scheduled: Array.from({ length: 50 }, (_, i) =>
      at(`n${i}`, i + 0.5, {
        kind: 'txn',
        txn: txn(`n${i}`, START + (i + 0.5) * DAY),
      }),
    ),
  });
  let pages = 0;
  k.door.handle = (req, res) => {
    if (req.url!.includes('/transactions?') && ++pages === 3) {
      res.destroy();
      return true;
    }
    return false;
  };
  await k.bank.sync();
  k.door.handle = null;
  await k.to(54);
  await k.bank.sync();
  expect(k.bank.payments()).toHaveLength(300);
});

test('a payment in another currency keeps what was charged there', async () => {
  const k = await up({
    history: [
      past('t', 1, {
        cents: -3142,
        foreign: { currency: 'USD', cents: -2000 },
      }),
      past('u', 2),
    ],
  });
  await k.bank.sync();
  expect([k.get('t')?.foreign, k.get('u')?.foreign]).toEqual([
    { currency: 'USD', cents: -2000 },
    null,
  ]);
});
