import { expect, test } from 'vitest';
import type { Choice } from '../src/core/commitments/actions.ts';
import type { Post } from '../src/core/commitments/asked.ts';
import type { Evidence } from '../src/core/commitments/types.ts';
import type { Payment } from '../src/core/store.ts';
import { boardOf } from '../src/core/view.ts';
import {
  countdown,
  leaves,
  leavesInFull,
  paidFrom,
} from '../src/present/format.ts';
import {
  dueRows,
  expectedBy,
  historyOf,
  layOut,
  markers,
  paidKey,
  restOf,
  timeOf,
  within,
} from '../src/present/rows.ts';
import { look, needsYou } from '../src/present/state.ts';
import { noteOf } from '../src/present/status.ts';
import { build } from './commitments/grouping.ts';
import { at, fact, item, pay, usd } from './commitments/kit.ts';
import { boardOn } from './commitments/world.ts';

const FROM = 'Alder Street Owners <a@alderowners.example>';
const bill = (
  id: string,
  when: string,
  due: string,
  amount: string | null = '$640.00',
) =>
  item(id, when, FROM, 'bill', [
    ...(amount ? [fact('amount_due', amount)] : []),
    fact('due_date', due),
    fact('paid_by', 'by_hand'),
    fact('company', 'Alder Street Owners'),
    fact('reference', id, { label: 'invoice' }),
  ]);
const monthly = (
  name: string,
  days: string[],
  aud: string,
  more: object = {},
) => days.map((d) => pay(name, d, aud, more));

function board(
  when: string,
  evidence: Evidence[],
  payments: Payment[],
  choices: Choice[] = [],
  posts: Post[] = [],
) {
  const now = at(when);
  return boardOf(
    build({
      evidence,
      payments,
      choices,
      same: () => true,
      conversation: () => posts,
      now,
      bankSeenTo: now,
    }),
    now,
    (id) => ({ title: id, from: FROM, at: now }),
    payments,
    {},
  );
}

test('the last marker is one calendar month ahead, not 30 days', () => {
  expect(markers(at('2026-02-03'))).toEqual([
    { label: 'Today', day: '2026-02-03' },
    { label: '1 week', day: '2026-02-10' },
    { label: '2 weeks', day: '2026-02-17' },
    { label: '1 month', day: '2026-03-03' },
  ]);
  expect(markers(at('2026-01-31')).at(-1)!.day).toBe('2026-02-28');
});

test('a marker closes what comes before it: a bill on its day is above it, and a marker with nothing before it is left out', () => {
  const music = monthly(
    'Waveform Music',
    ['2025-11-09', '2025-12-09', '2026-01-09'],
    '13.99',
  );
  const b = board(
    '2026-02-03',
    [bill('levy', '2026-01-20', '2026-02-10')],
    music,
  );
  expect(
    timeOf(dueRows(b), b.now).map((e) =>
      'label' in e ? e.label : e.c.company,
    ),
  ).toEqual(['Today', 'Waveform Music', 'Alder Street Owners', '1 week']);
  expect(timeOf([], b.now).map((e) => ('label' in e ? e.label : ''))).toEqual([
    'Today',
  ]);
});

test('what was paid is history, oldest first, and a refund is not', () => {
  const music = monthly(
    'Waveform Music',
    ['2025-11-09', '2025-12-09', '2026-01-09'],
    '13.99',
  );
  const b = board('2026-02-03', [], music);
  const [c] = b.commitments;
  expect(historyOf(b).map((r) => r.day)).toEqual([
    '2025-11-09',
    '2025-12-09',
    '2026-01-09',
  ]);
  expect(historyOf(b).at(-1)!.key).toBe(paidKey(c!, music[2]!.id));
});

test('a bill that is paid leaves the timeline for history', () => {
  const evidence = [bill('levy', '2026-02-18', '2026-03-20')];
  const before = board('2026-03-26', evidence, []);
  expect([look(dueRows(before)[0]!.c), historyOf(before)]).toEqual([
    'late',
    [],
  ]);
  const after = board('2026-03-26 10:00', evidence, [
    pay('Alder Street Owners', '2026-03-26', '640.00', { cardSuffix: null }),
  ]);
  expect(dueRows(after)).toEqual([]);
  expect(historyOf(after).map((r) => [r.day, r.c.company])).toEqual([
    ['2026-03-26', 'Alder Street Owners'],
  ]);
});

