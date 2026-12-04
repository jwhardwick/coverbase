import { afterEach, expect, test } from 'vitest';
import type { Seed } from '../src/world.ts';
import { later, START, seed, txn } from './helpers.ts';
import { serve } from './serve.ts';

const HOUR = 3600_000;
const open: { close(): Promise<unknown> }[] = [];
afterEach(async () => {
  for (const s of open.splice(0)) await s.close();
});
type TxnPage = { data: { id: string }[]; links: { next: string | null } };
type TxnDoc = {
  data: { attributes: { status: string; amount: { value: string } } };
};
type AccountsDoc = {
  data: { attributes: { balance: { valueInBaseUnits: number } } }[];
};

async function up(over: Partial<Seed>) {
  const s = await serve(seed(over));
  open.push(s);
  const list = async (q = '') =>
    (await s.get<TxnPage>(`/bank/transactions${q}`)).body;
  return { ...s, list };
}
const nextPage = async (url: string | null) =>
  (await (await fetch(url!)).json()) as TxnPage;
const past = (n: number, over = {}) => ({
  kind: 'txn' as const,
  txn: txn(`t${n}`, START - n * HOUR, over),
});
const ids = (body: { data: { id: string }[] }) => body.data.map((d) => d.id);

test('pages come newest first, at most 100, ending with no next link', async () => {
  const s = await up({
    history: Array.from({ length: 150 }, (_, i) => past(i + 1)),
  });
  const a = await s.list('?page[size]=500');
  expect([a.data.length, a.data[0]!.id]).toEqual([100, 't1']);
  const b = await nextPage(a.links.next);
  expect([b.data.length, b.data.at(-1)!.id, b.links.next]).toEqual([
    50,
    't150',
    null,
  ]);
});

test('a payment arriving between pages does not shift them', async () => {
  const s = await up({
    history: Array.from({ length: 4 }, (_, i) => past(i + 1)),
    scheduled: [
      later('n', START + 1, { kind: 'txn', txn: txn('new', START + 1) }),
    ],
  });
  const a = await s.list('?page[size]=2');
  s.clock.skip(START + 1);
  expect(ids(await nextPage(a.links.next))).toEqual(['t3', 't4']);
});

test('since, until and status narrow the list together, and carry into the next page', async () => {
  const s = await up({
    history: [
      past(1, { status: 'HELD', settledAt: null }),
      past(2),
      past(3, { status: 'HELD', settledAt: null }),
      past(4, { status: 'HELD', settledAt: null }),
      past(9, { status: 'HELD', settledAt: null }),
    ],
  });
  const since = new Date(START - 5 * HOUR).toISOString();
  const until = new Date(START - 2 * HOUR).toISOString();
  const a = await s.list(
    `?filter[since]=${since}&filter[until]=${until}&filter[status]=HELD&page[size]=1`,
  );
  expect(ids(a)).toEqual(['t3']);
  expect(ids(await nextPage(a.links.next))).toEqual(['t4']);
  expect(
    (await s.get('/bank/transactions?filter[since]=yesterday')).status,
  ).toBe(400);
});

test('a payment has the fields Up gives', async () => {
  const s = await up({
    history: [
      past(1, {
        cents: -3110,
        hold: { cents: -3000 },
        foreign: { currency: 'USD', cents: -2000 },
        description: 'Framewell',
      }),
    ],
  });
  const { status, body } = await s.get<TxnDoc>('/bank/transactions/t1');
  expect(status).toBe(200);
  expect(body.data).toMatchObject({
    type: 'transactions',
    id: 't1',
    attributes: {
      status: 'SETTLED',
      description: 'Framewell',
      message: null,
      amount: { currencyCode: 'AUD', value: '-31.10', valueInBaseUnits: -3110 },
      holdInfo: {
        amount: {
          currencyCode: 'AUD',
          value: '-30.00',
          valueInBaseUnits: -3000,
        },
        foreignAmount: null,
      },
      foreignAmount: {
        currencyCode: 'USD',
        value: '-20.00',
        valueInBaseUnits: -2000,
      },
      cardPurchaseMethod: { method: 'CARD_ON_FILE', cardNumberSuffix: '8820' },
      createdAt: '2026-02-01T23:00:00+11:00',
    },
  });
});

test('an amount under a dollar keeps its sign', async () => {
  const s = await up({ history: [past(1, { cents: -5 })] });
  expect(
    (await s.get<TxnDoc>('/bank/transactions/t1')).body.data.attributes.amount
      .value,
  ).toBe('-0.05');
});

test('a payment that settles under a new id is gone under the old one', async () => {
  const s = await up({
    history: [past(1, { status: 'HELD', settledAt: null })],
    scheduled: [
      later('s', START + 1, {
        kind: 'settle',
        txnId: 't1',
        cents: -1200,
        newId: 't-new',
      }),
    ],
  });
  s.clock.skip(START + 1);
  expect((await s.get('/bank/transactions/t1')).status).toBe(404);
  expect(
    (await s.get<TxnDoc>('/bank/transactions/t-new')).body.data.attributes
      .status,
  ).toBe('SETTLED');
});

test('there is one account, and its balance follows payments', async () => {
  const s = await up({
    history: [past(1)],
    scheduled: [
      later('n', START + 1, {
        kind: 'txn',
        txn: txn('n', START + 1, { cents: -500 }),
      }),
    ],
  });
  const balance = async () =>
    (await s.get<AccountsDoc>('/bank/accounts')).body.data.map(
      (a) => a.attributes.balance.valueInBaseUnits,
    );
  const [before] = await balance();
  s.clock.skip(START + 1);
  expect(await balance()).toEqual([before! - 500]);
});

test('the bank is read-only', async () => {
  const s = await up({ history: [past(1)] });
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    expect(
      (await fetch(`${s.base}/bank/transactions`, { method })).status,
    ).toBe(405);
    expect(
      (await fetch(`${s.base}/bank/transactions/t1`, { method })).status,
    ).toBe(405);
  }
});
