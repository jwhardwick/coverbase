import { expect, test } from 'vitest';
import { findingsOf } from '../../src/core/commitments/findings.ts';
import type { Group } from '../../src/core/commitments/group.ts';
import { recordOf } from '../../src/core/commitments/record.ts';
import type { Evidence } from '../../src/core/commitments/types.ts';
import type { Payment } from '../../src/core/store.ts';
import { at, fact, item, monthly, pay, usd } from './kit.ts';
import {
  brightgrid,
  fernlink,
  groupOf,
  marlo,
  rates,
  tallowwood,
  trailping,
} from './stories.ts';

const found = (
  g: Group,
  when: string,
  o: { stopped?: string; bank?: number } = {},
) => {
  const bank = o.bank ?? at(when);
  const r = recordOf(g, o.stopped ? at(o.stopped) : null, at(when), bank);
  return findingsOf(g, r, at(when), bank);
};
const types = (g: Group, when: string, o = {}) =>
  found(g, when, o).map((f) => f.type);
const days = (from: string, to: string) => {
  const out: string[] = [];
  for (let t = at(from); t <= at(to); t += 24 * 3600_000)
    out.push(new Date(t).toISOString().slice(0, 10));
  return out;
};
const by = (g: Group, when: string): Group => ({
  ...g,
  items: g.items.filter((i) => i.at <= at(when)),
  payments: g.payments.filter((p) => p.createdAt <= at(when)),
});

test('Tallowwood: the rise on last year, and no conflict over a "previous premium"', () => {
  expect(found(tallowwood.group(), '2026-03-06')).toEqual([
    {
      type: 'price_rise',
      values: {
        from: '412.60',
        to: '495.10',
        by: '82.50',
        percent: '20.0',
        currency: 'AUD',
      },
      sources: [
        { itemId: 'offer', quote: 'amount_due $495.10' },
        { paymentId: 'pay:Tallowwood Insurance:2025-03-27' },
      ],
    },
  ]);
});

test('Tallowwood: the failed payment is overdue', () => {
  expect(
    types(tallowwood.group(tallowwood.offer, tallowwood.problem), '2026-03-30'),
  ).toEqual(['price_rise', 'overdue_bill']);
  expect(
    types(
      tallowwood.group(tallowwood.offer, tallowwood.cancelled),
      '2026-03-20',
    ),
  ).toEqual([]);
});

const abroad = (amounts: [string, string][], more: Evidence[] = []) =>
  groupOf(
    'Framewell',
    more,
    amounts.map(([us, aud], i) =>
      pay('Framewell', `2026-0${i + 1}-26`, aud, usd(us)),
    ),
  );
test('what is not a rise', () => {
  expect(types(brightgrid.group(true, false), '2026-02-10')).toEqual([]);
  expect(types(trailping.group(), '2026-02-01')).toEqual([]);
  expect(
    types(rates.group([rates.notice, rates.reminder]), '2026-03-12'),
  ).toEqual(['overdue_bill']);
  expect(
    types(
      abroad([
        ['20', '29.80'],
        ['20', '30.87'],
        ['20', '32.91'],
      ]),
      '2026-03-27',
    ),
  ).toEqual([]);
  const switched = item('s', '2026-03-01', null, 'price_change', [
    fact('price', 'A$32.00'),
    fact('price_from', '2026-03-26'),
    fact('every', 'monthly'),
  ]);
  expect(
    types(
      abroad(
        [
          ['20', '30.87'],
          ['20', '31.42'],
        ],
        [switched],
      ),
      '2026-03-02',
    ),
  ).toEqual([]);
  expect(
    types(
      groupOf(
        'Energy',
        [],
        monthly('Energy', ['2025-11', '2025-12'], '20', '100.00').concat(
          pay('Energy', '2026-01-20', '104.00'),
          pay('Energy', '2026-02-20', '109.00'),
        ),
      ),
      '2026-02-21',
    ),
  ).toEqual([]);
});