test('an unknown amount needs the person, until they put it aside', () => {
  const undated = item('old', '2026-01-10', FROM, 'bill', [
    fact('amount_due', '$640.00'),
    fact('paid_by', 'by_hand'),
    fact('company', 'Alder Street Owners'),
    fact('reference', 'old', { label: 'invoice' }),
  ]);
  const b = board(
    '2026-02-03',
    [undated, bill('levy', '2026-01-20', '2026-02-24', null)],
    [],
  );
  const { c } = dueRows(b)[0]!;
  expect([look(c), needsYou(c), noteOf(c, b.now)]).toEqual([
    'needs',
    true,
    'amount not known yet',
  ]);
  expect(expectedBy(b, '2026-03-03')).toEqual({
    sums: [],
    unknown: 1,
    repeats: 0,
  });
  const asked: Choice = {
    anchors: ['levy'],
    at: at('2026-02-03'),
    kind: 'asked',
    message: 'mail:sent',
    conversation: 't',
    price: null,
    seen: c.happened.map((h) => h.key),
  };
  expect(
    look(
      dueRows(
        board(
          '2026-02-03',
          [undated, bill('levy', '2026-01-20', '2026-02-24', null)],
          [],
          [asked],
        ),
      )[0]!.c,
    ),
  ).toBe('quiet');
});

test('every commitment with a next payment has a row, however far off, and a reply to one far off needs the person', () => {
  const far = [bill('levy', '2026-02-01', '2026-05-20')];
  expect(
    dueRows(board('2026-02-10', far, [])).map((r) => [r.day, look(r.c)]),
  ).toEqual([['2026-05-20', 'fine']]);
  const asked: Choice = {
    anchors: ['levy'],
    at: at('2026-02-03'),
    kind: 'asked',
    message: 'mail:sent',
    conversation: 't',
    price: null,
    seen: [],
  };
  const posts = [
    { itemId: 'mail:sent', at: at('2026-02-03'), from: 'me@mailbox.example' },
    { itemId: 'r', at: at('2026-02-09'), from: FROM },
  ];
  expect(
    dueRows(board('2026-02-10', far, [], [asked], posts)).map((r) => [
      r.day,
      look(r.c),
    ]),
  ).toEqual([['2026-05-20', 'needs']]);
});

test('what leaves by a marker counts what is overdue, lists other money apart, and says what it leaves out', () => {
  const evidence = [bill('late', '2026-01-10', '2026-02-01', '$86.20')];
  const music = monthly(
    'Waveform Music',
    ['2025-11-09', '2025-12-09', '2026-01-09'],
    '13.99',
  );
  const frame = monthly(
    'Framewell',
    ['2025-11-26', '2025-12-26', '2026-01-26'],
    '30.00',
    usd('20.00'),
  );
  const b = board('2026-02-03', evidence, [...music, ...frame]);
  const [now, week, two, month] = markers(b.now).map((m) =>
    expectedBy(b, m.day),
  );
  expect([now, week, two].map((e) => leaves(e!))).toEqual([
    '$86.20',
    '$100.19',
    '$100.19',
  ]);
  expect(month).toEqual({
    sums: [
      { cents: 10019, currency: 'AUD' },
      { cents: 2000, currency: 'USD' },
    ],
    unknown: 0,
    repeats: 0,
  });
  expect(leaves(month!)).toBe('$100.19 + US$20.00');
  expect(
    leaves({
      sums: [{ cents: 274109, currency: 'AUD' }],
      unknown: 1,
      repeats: 2,
    }),
  ).toBe('$2,741.09 + 1 unknown + 2 repeats');
  expect(leaves({ sums: [], unknown: 0, repeats: 0 })).toBe('');
  expect(leavesInFull({ sums: [], unknown: 2, repeats: 1 }, '2026-03-03')).toBe(
    'Nothing known expected to leave by Tue 3 Mar. 2 amounts are not known. 1 charge repeats by then and is not added',
  );
});

