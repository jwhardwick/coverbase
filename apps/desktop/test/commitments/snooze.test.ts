import { expect, test } from 'vitest';
import { dealOf } from '../../src/core/commitments/actions.ts';
import { findingsOf } from '../../src/core/commitments/findings.ts';
import type { Group } from '../../src/core/commitments/group.ts';
import { happenedOf } from '../../src/core/commitments/happened.ts';
import type { Kind } from '../../src/core/commitments/kinds.ts';
import { recordOf } from '../../src/core/commitments/record.ts';
import {
  asleep,
  lengthsFor,
  type Snooze,
} from '../../src/core/commitments/snooze.ts';
import { at, fact, item, monthly, pay, usd } from './kit.ts';
import {
  brightgrid,
  fernlink,
  groupOf,
  marlo,
  rates,
  tallowwood,
} from './stories.ts';

const rec = (g: Group, when: string) => recordOf(g, null, at(when), at(when));
const happened = (g: Group, when: string) => {
  const r = rec(g, when);
  return happenedOf(g, r, findingsOf(g, r, at(when), at(when)), at(when));
};
const until = (g: Group, kind: Kind | null, when: string) =>
  lengthsFor(rec(g, when), kind, happened(g, when), at(when)).map((l) => [
    l.label,
    l.until,
  ]);
const music = (months = ['2025-12', '2026-01', '2026-02'], aud = '13.99') =>
  groupOf('W', [], monthly('W', months, '09', aud));

test('monthly: the next payment is the one after this one', () =>
  expect(until(music(), 'optional', '2026-03-05')).toEqual([
    ['Next payment', '2026-04-05'],
    ['3 months', '2026-06-05'],
    ['12 months', '2027-03-05'],
    ['Until it changes', null],
  ]));

test('a trial comes back before it charges', () =>
  expect(until(marlo.group(), 'optional', '2026-03-05')).toEqual([
    ['This payment', '2026-03-17'],
    ['Next payment', '2027-03-17'],
    ['Until it changes', null],
  ]));

test('yearly', () =>
  expect(until(tallowwood.group(), 'free_to_change', '2026-03-06')).toEqual([
    ['This payment', '2026-03-23'],
    ['Next payment', '2027-03-23'],
    ['Until it changes', null],
  ]));

test('once the day for this payment has come, it is not offered', () => {
  expect(until(tallowwood.group(), 'free_to_change', '2026-03-22')[0]).toEqual([
    'This payment',
    '2026-03-23',
  ]);
  expect(until(tallowwood.group(), 'free_to_change', '2026-03-23')[0]).toEqual([
    'Next payment',
    '2027-03-23',
  ]);
});

test('quarterly', () =>
  expect(
    until(rates.group([]), 'locked_in', '2026-01-02').map(([l]) => l),
  ).toEqual(['Next payment', '12 months', 'Until it changes']));

test('weekly', () => {
  const days = ['2026-02-06', '2026-02-13', '2026-02-20', '2026-02-27'];
  const got = until(
    groupOf(
      'S',
      [],
      days.map((d) => pay('S', d, '12.00')),
    ),
    'optional',
    '2026-03-02',
  );
  expect(got.map(([l]) => l)).toEqual([
    'Next payment',
    '3 months',
    '12 months',
    'Until it changes',
  ]);
  expect(got[0]).toEqual(['Next payment', '2026-03-09']);
});

test('due by hand, and overdue', () => {
  expect(until(rates.group(), 'locked_in', '2026-02-20')).toEqual([
    ['Tomorrow', '2026-02-21'],
    ['3 days', '2026-02-23'],
    ['1 week', '2026-02-27'],
  ]);
  expect(until(rates.group(), 'locked_in', '2026-03-05')).toEqual([
    ['Tomorrow', '2026-03-06'],
    ['3 days', '2026-03-08'],
    ['1 week', '2026-03-12'],
  ]);
});

test('no rhythm goes by the calendar', () => {
  const g = groupOf(
    'K',
    [
      item('k', '2026-03-01', null, 'bill', [
        fact('amount_due', '$96.30'),
        fact('due_date', '2026-03-20'),
        fact('paid_by', 'automatic'),
      ]),
    ],
    [],
  );
  for (const kind of ['one_off', 'free_to_change', null] as const)
    expect(until(g, kind, '2026-03-05')).toEqual([
      ['3 months', '2026-06-05'],
      ['12 months', '2027-03-05'],
      ['Until it changes', null],
    ]);
});