test('a silent rise is seen in the charge, in the currency it was charged in', () => {
  const receipt = item(
    'it',
    '2026-03-26',
    'Framewell <billing@framewell.example>',
    'receipt',
    [fact('price', 'US$24.00')],
  );
  expect(
    found(
      abroad(
        [
          ['20', '35.80'],
          ['20', '36.00'],
          ['24', '36.10'],
        ],
        [receipt],
      ),
      '2026-03-27',
    ),
  ).toEqual([
    {
      type: 'price_rise',
      values: {
        from: '20.00',
        to: '24.00',
        by: '4.00',
        percent: '20.0',
        currency: 'USD',
      },
      sources: [
        { itemId: 'it', quote: 'price US$24.00' },
        { paymentId: 'pay:Framewell:2026-03-26' },
        { paymentId: 'pay:Framewell:2026-02-26' },
      ],
    },
  ]);
  const music = [
    ...monthly('Waveform', ['2025-12', '2026-01'], '04', '13.99'),
    pay('Waveform', '2026-02-04', '15.99'),
  ];
  expect(
    found(groupOf('Waveform', [], music), '2026-02-05')[0]!.values,
  ).toMatchObject({ from: '13.99', to: '15.99' });
  expect(types(groupOf('Waveform', [], music.slice(1)), '2026-02-05')).toEqual(
    [],
  );
});

test('a rise the company announces counts whatever came before', () => {
  const g = groupOf(
    'X',
    [
      item('p', '2026-02-01', null, 'price_change', [
        fact('price', '$15.99'),
        fact('price_from', '2026-03-01'),
      ]),
    ],
    [
      pay('X', '2025-12-14', '12.00'),
      pay('X', '2026-01-14', '13.00'),
      pay('X', '2026-02-14', '13.99'),
    ],
  );
  expect(found(g, '2026-02-20')[0]).toMatchObject({
    type: 'price_rise',
    values: { from: '13.99', to: '15.99' },
    sources: [{ itemId: 'p', quote: 'price $15.99' }, {}],
  });
});

test('Fernlink: the discount ending, and then no longer', () => {
  expect(found(fernlink.group(), '2026-02-20')).toEqual([
    {
      type: 'discount_ending',
      values: {
        date: '2026-02-28',
        from: '69.00',
        to: '79.00',
        currency: 'AUD',
      },
      sources: [
        { itemId: 'renewed 2026-01-28', quote: 'joining_offer 6 months' },
        { paymentId: 'pay:Fernlink:2026-01-28' },
      ],
    },
  ]);
  expect(types(by(fernlink.group(), '2025-12-20'), '2025-12-20')).toEqual([]);
  const after = fernlink.group(
    [...fernlink.items(), fernlink.renewed('2026-02-28', '$79.00')],
    [pay('Fernlink', '2026-02-28', '79.00')],
  );
  expect(types(after, '2026-03-01')).toEqual(['price_rise']);
});

test('Marlo: the trial, its end, and each way it can go', () => {
  expect(found(marlo.group(), '2026-02-24')).toEqual([
    {
      type: 'trial_ending',
      values: { date: '2026-03-22', amount: '169.00', currency: 'AUD' },
      sources: [{ itemId: 'welcome', quote: 'price AUD 169.00' }],
    },
  ]);
  expect(
    types(marlo.group([marlo.welcome, marlo.cancelled]), '2026-03-20'),
  ).toEqual([]);
  expect(
    found(
      marlo.group(
        [marlo.welcome, marlo.cancelled, marlo.receipt],
        [marlo.charge],
      ),
      '2026-03-24',
    ),
  ).toMatchObject([
    {
      type: 'charge_after_cancel',
      values: { date: '2026-03-23', amount: '169.00' },
      sources: [{ itemId: 'cancelled' }, { paymentId: marlo.charge.id }],
    },
  ]);
  expect(
    types(marlo.group([marlo.welcome], [marlo.charge]), '2026-03-24', {
      stopped: '2026-03-19',
    }),
  ).toEqual(['charge_after_cancel']);
  expect(
    types(
      marlo.group([marlo.welcome, marlo.receipt], [marlo.charge]),
      '2026-03-24',
    ),
  ).toEqual([]);
});

