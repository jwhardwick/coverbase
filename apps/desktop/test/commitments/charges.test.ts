import { expect, test } from 'vitest';
import {
  amountNow,
  chargesOf,
  paidAs,
} from '../../src/core/commitments/charges.ts';
import type { Group } from '../../src/core/commitments/group.ts';
import type { Evidence, Fact } from '../../src/core/commitments/types.ts';
import type { Payment } from '../../src/core/store.ts';
import { fact, item, monthly, pay, shuffled, usd } from './kit.ts';

const group = (items: Evidence[], payments: Payment[] = []): Group => ({
  id: 'g',
  company: 'X',
  items,
  payments,
  reference: null,
});
const bill = (
  id: string,
  when: string,
  amount: string | null,
  due: string | null,
  more: Fact[] = [],
  kind = 'bill',
) =>
  item(id, when, 'X <x@x.example>', kind, [
    ...(amount ? [fact('amount_due', amount)] : []),
    ...(due ? [fact('due_date', due)] : []),
    ...more,
  ]);
const brief = (
  items: Evidence[],
  payments: Payment[] = [],
  automatic = false,
) =>
  chargesOf(group(items, payments), automatic).map((c) => [
    c.date,
    c.stated.map((s) => s.money.cents),
    c.paidBy,
  ]);

const RATES = [
  bill('q3', '2026-01-22', '$328.40', '2026-02-28'),
  bill('reminder', '2026-03-11', '$329.29', null),
];
test('a reminder with no date adds its amount to the charge it is about', () => {
  expect(brief(RATES)).toEqual([['2026-02-28', [32840, 32929], null]]);
  expect(amountNow(chargesOf(group(RATES), false)[0]!)).toEqual({
    cents: 32929,
    currency: 'AUD',
  });
});

test.each(['328.40', '329.29'])('paying $%s settles it', (amount) => {
  const p = pay('X', '2026-03-13', amount);
  expect(brief(RATES, [p])).toEqual([['2026-02-28', [32840, 32929], p.id]]);
});

test('a corrected bill with the same date leaves one charge, at the later amount', () => {
  const [c, ...more] = chargesOf(
    group([
      bill('old', '2026-02-27', '$188.65', '2026-03-20'),
      bill('new', '2026-03-02', '$118.65', '2026-03-20'),
    ]),
    false,
  );
  expect([more.length, amountNow(c!)?.cents, c!.items]).toEqual([
    0,
    11865,
    ['old', 'new'],
  ]);
});

test('a reply about a renewal that gives only a new price adds it to the charge it is about, and no other renewal does', () => {
  const offer = bill(
    'offer',
    '2026-03-05',
    '$495.10',
    '2026-03-27',
    [],
    'renewal',
  );
  const lower = (
    kind: 'price' | 'amount_due',
    title = 'Re: Your renewal',
    more: Fact[] = [],
  ) =>
    item(
      'reply',
      '2026-03-11',
      'X <x@x.example>',
      'renewal',
      [fact(kind, '$451.00'), ...more],
      { title },
    );
  expect(brief([offer, lower('amount_due')], [], true)).toEqual([
    ['2026-03-27', [49510, 45100], null],
  ]);
  expect(brief([offer, lower('price')], [], true)).toEqual([
    ['2026-03-27', [49510, 45100], null],
  ]);
  expect(
    brief([offer, lower('price', 'Add cover for your renewal')], [], true),
  ).toEqual([['2026-03-27', [49510], null]]);
  expect(
    brief(
      [
        offer,
        lower('price', 'Re: Your renewal', [fact('price_from', '2026-06-01')]),
      ],
      [],
      true,
    ),
  ).toEqual([['2026-03-27', [49510], null]]);
});

test('thanks sent after the money was taken make no new charge to pay', () => {
  const offer = bill('offer', '2026-03-05', '$495.10', '2026-03-27');
  const paid = pay('X', '2026-03-27 06:00', '495.10');
  expect(
    brief(
      [
        offer,
        bill('thanks', '2026-03-27 07:00', '$495.10', null, [], 'receipt'),
      ],
      [paid],
      true,
    ),
  ).toEqual([['2026-03-27', [49510], paid.id]]);
  expect(
    brief(
      [
        offer,
        bill('thanks', '2026-03-27 07:00', '$495.10', null, [], 'renewal'),
      ],
      [paid],
      true,
    ),
  ).toEqual([['2026-03-27', [49510], paid.id]]);
});

