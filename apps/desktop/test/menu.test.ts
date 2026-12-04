import { expect, test } from 'vitest';
import type { Commitment } from '../src/core/commitments/build.ts';
import { type Entry, menuOf } from '../src/core/menu.ts';
import type { Board, View } from '../src/core/view.ts';
import { needsYou } from '../src/present/state.ts';
import { at } from './commitments/kit.ts';
import { boardOn } from './commitments/world.ts';

const day = boardOn('2026-03-05 23:00');
const calm = day.commitments.filter((c) => !needsYou(c));
const asking = day.commitments.filter(needsYou);
const only = (keep: (c: Commitment) => boolean): Board => ({
  ...day,
  commitments: [...calm, ...asking.filter(keep)],
});

const view = (
  over: Partial<View> = {},
  mail: Partial<View['mail']> = {},
): View => ({
  time: at('2026-03-05 23:00'),
  connected: true,
  lastChecked: at('2026-03-05 22:30'),
  modelReachable: true,
  progress: null,
  mail: {
    address: null,
    messages: 0,
    lastChecked: at('2026-03-05 22:30'),
    failing: false,
    ...mail,
  },
  bank: { payments: 0, lastChecked: at('2026-03-05 22:30'), failing: false },
  firstRead: { done: true, mail: 0, money: 0, commitments: 0, reading: null },
  signer: null,
  ...over,
});

const said = (e: Entry): string =>
  e.kind === 'line' ? '—' : e.label.replace(/\s+(am|pm)/, ' $1');
const watched = calm.filter((c) => c.record.state !== 'closed').length;
const idOf = (company: string): string =>
  day.commitments.find((c) => c.company === company)!.id;

test('when nothing needs the person, the menu says so and has no number', () => {
  const bar = menuOf(
    only(() => false),
    view(),
  );
  expect(bar.count).toBe(0);
  expect(bar.first).toBe('Nothing needs you');
  expect(bar.entries.map(said)).toEqual([
    'Nothing needs you',
    '—',
    `Up to date · checked 10:30 pm · ${watched} watched`,
    'Open CoverBase',
    'Quit',
  ]);
  expect(bar.entries.map((e) => e.kind)).toEqual([
    'say',
    'line',
    'say',
    'open',
    'quit',
  ]);
});

test('two that need the person are listed, the most urgent first, each with the card’s headline', () => {
  const bar = menuOf(
    only((c) =>
      ['Tallowwood Insurance', 'Northbank City Council'].includes(c.company),
    ),
    view(),
  );
  expect(bar.count).toBe(2);
  expect(bar.first).toBe('2 need you');
  expect(bar.entries.map(said).slice(0, 4)).toEqual([
    '2 need you',
    'Northbank City Council: 5 days overdue',
    'Tallowwood Insurance: Up $82.50 this year',
    '—',
  ]);
  expect(bar.entries.slice(1, 3)).toEqual([
    {
      kind: 'open',
      label: 'Northbank City Council: 5 days overdue',
      id: idOf('Northbank City Council'),
    },
    {
      kind: 'open',
      label: 'Tallowwood Insurance: Up $82.50 this year',
      id: idOf('Tallowwood Insurance'),
    },
  ]);
  expect(bar.entries.at(-2)).toEqual({
    kind: 'open',
    label: 'Open CoverBase',
    id: null,
  });
});

test('one is said in the singular', () => {
  expect(
    menuOf(
      only((c) => c.company === 'Fernlink'),
      view(),
    ).first,
  ).toBe('1 needs you');
});

test('a new bill, with nothing wrong with it, is neither counted nor listed', () => {
  const bar = menuOf(day, view());
  expect(bar.count).toBe(5);
  expect(bar.entries.map(said).slice(0, 7)).toEqual([
    '5 need you',
    'Northbank City Council: 5 days overdue',
    'Alder Street Owners: Due Fri 20 Mar · in 15 days',
    'Marlo Office: Free trial ends Sun 22 Mar',
    'Tallowwood Insurance: Up $82.50 this year',
    'Fernlink: Up $10.00 a month',
    '—',
  ]);
});

test('of seven, five are shown and the last line opens the first of the rest', () => {
  const later = boardOn('2026-04-13 23:00');
  const bar = menuOf(later, view({ time: later.now }));
  expect(bar.count).toBe(7);
  expect(bar.entries.map(said).slice(0, 8)).toEqual([
    '7 need you',
    'Northbank City Council: 44 days overdue',
    'Alder Street Owners: 24 days overdue',
    'Pebble Mobile: Not seen in the bank yet',
    'Tallowwood Insurance: Not seen in the bank yet',
    'Fernlink: Not seen in the bank yet',
    'and 2 more',
    '—',
  ]);
  expect(bar.entries[6]).toEqual({
    kind: 'open',
    label: 'and 2 more',
    id: later.commitments.find((c) => c.company === 'Ironbark Climbing')!.id,
  });
});

test('the line under them has the words of the window’s status line', () => {
  const line = (v: View | null) =>
    said(
      menuOf(
        only(() => false),
        v,
      ).entries[2]!,
    );
  expect(line(view())).toBe(
    `Up to date · checked 10:30 pm · ${watched} watched`,
  );
  expect(line(view({ progress: { read: 120, total: 446 } }))).toBe(
    'Reading 120 of 446',
  );
  expect(
    line(view({ modelReachable: false, progress: { read: 120, total: 446 } })),
  ).toBe("Model isn't answering · 326 new mails waiting");
  expect(line(view({ connected: false }, { failing: true }))).toBe(
    "Mail isn't answering · last answered 10:30 pm",
  );
  expect(line(view({ lastChecked: null }))).toBe('Checking mail and bank');
  expect(line(null)).toBe('Checking mail and bank');
});

test('before there is a board, nothing is listed', () => {
  const bar = menuOf(null, null);
  expect(bar.count).toBe(0);
  expect(bar.entries.map(said)).toEqual([
    'Nothing needs you',
    '—',
    'Checking mail and bank',
    'Open CoverBase',
    'Quit',
  ]);
});