const framewell = groupOf(
  'Framewell',
  ['01', '02', '03'].map((m) =>
    item(
      `r${m}`,
      `2026-${m}-26 07:46`,
      'Framewell <support@framewell.example>',
      'receipt',
      [fact('amount_due', '$20.00 USD'), fact('every', 'monthly')],
    ),
  ),
  [
    pay('Framewell', '2026-01-26', '30.87', usd('20')),
    pay('Framewell', '2026-02-26', '31.42', usd('20')),
    pay('Framewell', '2026-03-26', '31.31', usd('20')),
  ],
);
const kelpieBill = (when: string, amount: string, due: string, end: string) =>
  item(`k${when}`, when, 'Kelpie Energy <bills@kelpie.example>', 'bill', [
    fact('amount_due', amount),
    fact('due_date', due),
    fact('period_end', end),
    fact('paid_by', 'automatic'),
  ]);
const kelpie = groupOf(
  'Kelpie Energy',
  [
    kelpieBill('2026-02-17', '$96.30', '2026-03-10', '2026-02-15'),
    kelpieBill('2026-03-17', '$102.15', '2026-04-07', '2026-03-15'),
  ],
  [
    pay('Kelpie Energy', '2026-03-10', '96.30'),
    pay('Kelpie Energy', '2026-04-07', '102.15'),
  ],
);
test.each([
  ['Brightgrid', brightgrid.group(true, true)],
  ['Framewell', framewell],
  ['Kelpie', kelpie],
])('%s raises nothing on any day', (_n, g) => {
  for (const d of days('2026-02-02', '2026-04-12')) {
    const known = by(g, `${d} 23:00`);
    if (known.items.length + known.payments.length > 0)
      expect([d, types(known, `${d} 23:00`)]).toEqual([d, []]);
  }
});

test('rates: unpaid, then overdue, and nothing once paid', () => {
  expect(found(rates.group(), '2026-02-20')).toEqual([
    {
      type: 'unpaid_bill',
      values: { date: '2026-02-28', amount: '328.40', currency: 'AUD' },
      sources: [{ itemId: 'notice', quote: 'amount_due $328.40' }],
    },
  ]);
  expect(types(rates.group(), '2026-01-23')).toEqual([]);
  expect(types(rates.group(), '2026-03-01')).toEqual(['overdue_bill']);
  expect(
    types(
      rates.group([rates.notice], [rates.paid('2026-02-26')]),
      '2026-02-27',
    ),
  ).toEqual([]);
});

test('before the bank has been checked, nothing is unpaid, overdue or charged after cancelling', () => {
  expect(types(rates.group(), '2026-02-20', { bank: 0 })).toEqual([]);
  expect(types(rates.group(), '2026-03-20', { bank: 0 })).toEqual([]);
});

const gas = (
  facts: Evidence['facts'],
  more: Evidence[] = [],
  payments: Payment[] = [],
) =>
  groupOf(
    'Alder Gas',
    [
      item('it', '2026-03-01', 'Alder Gas <a@aldergas.example>', 'bill', [
        ...facts,
        fact('paid_by', 'automatic'),
      ]),
      ...more,
    ],
    payments,
  );
const amount = (text: string, part: string, printedIn: string[]) =>
  fact('amount_due', text, { part, printedIn });