test('a failed payment keeps the day it was due and adds the day to fix it by', () => {
  const offer = bill('offer', '2026-03-05', '$495.10', '2026-03-27');
  for (const kind of ['fix_by', 'due_date'] as const) {
    const problem = item(
      'problem',
      '2026-03-29',
      'X <x@x.example>',
      'payment_problem',
      [
        fact('payment_failed'),
        fact('amount_due', '$495.10'),
        fact(kind, '2026-04-11'),
      ],
    );
    expect(chargesOf(group([offer, problem]), true)).toMatchObject([
      {
        date: '2026-03-27',
        failed: { itemId: 'problem', fixBy: '2026-04-11' },
        items: ['offer', 'problem'],
      },
    ]);
  }
});

test('a failed payment nothing else is known about is a charge of its own', () => {
  const problem = item(
    'problem',
    '2026-03-29',
    'X <x@x.example>',
    'payment_problem',
    [fact('payment_failed'), fact('amount_due', '$20.00')],
  );
  expect(chargesOf(group([problem]), true)).toMatchObject([
    {
      date: '2026-03-29',
      failed: { fixBy: null },
      stated: [{ money: { cents: 2000 } }],
    },
  ]);
});

test('an amount in another currency is met in that currency', () => {
  const b = bill('b', '2026-02-26', 'US$20.00', '2026-02-26');
  const right = pay('F', '2026-02-26', '31.42', usd('20'));
  expect(brief([b], [right])).toEqual([['2026-02-26', [2000], right.id]]);
  expect(brief([b], [pay('F', '2026-02-26', '20.00')])).toEqual([
    ['2026-02-26', [2000], null],
  ]);
  expect([
    paidAs(right, 'USD'),
    paidAs(right, 'AUD'),
    paidAs(right, 'EUR'),
  ]).toEqual([2000, 3142, null]);
});

test('a hold withdrawn and replaced meets the charge once; a hold counts as paid', () => {
  const b = bill('b', '2026-03-20', '$31.24', '2026-03-26');
  const gone = pay('F', '2026-03-26', '31.24', {
    id: 'gone',
    status: 'withdrawn',
    replacedBy: 'new',
  });
  const now = pay('F', '2026-03-28', '31.31', { id: 'new' });
  expect(brief([b], [gone, now], true)).toEqual([
    ['2026-03-26', [3124], 'new'],
  ]);
  expect(
    brief(
      [b],
      [pay('F', '2026-03-26', '31.24', { id: 'held', status: 'held' })],
    ),
  ).toEqual([['2026-03-26', [3124], 'held']]);
});

test('money taken automatically near the day meets the charge whatever the amount; money sent by hand does not', () => {
  const b = bill('b', '2026-03-01', '$118.75', '2026-03-16');
  const p = pay('X', '2026-03-18', '130.00');
  expect([brief([b], [p], true)[0]![2], brief([b], [p], false)[0]![2]]).toEqual(
    [p.id, null],
  );
});

test('a missed month is the one that is unpaid, not the next', () => {
  const months = ['2026-01', '2026-02', '2026-03'];
  const bills = months.map((m) => bill(m, `${m}-07`, '$5.00', `${m}-14`));
  expect(
    brief(bills, monthly('X', ['2026-01', '2026-03'], '14', '5.00')).map(
      ([d, , p]) => [d, p !== null],
    ),
  ).toEqual([
    ['2026-01-14', true],
    ['2026-02-14', false],
    ['2026-03-14', true],
  ]);
});

test('a payment from before the bill was sent is for something else', () => {
  expect(
    brief(
      [bill('b', '2026-03-01', '$84.10', '2026-03-16')],
      [pay('X', '2026-02-16', '84.10')],
    ),
  ).toEqual([['2026-03-16', [8410], null]]);
});

test('a bill with no date is a charge with no date, met by its amount', () => {
  const b = bill('b', '2026-03-01', '$130.00', null);
  const p = pay('X', '2026-03-09', '130.00');
  expect([brief([b]), brief([b], [p])]).toEqual([
    [[null, [13000], null]],
    [[null, [13000], p.id]],
  ]);
});

test('a bill says the days it is for', () => {
  const b = bill('b', '2026-02-09', '$84.15', '2026-02-24', [
    fact('period_end', '2026-01-16'),
    fact('period_end', '2026-01-08'),
  ]);
  expect(chargesOf(group([b]), true)[0]!.periodEnd).toBe('2026-01-16');
});

test('receipts and refunds are not charges', () => {
  expect(
    brief([
      bill('r', '2026-03-01', '$20.00', '2026-03-01', [], 'receipt'),
      bill('c', '2026-03-02', '$42.00', null, [fact('refund')]),
    ]),
  ).toEqual([]);
});