test('no length is today or earlier, or said twice, on any day', () => {
  const groups: Group[] = [
    music(),
    tallowwood.group(),
    marlo.group(),
    rates.group(),
    fernlink.group(),
    brightgrid.group(false, false),
  ];
  for (const g of groups) {
    for (let d = 1; d <= 28; d++) {
      const when = `2026-03-${String(d).padStart(2, '0')}`;
      const days = until(g, 'optional', when).flatMap(([, u]) =>
        u ? [u] : [],
      );
      expect(days.filter((u) => u <= when)).toEqual([]);
      expect(new Set(days).size).toBe(days.length);
    }
  }
});

const made = (g: Group, when: string, u: string | null = null): Snooze => ({
  until: u,
  at: at(when),
  seen: happened(g, when).map((h) => h.key),
  deal: dealOf(g, rec(g, when)),
});
const sleeps = (s: Snooze, g: Group, when: string) =>
  asleep(s, rec(g, when), happened(g, when), at(when));

test('it sleeps through what it had seen, and wakes for what is new or on its day', () => {
  const s = made(tallowwood.group(), '2026-03-06');
  expect(sleeps(s, tallowwood.group(), '2026-03-20')).toBe(true);
  expect(
    sleeps(
      s,
      tallowwood.group(tallowwood.offer, tallowwood.problem),
      '2026-03-30',
    ),
  ).toBe(false);
  const dated = made(tallowwood.group(), '2026-03-06', '2026-03-23');
  expect([
    sleeps(dated, tallowwood.group(), '2026-03-22 23:00'),
    sleeps(dated, tallowwood.group(), '2026-03-23 00:00'),
    sleeps(dated, tallowwood.group(), '2026-03-27'),
  ]).toEqual([true, false, false]);
  expect(asleep(null, rec(music(), '2026-02-20'), [], at('2026-02-20'))).toBe(
    false,
  );
});

test('it sleeps through being charged the price it had seen', () => {
  const paid = groupOf(
    'Tallowwood Insurance',
    [tallowwood.offer],
    [tallowwood.lastYear, pay('Tallowwood Insurance', '2026-03-27', '495.10')],
  );
  expect(
    sleeps(made(tallowwood.group(), '2026-03-06'), paid, '2026-03-29'),
  ).toBe(true);
});

test('a price rise wakes it before its day', () => {
  const before = groupOf('Tallowwood Insurance', [], [tallowwood.lastYear]);
  const s: Snooze = {
    until: '2026-12-01',
    at: at('2026-03-01'),
    seen: [],
    deal: dealOf(before, rec(before, '2026-03-01')),
  };
  expect(sleeps(s, tallowwood.group(), '2026-03-06')).toBe(false);
});

test('a second answer wakes it', () => {
  const bill = item('b', '2026-03-01', 'X <help@x.example>', 'bill', [
    fact('amount_due', '$20.00', { part: 'a.pdf' }),
    fact('due_date', '2026-03-20'),
    fact('paid_by', 'automatic'),
  ]);
  const two = {
    ...bill,
    facts: [...bill.facts, fact('amount_due', '$25.00', { part: 'b.pdf' })],
  };
  expect(
    sleeps(
      made(groupOf('X', [bill], []), '2026-03-02'),
      groupOf('X', [two], []),
      '2026-03-05',
    ),
  ).toBe(false);
});

test('a steady price that changes wakes it, and an exchange rate does not', () => {
  const s = made(music(), '2026-02-20');
  const dearer = groupOf(
    'W',
    [],
    [
      ...monthly('W', ['2025-12', '2026-01', '2026-02'], '09', '13.99'),
      pay('W', '2026-03-09', '15.99'),
    ],
  );
  expect([
    sleeps(
      s,
      music(['2025-12', '2026-01', '2026-02', '2026-03']),
      '2026-03-20',
    ),
    sleeps(s, dearer, '2026-03-20'),
  ]).toEqual([true, false]);
  const abroad = (...amounts: string[]) =>
    groupOf(
      'F',
      [],
      amounts.map((a, i) => pay('F', `2026-0${i + 1}-02`, a, usd('20'))),
    );
  expect(
    sleeps(
      made(abroad('29.80', '30.87'), '2026-02-10'),
      abroad('29.80', '30.87', '32.91'),
      '2026-03-10',
    ),
  ).toBe(true);
});