test('a mail and its file that disagree are a conflict; a line of the bill is not', () => {
  const due = fact('due_date', '2026-03-20');
  expect(
    found(
      gas([
        amount('$108.65', '', ['']),
        amount('$118.65', 'a.pdf', ['a.pdf']),
        due,
      ]),
      '2026-03-02',
    ),
  ).toMatchObject([
    {
      type: 'conflict',
      values: { what: 'amount', a: '108.65', b: '118.65' },
      sources: [{ itemId: 'it' }, { itemId: 'it' }],
    },
  ]);
  expect(
    types(
      gas([
        amount('$329.29', '', ['', 'a.pdf']),
        amount('$328.40', 'a.pdf', ['a.pdf']),
        due,
      ]),
      '2026-03-02',
    ),
  ).toEqual([]);
  expect(
    types(
      gas([
        amount('$450.00', 'a.pdf', ['a.pdf']),
        amount('$1,800.00', 'a.pdf', ['a.pdf']),
        due,
      ]),
      '2026-03-02',
    ),
  ).toEqual([]);
  expect(
    found(
      gas([
        amount('$118.65', '', ['']),
        due,
        fact('due_date', '2026-03-27', { part: 'a.pdf' }),
      ]),
      '2026-03-02',
    )[0]!.values,
  ).toEqual({ what: 'date', a: '2026-03-20', b: '2026-03-27' });
});

test('a changed biller code is a conflict', () => {
  const other = item('other', '2026-02-10', null, 'bill', [
    fact('payment_details', '1111122222', { label: 'BPAY Biller Code' }),
  ]);
  expect(
    found(rates.group([rates.notice, other]), '2026-02-20').map((f) => [
      f.type,
      f.values.what,
      f.values.a,
      f.values.b,
    ]),
  ).toEqual([
    ['unpaid_bill', undefined, undefined, undefined],
    ['conflict', 'details', '9900118842', '1111122222'],
  ]);
  const same = item('other', '2026-02-10', null, 'bill', [
    fact('payment_details', '4100773108', { label: 'BPAY Reference' }),
  ]);
  expect(types(rates.group([rates.notice, same]), '2026-02-20')).toEqual([
    'unpaid_bill',
  ]);
});

test('a yearly rise is found from the payment a year before, though nobody says how often, or when', () => {
  const from = 'Harrow <s@harrow.example>';
  const last = pay('Harrow', '2025-03-23', '561.50');
  const dated_ = item('it', '2026-02-27', from, 'renewal', [
    fact('amount_due', '$668.00'),
    fact('due_date', '2026-03-23'),
    fact('paid_by', 'automatic'),
  ]);
  expect(types(groupOf('Harrow', [dated_], [last]), '2026-03-02')).toEqual([
    'price_rise',
  ]);
  const undated = item('it', '2026-02-27', from, 'renewal', [
    fact('amount_due', '$668.00'),
    fact('every', '1 year'),
    fact('paid_by', 'automatic'),
  ]);
  expect(
    found(groupOf('Harrow', [undated], [last]), '2026-03-02'),
  ).toMatchObject([
    {
      type: 'price_rise',
      values: { from: '561.50', to: '668.00' },
      sources: [{ itemId: 'it' }, {}],
    },
  ]);
  expect(
    types(
      groupOf('Harrow', [dated_], [pay('Harrow', '2025-09-23', '561.50')]),
      '2026-03-02',
    ),
  ).toEqual([]);
});

test('going back to the price from before a pause is not a rise, even when nothing says it was made active', () => {
  const g = trailping.group();
  const unsaid = { ...g, items: g.items.filter((i) => i.itemId !== 'resumed') };
  expect(types(unsaid, '2026-02-01')).toEqual([]);
  expect(
    types(
      { ...unsaid, items: unsaid.items.filter((i) => i.itemId !== 'paused') },
      '2026-02-01',
    ),
  ).toEqual(['price_rise']);
  const dearer = {
    ...unsaid,
    payments: [
      ...unsaid.payments.slice(0, -1),
      pay('TrailPing', '2026-01-15', '39.00'),
    ],
  };
  expect(types(dearer, '2026-02-01')).toEqual(['price_rise']);
});