test('order does not matter', () => {
  const items = [
    ...RATES,
    bill('q4', '2026-04-20', '$328.40', '2026-05-31'),
    bill('q2', '2025-10-22', '$328.40', '2025-11-30'),
  ];
  const payments = [
    pay('X', '2025-12-15', '328.40'),
    pay('X', '2026-03-13', '329.29'),
  ];
  const want = brief(
    items.sort((a, b) => a.at - b.at),
    payments,
  );
  expect(want.map(([d, , p]) => [d, p !== null])).toEqual([
    ['2025-11-30', true],
    ['2026-02-28', true],
    ['2026-05-31', false],
  ]);
  for (let i = 0; i < 10; i++)
    expect(brief(items, shuffled(payments, i))).toEqual(want);
});

test('a letter about money taken a few hours before is thanks, though no charge had an amount', () => {
  const soon = bill('soon', '2026-01-26', null, '2026-01-28');
  const renewed = bill('renewed', '2026-01-28 10:00', '$69.00', null);
  const p = pay('X', '2026-01-28 06:00', '69.00');
  expect(brief([soon, renewed], [p], true)).toEqual([['2026-01-28', [], p.id]]);
  expect(brief([renewed], [p], true)).toEqual([]);
});

test('an amount said before its date belongs to the date when that comes', () => {
  const kept = bill('kept', '2026-03-05', '$74.00', null);
  const soon = bill('soon', '2026-03-26', null, '2026-03-28');
  expect(brief([kept], [], true)).toEqual([[null, [7400], null]]);
  expect(brief([kept, soon], [], true)).toEqual([['2026-03-28', [7400], null]]);
  const p = pay('X', '2026-03-28', '74.00');
  expect(brief([kept, soon], [p], true)).toEqual([
    ['2026-03-28', [7400], p.id],
  ]);
});

const numbered = (
  id: string,
  when: string,
  amount: string,
  due: string | null,
  invoice: string,
) =>
  bill(id, when, amount, due, [
    fact('reference', invoice, { label: 'invoice' }),
  ]);
test('two invoices due in the same week are two charges', () => {
  const two = [
    numbered('a', '2026-02-01', '$2,145.00', '2026-02-20', 'INV-1001'),
    numbered('b', '2026-02-05', '$90.00', '2026-02-23', 'INV-1002'),
  ];
  expect(brief(two, [pay('X', '2026-02-22', '90.00')])).toEqual([
    ['2026-02-20', [214500], null],
    ['2026-02-23', [9000], 'pay:X:2026-02-22'],
  ]);
  expect(
    brief([
      numbered('a', '2026-02-01', '$2,145.00', null, 'INV-1001'),
      numbered('b', '2026-02-05', '$90.00', null, 'INV-1002'),
    ]),
  ).toHaveLength(2);
  expect(
    brief([
      numbered('a', '2026-02-01', '$2,145.00', '2026-02-20', 'INV-1001'),
      numbered('b', '2026-02-05', '$2,045.00', '2026-02-20', 'INV-1001'),
    ]),
  ).toHaveLength(1);
});

test('a bill put in the folder after it was paid is paid', () => {
  expect(
    brief(
      [bill('doc', '2026-02-10', '$84.10', '2025-08-28')],
      [pay('X', '2025-08-27', '84.10')],
    )[0]![2],
  ).toBe('pay:X:2025-08-27');
});

test('a little more than was asked still pays it; less does not', () => {
  const b = bill('b', '2026-01-22', '$328.40', '2026-02-28');
  expect([
    brief([b], [pay('X', '2026-02-20', '330.00')])[0]![2],
    brief([b], [pay('X', '2026-02-20', '300.00')])[0]![2],
    brief([b], [pay('X', '2026-02-20', '400.00')])[0]![2],
  ]).toEqual(['pay:X:2026-02-20', null, null]);
});

test('an undated bill does not merge into a dated notice for a different invoice, and withdrawn payments do not count as just paid', () => {
  const a = numbered('a', '2026-02-01', '$100.00', null, 'INV-1');
  const b = item('b', '2026-02-10', null, 'bill', [
    fact('due_date', '2026-02-20'),
    fact('reference', 'INV-2', { label: 'invoice' }),
  ]);
  expect(brief([a, b])).toHaveLength(2);
  const withdrawn = {
    ...pay('X', '2026-02-01', '100.00'),
    status: 'withdrawn' as const,
  };
  expect(
    brief([bill('u', '2026-02-02', '$100.00', null)], [withdrawn], true),
  ).toHaveLength(1);
});
