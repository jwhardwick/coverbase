import { expect, test } from 'vitest';
import { fullSeed } from '../../../simulator/src/fullSeed.ts';
import { createEngine } from '../../../simulator/src/stories/engine.ts';
import { stories } from '../../../simulator/src/stories/index.ts';
import { sydney } from '../../../simulator/src/time.ts';
import { World } from '../../../simulator/src/world.ts';
import {
  isRegular,
  nextAfter,
  outgoing,
  rhythmOf,
} from '../../src/core/commitments/rhythm.ts';
import type { Payment } from '../../src/core/store.ts';
import { monthly, pay, usd } from './kit.ts';

const DAY = 24 * 3600_000;
const START = sydney('2026-02-02', '00:00');
const END = sydney('2026-04-12', '23:00');
const all: Payment[] = (() => {
  const world = new World(fullSeed(), createEngine(stories));
  world.apply({ type: 'advance', at: world.now, to: END });
  return world.txns().map((t) => ({
    id: t.id,
    status: t.status === 'HELD' ? ('held' as const) : ('settled' as const),
    cents: t.cents,
    heldCents: null,
    description: t.description,
    createdAt: t.createdAt,
    settledAt: t.settledAt,
    replacedBy: null,
    cardSuffix: t.cardSuffix,
    foreign: t.foreign,
  }));
})();
function regularBetween(from: number, to: number): string[] {
  const by = Map.groupBy(
    all.filter((p) => p.createdAt >= from && p.createdAt < to),
    (p) => p.description,
  );
  return [...by]
    .filter(([, payments]) => isRegular(payments))
    .map(([name]) => name)
    .sort();
}
const EIGHT = [
  'Brightgrid Energy',
  'Fernlink',
  'Ironbark Climbing',
  'Northbank City Council',
  'Northbank Home Loan',
  'Pebble Mobile',
  'TrailPing',
  'Waveform Music',
];
const REAL = new Set([...EIGHT, 'Framewell']);

test('at the start there are exactly eight', () => {
  expect(regularBetween(0, START)).toEqual(EIGHT);
});

test('no shop becomes regular on any day of the window', () => {
  const seen = new Set<string>();
  for (let t = START; t <= END; t += DAY)
    for (const name of regularBetween(0, t)) seen.add(name);
  expect([...seen].sort()).toEqual([...REAL].sort());
});

test.each([90, 120, 180, 365])(
  'with only the last %i days, no shop is regular',
  (days) => {
    for (let t = START; t <= END; t += 10 * DAY) {
      expect(
        regularBetween(t - days * DAY, t).filter((name) => !REAL.has(name)),
      ).toEqual([]);
    }
  },
);

const M = ['2025-09', '2025-10', '2025-11', '2025-12', '2026-01'];
test('one missed month does not lose a subscription', () => {
  expect(
    isRegular(monthly('Waveform', ['2025-06', '2025-07', ...M], '04', '13.99')),
  ).toBe(true);
  expect(
    isRegular(
      monthly(
        'Waveform',
        [
          '2025-06',
          '2025-07',
          '2025-08',
          '2025-09',
          '2025-11',
          '2025-12',
          '2026-01',
        ],
        '04',
        '13.99',
      ),
    ),
  ).toBe(true);
});

test('income is never regular, nor two payments, nor amounts all over the place', () => {
  expect(isRegular(monthly('Wages', M, '04', '-2620.00'))).toBe(false);
  expect(isRegular(monthly('Waveform', M.slice(0, 2), '04', '13.99'))).toBe(
    false,
  );
  expect(
    isRegular(M.map((m, i) => pay('Grocer', `${m}-04`, String(20 + i * 30)))),
  ).toBe(false);
});

test('a payment withdrawn by the bank does not count', () => {
  expect(
    isRegular(
      monthly('Waveform', M.slice(0, 3), '04', '13.99').map((p, i) =>
        i === 1 ? { ...p, status: 'withdrawn' as const } : p,
      ),
    ),
  ).toBe(false);
});

test('a price in another currency is steady though the rate moves', () => {
  expect(
    isRegular([
      pay('F', '2025-11-26', '25.00', usd('20')),
      pay('F', '2025-12-26', '30.00', usd('20')),
      pay('F', '2026-01-26', '36.00', usd('20')),
    ]),
  ).toBe(true);
});

const next = (
  days: string[],
  stated: Parameters<typeof rhythmOf>[1] = null,
) => {
  const payments = days.map((d) => pay('X', d, '10.00'));
  return nextAfter(payments, rhythmOf(payments, stated)!);
};
test('the next day is on the calendar', () => {
  expect(next(['2025-11-28', '2025-12-28', '2026-01-28'])).toBe('2026-02-28');
  expect(next(['2026-01-31', '2026-02-28', '2026-03-31'])).toBe('2026-04-30');
  expect(next(['2025-12-31', '2026-01-31', '2026-02-28'])).toBe('2026-03-31');
  expect(next(['2025-12-20', '2026-01-03', '2026-01-17'])).toBe('2026-01-31');
  expect(next(['2025-05-30', '2025-08-29', '2025-11-28'])).toBe('2026-02-28');
  expect(next(['2025-03-27'], { n: 1, unit: 'year' })).toBe('2026-03-27');
  expect(next(['2026-01-01', '2026-02-11', '2026-03-24'])).toBe('2026-05-04');
});