test('a card check or an earlier purchase does not hide a trial, and is not a price that rose', () => {
  const welcome = marlo.welcome;
  expect(
    types(
      marlo.group([welcome], [pay('Marlo Office', '2026-02-23', '1.00')]),
      '2026-02-24',
    ),
  ).toEqual(['trial_ending']);
  expect(
    types(
      marlo.group(
        [welcome],
        [
          pay('Marlo Office', '2025-08-01', '41.00'),
          pay('Marlo Office', '2025-10-01', '41.00'),
        ],
      ),
      '2026-02-24',
    ),
  ).toEqual(['trial_ending']);
  const unsaid = {
    ...welcome,
    facts: welcome.facts.filter((f) => f.kind !== 'paid_by'),
  };
  expect(types(marlo.group([unsaid]), '2026-02-24')).toEqual(['trial_ending']);
});

test('a yearly price is compared with a payment about a year ago', () => {
  const offer = item('it', '2026-02-27', null, 'renewal', [
    fact('amount_due', '$668.00'),
    fact('due_date', '2026-03-23'),
    fact('every', '1 year'),
    fact('paid_by', 'automatic'),
  ]);
  expect(
    types(
      groupOf('H', [offer], [pay('H', '2026-01-05', '20.00')]),
      '2026-03-02',
    ),
  ).toEqual([]);
});

test('each unpaid bill is a finding', () => {
  const q = (id: string, when: string, due: string) =>
    item(id, when, null, 'bill', [
      fact('amount_due', '$328.40'),
      fact('due_date', due),
      fact('paid_by', 'by_hand'),
    ]);
  expect(
    found(
      groupOf(
        'C',
        [
          q('q3', '2025-10-22', '2025-11-30'),
          q('q4', '2026-01-22', '2026-02-28'),
        ],
        [],
      ),
      '2026-02-20',
    ).map((f) => [f.type, f.values.date]),
  ).toEqual([
    ['overdue_bill', '2025-11-30'],
    ['unpaid_bill', '2026-02-28'],
  ]);
});

test('two part payments and then a whole one are not a rise', () => {
  const g = groupOf(
    'C',
    [],
    [
      pay('C', '2025-11-20', '164.20'),
      pay('C', '2025-11-28', '164.20'),
      pay('C', '2026-02-20', '328.40'),
    ],
  );
  expect(types(g, '2026-02-21')).toEqual([]);
});

test('a price change with no date is a rise', () => {
  const g = groupOf(
    'X',
    [
      item('p', '2026-02-20', null, 'price_change', [
        fact('price', '$15.99'),
        fact('every', 'monthly'),
      ]),
    ],
    monthly('X', ['2025-12', '2026-01', '2026-02'], '14', '13.99'),
  );
  expect(found(g, '2026-02-22')).toMatchObject([
    { type: 'price_rise', values: { from: '13.99', to: '15.99' } },
  ]);
});

test('a biller code that differs under another label is a conflict', () => {
  const other = item('other', '2026-02-10', null, 'bill', [
    fact('payment_details', '1111122222', { label: 'Biller Code' }),
  ]);
  expect(types(rates.group([rates.notice, other]), '2026-02-20')).toEqual([
    'unpaid_bill',
    'conflict',
  ]);
});

test('a dated price change notice raises price_rise even without two matching prior payments', () => {
  const notice = item('p', '2026-02-20', null, 'price_change', [
    fact('amount_due', '$25.00'),
    fact('due_date', '2026-03-15'),
    fact('paid_by', 'automatic'),
  ]);
  const g = groupOf('X', [notice], [pay('X', '2026-02-15', '20.00')]);
  expect(found(g, '2026-02-25')).toMatchObject([
    { type: 'price_rise', values: { from: '20.00', to: '25.00' } },
  ]);
});
