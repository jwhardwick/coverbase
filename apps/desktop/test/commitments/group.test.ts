import { expect, test } from 'vitest';
import {
  accounts,
  made,
  type Outsider,
  siteOf,
  starts as startsOne,
  tidy,
} from '../../src/core/commitments/group.ts';
import type { Evidence } from '../../src/core/commitments/types.ts';
import { fact, item, pay } from './kit.ts';

const COUNCIL = 'Northbank City Council <no-reply@notices.northbank.example>';
const split = (items: Evidence[]) => accounts(items, [], []);

test('names are tidied for comparing', () => {
  expect(
    [
      'Fernlink Pty Ltd',
      'FERNLINK',
      'SQ *Fernlink',
      'PayPal *Fernlink',
      'Fernlink Pty. Limited.',
    ].map(tidy),
  ).toEqual(Array(5).fill('fernlink'));
  expect(tidy('Hammer & Tin')).toBe('hammertin');
  expect(siteOf(COUNCIL)).toEqual({
    domain: 'northbank.example',
    label: 'northbank',
  });
  expect(siteOf('x@mail.company.com.au')).toEqual({
    domain: 'company.com.au',
    label: 'company',
  });
  expect(siteOf('nobody')).toBeNull();
});

test.each([
  ['Northbank City Council <pay@evil.example >', 'evil.example'],
  ['Northbank City Council <pay@evil.example.>', 'evil.example'],
  ['pay@evil.example (rates)', 'evil.example'],
  ['X <a@harbourview.nsw.gov.au>', 'harbourview.nsw.gov.au'],
  ['X <a@city.vic.gov.au>', 'city.vic.gov.au'],
  ['X <a@service.gov.au>', 'service.gov.au'],
  ['X <a@mail.ing.de>', 'ing.de'],
  ['X <a@shop.co.uk>', 'shop.co.uk'],
])('the site of %s is %s', (from, domain) =>
  expect(siteOf(from)?.domain).toBe(domain),
);

const ref = (label: string, value: string) =>
  fact('reference', value, { label });
const tp = (id: string, f: Evidence['facts'][number]) =>
  item(id, '2026-01-14', 'TrailPing <noreply@trailping.example>', 'bill', [
    fact('company', 'TrailPing'),
    fact('amount_due', '$34.00'),
    f,
  ]);
test('two kinds of number are one commitment; two of the same kind are two', () => {
  expect(
    split([
      tp('a', ref('device', 'TP-204411')),
      tp('b', ref('account', 'TP17')),
    ]),
  ).toHaveLength(1);
  expect(
    split([
      tp('a', ref('policy', 'TW-1001')),
      tp('b', ref('policy', 'TW-2002')),
    ]),
  ).toHaveLength(2);
  expect(
    split([
      tp('a', ref('account', '410077-3')),
      tp('b', ref('account', '41007731')),
    ]),
  ).toHaveLength(1);
  for (const label of ['invoice', 'payment', 'order', 'other'])
    expect(
      split([tp('a', ref(label, 'AA-1001')), tp('b', ref(label, 'BB-2002'))]),
    ).toHaveLength(1);
});

test('with two accounts, payments and bare mail go to the one whose amount they match', () => {
  const policy = (id: string, value: string, amount: string) =>
    item(id, '2026-03-01', 'Tallowwood <s@tallowwood.example>', 'renewal', [
      fact('company', 'Tallowwood'),
      ref('policy', value),
      fact('amount_due', amount),
      fact('due_date', '2026-03-20'),
    ]);
  const bare = (id: string, amount: string) =>
    item(id, '2026-03-02', 'Tallowwood <s@tallowwood.example>', 'bill', [
      fact('company', 'Tallowwood'),
      fact('amount_due', amount),
    ]);
  const outsiders: Outsider[] = [];
  const parts = accounts(
    [
      policy('home', 'TW-1001', '$412.60'),
      policy('car', 'TW-2002', '$980.00'),
      bare('x', '$980.00'),
      bare('y', '$55.00'),
    ],
    [
      pay('Tallowwood', '2026-03-20', '980.00'),
      pay('Tallowwood', '2025-03-20', '400.00'),
    ],
    outsiders,
  );
  expect(
    parts
      .map((part) => made(part.items, part.payments))
      .map((g) => [
        g.reference?.text,
        g.items.map((i) => i.itemId),
        g.payments.map((p) => p.cents),
      ])
      .sort(),
  ).toEqual([
    ['TW-1001', ['home'], [-40000]],
    ['TW-2002', ['car', 'x'], [-98000]],
  ]);
  expect(outsiders).toEqual([{ itemId: 'y', why: 'which_account' }]);
});

test('what starts a commitment', () => {
  const from = 'Corner Pantry <receipts@cornerpantry.example>';
  const starts = (kind: string, ...facts: Evidence['facts']) =>
    startsOne(
      item('a', '2026-02-01', from, kind, [
        fact('company', 'Corner Pantry'),
        ...facts,
      ]),
    );
  expect(starts('receipt', fact('amount_due', '$48.20'))).toBe(false);
  expect(starts('receipt', fact('price', '$48.20'))).toBe(false);
  expect(
    starts('receipt', fact('price', '$48.20'), fact('every', 'monthly')),
  ).toBe(true);
  expect(starts('bill', fact('amount_due', '$48.20'))).toBe(true);
  expect(starts('bill', fact('amount_due', '$48.20'), fact('refund'))).toBe(
    false,
  );
  expect(starts('subscription', fact('price', '$48.20'))).toBe(false);
  expect(
    starts('subscription', fact('price', '$48.20'), fact('every', 'monthly')),
  ).toBe(true);
  expect(
    starts('trial', fact('price', '$48.20'), fact('trial_end', '2026-03-01')),
  ).toBe(true);
  expect(starts('trial', fact('trial_end', '2026-03-01'))).toBe(false);
  expect(starts('cancellation', fact('cancelled'))).toBe(false);
  expect(starts('refund', fact('amount_due', '$48.20'))).toBe(false);
  expect(starts('statement', fact('amount_due', '$48.20'))).toBe(false);
});