test('what falls on the day of a marker is in its total, what comes after is not, and a second charge within it is a repeat', () => {
  const on = monthly(
    'Waveform Music',
    ['2025-12-03', '2026-01-03', '2026-02-03'],
    '13.99',
  );
  expect(expectedBy(board('2026-02-03 20:00', [], on), '2026-03-03')).toEqual({
    sums: [{ cents: 1399, currency: 'AUD' }],
    unknown: 0,
    repeats: 0,
  });
  expect(expectedBy(board('2026-02-03 20:00', [], on), '2026-03-02')).toEqual({
    sums: [],
    unknown: 0,
    repeats: 0,
  });
  const gym = monthly(
    'Ironbark Climbing',
    ['2025-12-23', '2026-01-06', '2026-01-20', '2026-02-03'],
    '29.50',
  );
  expect(expectedBy(board('2026-02-04', [], gym), '2026-03-04')).toEqual({
    sums: [{ cents: 2950, currency: 'AUD' }],
    unknown: 0,
    repeats: 1,
  });
});

test('days are counted only for what is overdue or due this week', () => {
  const now = at('2026-02-03');
  expect([
    countdown('2026-02-01', 'late', now),
    countdown('2026-02-02', 'late', now),
  ]).toEqual(['2 days overdue', '1 day overdue']);
  expect([
    countdown('2026-02-03', 'fine', now),
    countdown('2026-02-09', 'fine', now),
    countdown('2026-02-10', 'fine', now),
  ]).toEqual(['today', 'in 6 days', null]);
  expect(countdown('2026-02-01', 'fine', now)).toBe(null);
});

test('history is laid out with a line for each year gone, and only what is near is found', () => {
  const music = monthly(
    'Waveform Music',
    ['2025-11-09', '2025-12-09', '2026-01-09'],
    '13.99',
  );
  const laid = layOut(historyOf(board('2026-02-03', [], music)), '2026');
  expect(
    laid.placed.map((p) =>
      'year' in p ? [p.year, p.top] : [p.row.day, p.top],
    ),
  ).toEqual([
    ['2025', 0],
    ['2025-11-09', 36],
    ['2025-12-09', 78],
    ['2026', 120],
    ['2026-01-09', 156],
  ]);
  expect([laid.height, laid.topOf.size]).toEqual([198, 3]);
  expect(within(laid, 40, 100)).toEqual([1, 3]);
  expect(within(laid, -600, -10)).toEqual([0, 0]);
  expect(within(laid, 0, 10_000)).toEqual([0, 5]);
  expect(within(laid, 160, 10_000)).toEqual([4, 5]);
});

test('how it was paid says no more than is known', () => {
  expect([
    paidFrom('automatic', '4417'),
    paidFrom('automatic', null),
    paidFrom('by_hand', null),
    paidFrom(undefined, null),
  ]).toEqual([
    'Bank · card 4417',
    'Bank · direct debit',
    'Bank · paid by hand',
    'Bank',
  ]);
});

test('what was marked paid is not still to leave, unless they say it is', () => {
  const choices: Choice[] = [
    {
      anchors: ['late'],
      at: at('2026-02-02'),
      kind: 'paid',
      date: '2026-02-01',
      items: ['late'],
    },
  ];
  const evidence = [bill('late', '2026-01-10', '2026-02-01', '$86.20')];
  expect(
    expectedBy(board('2026-02-03', evidence, [], choices), '2026-03-03'),
  ).toEqual({ sums: [], unknown: 0, repeats: 0 });
  const again = {
    ...bill('again', '2026-02-03', '2026-02-01', '$86.20'),
    facts: evidence[0]!.facts,
  };
  expect(
    expectedBy(
      board('2026-02-04', [...evidence, again], [], choices),
      '2026-03-03',
    ).sums,
  ).toEqual([{ cents: 8620, currency: 'AUD' }]);
});

test('what has no row is later or finished, and nothing is left out', () => {
  const b = boardOn('2026-03-19');
  const names = (list: { company: string }[]) => list.map((c) => c.company);
  const { later, finished } = restOf(b);
  expect([names(later), names(finished)]).toEqual([[], ['Quillon Plus']]);
  expect(
    [...dueRows(b).map((r) => r.c.company), ...names(finished)].sort(),
  ).toEqual(names(b.commitments).sort());
  expect(dueRows(boardOn('2026-02-03')).map((r) => r.c.company)).toContain(
    'Tallowwood Insurance',
  );
});
