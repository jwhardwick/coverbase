import { expect, test } from 'vitest';
import { aboutOf } from '../../src/core/commitments/about.ts';
import type { Group } from '../../src/core/commitments/group.ts';
import { recordOf } from '../../src/core/commitments/record.ts';
import { usd as abroad, at, fact, item, monthly, pay } from './kit.ts';
import {
  brightgrid,
  fernlink,
  groupOf,
  rates,
  tallowwood,
  trailping,
} from './stories.ts';
import { boardOn, find } from './world.ts';

const aud = (cents: number) => ({ cents, currency: 'AUD' });
const usd = (cents: number) => ({ cents, currency: 'USD' });
const board = boardOn('2026-03-05 23:59');
const on = (g: Group, when: string, since = at('2024-02-01')) =>
  aboutOf(g, recordOf(g, null, at(when), at(when), since), since, at(when));

test.each([
  [
    'Waveform Music',
    {
      perYear: aud(16788),
      total: { aud: 34975, count: 25 },
      since: { date: '2024-02-10', atLeast: true },
      yearAgo: { by: 0 },
      late: null,
    },
  ],
  ['Ironbark Climbing', { perYear: aud(70800) }],
  ['Northbank Home Loan', { perYear: aud(2568000) }],
  [
    'Northbank City Council',
    {
      yearAgo: { was: aud(31280), by: 1560, percent: '5.0' },
      late: { late: 2, of: 4 },
    },
  ],
  [
    'Tallowwood Insurance',
    { yearAgo: { was: aud(41260), by: 8250, percent: '20.0' }, since: null },
  ],
  [
    'Alder Street Owners',
    {
      firstTime: true,
      perYear: null,
      yearAgo: null,
      total: null,
      since: null,
      usual: null,
    },
  ],
  [
    'Marlo Office',
    { firstTime: true, perYear: aud(16900), yearAgo: null, total: null },
  ],
  [
    'Framewell',
    {
      perYear: usd(24000),
      total: { aud: 6229, count: 2 },
      since: { atLeast: false },
    },
  ],
])('%s', (company, want) =>
  expect(find(board, company).about).toMatchObject(want),
);

test('nothing paid and nothing known gives no facts', () => {
  const g = groupOf(
    'X',
    [item('x', '2026-03-01', null, 'bill', [fact('due_date', '2026-03-20')])],
    [],
  );
  expect(on(g, '2026-03-05')).toEqual({
    perYear: null,
    yearAgo: null,
    since: null,
    total: null,
    late: null,
    usual: null,
    firstTime: true,
  });
});

test('a price of nothing gives no percent and no cost a year', () => {
  const g = groupOf(
    'X',
    [],
    monthly('X', ['2025-02', '2025-03', '2026-01', '2026-02'], '09', '0'),
  );
  expect(on(g, '2026-02-20')).toMatchObject({ perYear: null, yearAgo: null });
});

test('where amounts vary, a year is what the last 12 months came to, when there are 12', () => {
  expect(on(brightgrid.group(false, false), '2026-01-30').perYear).toBeNull();
  const long = groupOf(
    'G',
    [],
    [
      '2025-01',
      '2025-02',
      '2025-03',
      '2025-04',
      '2025-05',
      '2025-06',
      '2025-07',
      '2025-08',
      '2025-09',
      '2025-10',
      '2025-11',
      '2025-12',
      '2026-01',
    ].map((m, i) => pay('G', `${m}-10`, `${100 + i}.00`)),
  );
  expect(on(long, '2026-01-20').perYear).toEqual(
    aud(
      [101, 102, 103, 104, 105, 106, 107, 108, 109, 110, 111, 112].reduce(
        (a, b) => a + b,
        0,
      ) * 100,
    ),
  );
});

test('a price that changed once is not one that varies', () => {
  expect(on(fernlink.group(), '2026-02-10').perYear).toEqual(aud(94800));
  expect(on(trailping.group(), '2026-01-20').usual).toEqual({
    last: aud(3400),
    low: aud(500),
    high: aud(3400),
  });
});