test('a change of how it is paid or how often wakes it, and learning either does not', () => {
  const s = made(music(), '2026-02-20');
  expect(
    sleeps(
      { ...s, deal: { ...s.deal!, paidBy: 'by_hand' } },
      music(),
      '2026-02-21',
    ),
  ).toBe(false);
  expect(
    sleeps(
      { ...s, deal: { ...s.deal!, every: { n: 1, unit: 'year' } } },
      music(),
      '2026-02-21',
    ),
  ).toBe(false);
  expect(
    sleeps(
      { ...s, deal: { amount: null, every: null, paidBy: null } },
      music(),
      '2026-02-21',
    ),
  ).toBe(true);
});

test('where amounts vary only a jump wakes it', () => {
  const grid = (last: string) =>
    groupOf(
      'G',
      [
        item('b', '2026-02-10', 'G <a@g.example>', 'bill', [
          fact('amount_due', last),
          fact('due_date', '2026-02-24'),
          fact('paid_by', 'automatic'),
        ]),
      ],
      brightgrid.past,
    );
  const s = made(groupOf('G', [], brightgrid.past), '2026-02-01');
  expect([
    sleeps(s, grid('$150.00'), '2026-02-12'),
    sleeps(s, grid('$190.00'), '2026-02-12'),
  ]).toEqual([true, false]);
});

test('a bill by hand: a new one wakes it, one put off does not until its day or more is asked', () => {
  expect(
    sleeps(made(rates.group([]), '2026-01-02'), rates.group(), '2026-02-20'),
  ).toBe(false);
  const off = made(rates.group(), '2026-03-05', '2026-03-12');
  expect([
    sleeps(off, rates.group(), '2026-03-10'),
    sleeps(off, rates.group(), '2026-03-12'),
  ]).toEqual([true, false]);
  expect(
    sleeps(
      { ...off, until: '2026-03-20' },
      rates.group([rates.notice, rates.reminder]),
      '2026-03-12',
    ),
  ).toBe(false);
  expect(
    sleeps(
      made(rates.group(), '2026-02-26', '2026-03-05'),
      rates.group(),
      '2026-03-02',
    ),
  ).toBe(false);
});

test('a receipt does not wake it', () => {
  const g = (more: boolean) =>
    groupOf(
      'W',
      more
        ? [
            item('r', '2026-03-09 10:00', 'W <a@w.example>', 'receipt', [
              fact('amount_due', '$13.99'),
            ]),
          ]
        : [],
      monthly(
        'W',
        ['2025-12', '2026-01', '2026-02', ...(more ? ['2026-03'] : [])],
        '09',
        '13.99',
      ),
    );
  expect(sleeps(made(g(false), '2026-02-20'), g(true), '2026-03-10')).toBe(
    true,
  );
});

test('an old choice wakes for what was known after it and not before', () => {
  const old: Snooze = {
    until: '2026-12-01',
    at: at('2026-03-01'),
    seen: null,
    deal: null,
  };
  expect([
    sleeps(old, tallowwood.group(), '2026-03-06'),
    sleeps(
      { ...old, at: at('2026-03-05 11:00') },
      tallowwood.group(),
      '2026-03-06',
    ),
  ]).toEqual([false, true]);
  const kept: Snooze = {
    until: null,
    at: at('2026-03-06'),
    seen: null,
    deal: dealOf(tallowwood.group(), rec(tallowwood.group(), '2026-03-06')),
  };
  expect([
    sleeps(kept, tallowwood.group(), '2026-03-20'),
    sleeps(
      kept,
      tallowwood.group(tallowwood.offer, tallowwood.problem),
      '2026-03-30',
    ),
  ]).toEqual([true, false]);
});