test('with two payments and nothing said there is no rhythm', () => {
  expect(
    rhythmOf([pay('X', '2026-01-01', '1'), pay('X', '2026-02-01', '1')], null),
  ).toBeNull();
  expect(rhythmOf([], { n: 1, unit: 'month' })).toEqual({
    every: { n: 1, unit: 'month' },
  });
});

test('a rise in the last payment does not make it any less regular, once there is enough before it', () => {
  const abroad = (last: string, us: string) => [
    pay('F', '2025-12-26', '35.80', usd('20')),
    pay('F', '2026-01-26', '36.00', usd('20')),
    pay('F', '2026-02-26', last, usd(us)),
  ];
  expect(isRegular(abroad('36.10', '24'))).toBe(true);
  const before = monthly('W', ['2025-11', '2025-12', '2026-01'], '04', '13.99');
  expect(isRegular([...before, pay('W', '2026-02-04', '16.99')])).toBe(true);
  expect(isRegular([...before, pay('W', '2026-02-04', '60.00')])).toBe(true);
  expect(isRegular([...before.slice(1), pay('W', '2026-02-04', '16.99')])).toBe(
    false,
  );
});

test('irregular payments have no rhythm, and a coffee most days is not a plan', () => {
  expect(
    rhythmOf(
      [
        pay('P', '2025-06-01', '90'),
        pay('P', '2025-07-20', '480'),
        pay('P', '2026-03-18', '214.50'),
      ],
      null,
    ),
  ).toBeNull();
  expect(
    isRegular(
      Array.from({ length: 30 }, (_, i) =>
        pay('Cafe', `2026-01-${String(i + 1).padStart(2, '0')}`, '5.50'),
      ),
    ),
  ).toBe(false);
  expect(
    isRegular(
      ['05', '08', '11', '14', '17', '20'].map((d) =>
        pay('Cafe', `2026-01-${d}`, '5.50'),
      ),
    ),
  ).toBe(false);
});

const YEAR = { n: 1, unit: 'year' } as const;

test('the rhythm the bank shows beats a period an email states', () => {
  const months = [
    '2025-12',
    '2026-01',
    '2026-02',
    '2026-03',
    '2026-04',
    '2026-05',
    '2026-06',
  ];
  expect(rhythmOf(monthly('Zen', months, '01', '50.00'), YEAR)).toEqual({
    every: { n: 1, unit: 'month' },
  });
});

test('a stated period is used when the payments show no rhythm of their own', () => {
  expect(rhythmOf([pay('Plus', '2025-05-07', '49.00')], YEAR)).toEqual({
    every: YEAR,
  });
  const scattered = [
    pay('Shop', '2025-03-01', '59.99'),
    pay('Shop', '2025-06-20', '12.00'),
    pay('Shop', '2026-03-01', '109.99'),
  ];
  expect(rhythmOf(scattered, YEAR)).toEqual({ every: YEAR });
  expect(rhythmOf(scattered, null)).toBeNull();
});

test('a payment refunded within days is left out, once for each refund', () => {
  const case1 = pay('Shop', '2026-03-15', '345.71', usd('242'));
  const back = pay('Shop', '2026-03-17', '-345.71', {
    id: 'back',
    foreign: { cents: 24200, currency: 'USD' },
  });
  const kept = pay('Shop', '2026-03-13', '149.95');
  expect(outgoing([case1, back, kept]).map((p) => p.id)).toEqual([kept.id]);
  const twice = [
    pay('Gym', '2026-01-01', '20.00', { id: 'a' }),
    pay('Gym', '2026-01-02', '20.00', { id: 'b' }),
    pay('Gym', '2026-01-03', '-20.00', { id: 'c' }),
  ];
  expect(outgoing(twice).map((p) => p.id)).toEqual(['a']);
  const topUp = [
    pay('Loan', '2026-01-20', '3294.00', { id: 'loan' }),
    pay('From savings', '2026-01-19', '-3294.00', { id: 'in' }),
    pay('From savings', '2026-01-21', '-3294.00', { id: 'in2' }),
  ];
  expect(outgoing(topUp).map((p) => p.id)).toEqual(['loan']);
  const late = [
    pay('Gym', '2026-01-01', '20.00', { id: 'a' }),
    pay('Gym', '2026-03-01', '-20.00', { id: 'c' }),
  ];
  expect(outgoing(late).map((p) => p.id)).toEqual(['a']);
});