test('a year ago is within 45 days and in the same money', () => {
  const g = (when: string, over = {}) =>
    groupOf('T', [tallowwood.offer], [pay('T', when, '412.60', over)]);
  expect(on(g('2025-04-30'), '2026-03-06').yearAgo?.was).toEqual(aud(41260));
  expect([
    on(g('2025-05-20'), '2026-03-06').yearAgo,
    on(g('2025-03-27', abroad('300')), '2026-03-06').yearAgo,
  ]).toEqual([null, null]);
});

test('how long the price has been the same: at least, only when the run starts where the history does', () => {
  const past = [
    ...monthly('W', ['2025-01', '2025-02'], '09', '11.99'),
    ...monthly('W', ['2025-03', '2025-04', '2025-05'], '09', '13.99'),
  ];
  expect(
    on(groupOf('W', [], past), '2025-05-20', at('2025-01-02')).since,
  ).toEqual({ date: '2025-03-09', atLeast: false });
  const g = groupOf(
    'W',
    [],
    monthly('W', ['2025-03', '2025-04'], '09', '13.99'),
  );
  expect([
    on(g, '2025-05-01', at('2025-02-20')).since,
    on(g, '2025-05-01', at('2024-02-01')).since,
  ]).toEqual([
    { date: '2025-03-09', atLeast: true },
    { date: '2025-03-09', atLeast: false },
  ]);
});

test('money back, and payments that never went through, are not counted', () => {
  const g = groupOf(
    'W',
    [],
    [
      ...monthly('W', ['2025-12', '2026-01'], '09', '13.99'),
      pay('W', '2026-01-20', '-13.99', { id: 'back' }),
      pay('W', '2026-02-09', '13.99', { status: 'withdrawn' }),
    ],
  );
  expect(on(g, '2026-02-10').total).toEqual({ aud: 1399, count: 1 });
});

test('paid late is said only of what is paid by hand', () => {
  expect(on(rates.group(), '2026-03-05').late).toBeNull();
  const bills = (by: string) =>
    groupOf(
      'C',
      [
        ['2025-11-01', '2025-11-20'],
        ['2025-12-01', '2025-12-20'],
      ].map(([when, due]) =>
        item(due!, when!, null, 'bill', [
          fact('amount_due', '$50.00'),
          fact('due_date', due!),
          fact('paid_by', by),
        ]),
      ),
      [pay('C', '2025-11-20', '50'), pay('C', '2025-12-21', '50')],
    );
  expect([
    on(bills('by_hand'), '2026-01-05').late,
    on(bills('automatic'), '2026-01-05').late,
  ]).toEqual([{ late: 1, of: 2 }, null]);
});

test('several payments on one day give no cost a year', () => {
  expect(
    on(
      groupOf(
        'W',
        [],
        ['a', 'b', 'c', 'd'].map((id) =>
          pay('W', '2026-01-09', '13.99', { id }),
        ),
      ),
      '2026-01-20',
    ).perYear,
  ).toBeNull();
});

test('a year ago is never a payment compared with itself, or a guess', () => {
  expect(
    on(groupOf('T', [], [pay('T', '2025-03-27', '412.60')]), '2026-03-05')
      .yearAgo,
  ).toBeNull();
  const energy = [
    '2025-04',
    '2025-05',
    '2025-06',
    '2025-07',
    '2025-08',
    '2025-09',
    '2025-10',
    '2025-11',
    '2025-12',
    '2026-01',
    '2026-02',
    '2026-03',
    '2026-04',
  ];
  const costs = [75, 110, 120, 125, 120, 100, 90, 85, 88, 95, 92, 80, 78];
  const g = groupOf(
    'E',
    [],
    energy.map((m, i) => pay('E', `${m}-10`, String(costs[i]))),
  );
  expect(on(g, '2026-04-15').yearAgo).toEqual({
    was: aud(7500),
    now: aud(7800),
    by: 300,
    percent: '4.0',
  });
});