test('an old choice wakes for a payment missed after it', () => {
  const g = groupOf(
    'X',
    [
      item('b', '2026-01-02', 'X <help@x.example>', 'bill', [
        fact('amount_due', '$20.00'),
        fact('due_date', '2026-01-10'),
        fact('paid_by', 'automatic'),
      ]),
    ],
    [],
  );
  const old: Snooze = {
    until: '2026-02-07',
    at: at('2026-01-03'),
    seen: null,
    deal: null,
  };
  expect([sleeps(old, g, '2026-01-12'), sleeps(old, g, '2026-01-20')]).toEqual([
    true,
    false,
  ]);
  const due: Snooze = { ...old, at: at('2026-02-20'), until: '2026-06-01' };
  expect(sleeps(due, rates.group(), '2026-03-05')).toBe(false);
});

test('a second failure wakes it', () => {
  const again = {
    ...tallowwood.problem,
    itemId: 'again',
    at: at('2026-04-05'),
    facts: tallowwood.problem.facts.map((f) =>
      f.kind === 'fix_by' ? fact('fix_by', '2026-04-20') : f,
    ),
  };
  const s = made(
    tallowwood.group(tallowwood.offer, tallowwood.problem),
    '2026-03-30',
  );
  expect([
    sleeps(
      s,
      tallowwood.group(tallowwood.offer, tallowwood.problem),
      '2026-04-04',
    ),
    sleeps(
      s,
      tallowwood.group(tallowwood.offer, tallowwood.problem, again),
      '2026-04-06',
    ),
  ]).toEqual([true, false]);
});

test('a new bill by hand wakes it, though nobody can read its amount', () => {
  const blank = item('blank', '2026-01-22', null, 'bill', [
    fact('due_date', '2026-02-28'),
    fact('paid_by', 'by_hand'),
  ]);
  expect(
    sleeps(
      made(rates.group([]), '2026-01-02'),
      rates.group([blank]),
      '2026-02-10',
    ),
  ).toBe(false);
  expect(until(rates.group([blank]), 'locked_in', '2026-02-10')[0]).toEqual([
    'Tomorrow',
    '2026-02-11',
  ]);
});

const spent = (...amounts: string[]) =>
  groupOf(
    'W',
    [
      item('r', '2025-01-01', 'W <a@w.example>', 'receipt', [
        fact('every', 'monthly'),
        fact('paid_by', 'automatic'),
      ]),
    ],
    amounts.map((a, i) =>
      pay('W', `2025-${String(i + 1).padStart(2, '0')}-09`, a),
    ),
  );
test.each([
  [
    'a price that rose before it was snoozed, and rose again',
    ['20', '20', '24'],
    ['30'],
  ],
  ['amounts near one another, then double', ['10.10', '9.95', '10.05'], ['20']],
])('%s wakes it', (_n, before, more) => {
  const when = `2025-${String(before.length).padStart(2, '0')}-20`;
  const then = `2025-${String(before.length + 1).padStart(2, '0')}-20`;
  expect(
    sleeps(made(spent(...before), when), spent(...before, ...more), then),
  ).toBe(false);
});

test('one payment does not say what a bill costs, so an ordinary next one does not wake it', () => {
  expect(
    sleeps(
      made(spent('96.30'), '2025-01-20'),
      spent('96.30', '102.15'),
      '2025-02-20',
    ),
  ).toBe(true);
  expect(
    sleeps(
      made(spent('96.30'), '2025-01-20'),
      spent('96.30', '130.00'),
      '2025-02-20',
    ),
  ).toBe(false);
});

test('a discount ending that was seen does not wake it when it is charged', () => {
  const first = made(fernlink.group(), '2026-02-10');
  const key = happened(
    fernlink.group(undefined, [pay('Fernlink', '2026-02-28', '79.00')]),
    '2026-03-01',
  ).map((h) => h.key);
  expect(first.seen).toEqual(['rise 69.00 79.00 AUD']);
  expect(key).toEqual(first.seen);
});

test('a rhythm that reads a little longer or shorter is the same', () => {
  const s = made(music(), '2026-02-20');
  const every = (n: number, unit: 'day' | 'week' | 'month') => ({
    ...s,
    deal: { ...s.deal!, every: { n, unit } },
  });
  expect([
    sleeps(every(31, 'day'), music(), '2026-02-21'),
    sleeps(every(28, 'day'), music(), '2026-02-21'),
    sleeps(every(2, 'week'), music(), '2026-02-21'),
  ]).toEqual([true, true, false]);
});
