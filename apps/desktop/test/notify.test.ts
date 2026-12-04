import { expect, test } from 'vitest';
import type { Choice } from '../src/core/commitments/actions.ts';
import { type Note, Notifier } from '../src/core/notify.ts';
import type { Board } from '../src/core/view.ts';
import { at } from './commitments/kit.ts';
import { boardOn, find } from './commitments/world.ts';

function make() {
  const shown: Note[] = [];
  return { shown, n: new Notifier((note) => shown.push(note)) };
}

const before = boardOn('2026-03-05 09:00');
const after = boardOn('2026-03-05 23:00');
const idOf = (b: Board, company: string): string => find(b, company).id;
const none: Board = { ...before, commitments: [] };

const snoozed = (company: string, when: string): Choice => {
  const c = find(boardOn(when), company);
  const [a] = c.actions.flatMap((x) => (x.kind === 'snooze' ? [x] : []));
  return {
    anchors: [...c.items, ...c.payments],
    at: at(when),
    kind: 'snooze',
    until: null,
    seen: a!.seen,
    deal: a!.deal,
  };
};

test('a new reason to need the person is said once, as the company and the card’s headline', () => {
  const { shown, n } = make();
  n.saw(before);
  n.saw(after);
  expect(shown).toEqual([
    {
      title: 'Tallowwood Insurance',
      body: 'Up $82.50 this year',
      open: idOf(after, 'Tallowwood Insurance'),
    },
  ]);
  n.saw(after);
  n.saw(boardOn('2026-03-06 09:00'));
  expect(shown).toHaveLength(1);
});

test('what already needs the person at the start is not news', () => {
  const { shown, n } = make();
  n.saw(after);
  n.saw(after);
  expect(shown).toEqual([]);
});

test('a snoozed bill is quiet until a new reason wakes it', () => {
  const { shown, n } = make();
  const nap = [snoozed('Fernlink', '2026-03-05 23:00')];
  n.saw(boardOn('2026-03-05 23:00', nap));
  expect(shown).toEqual([]);
  n.saw(boardOn('2026-04-12 09:00', nap));
  expect(shown.filter((s) => s.title === 'Fernlink')).toEqual([
    {
      title: 'Fernlink',
      body: 'Not seen in the bank yet',
      open: idOf(after, 'Fernlink'),
    },
  ]);
});

test('during a backlog nothing is said until it ends, and then once', () => {
  const { shown, n } = make();
  n.saw(none);
  n.arrived(100);
  n.saw(before);
  n.saw(after);
  expect(shown.map((s) => s.body)).toEqual([
    "100 new items. I'll tell you what needs you.",
  ]);
  n.settled();
  expect(shown.slice(1)).toEqual([
    { body: '5 things need you.', open: idOf(after, 'Northbank City Council') },
  ]);
  n.settled();
  expect(shown).toHaveLength(2);
});

test('the first read is a backlog with nothing said at its start', () => {
  const { shown, n } = make();
  n.saw(none);
  n.quietly();
  n.saw(after);
  expect(shown).toEqual([]);
  n.settled();
  expect(shown).toEqual([
    { body: '5 things need you.', open: idOf(after, 'Northbank City Council') },
  ]);
});

test('a backlog with one new reason says what it is', () => {
  const { shown, n } = make();
  n.saw(before);
  n.arrived(100);
  n.saw(after);
  n.settled();
  expect(shown.slice(1)).toEqual([
    {
      title: 'Tallowwood Insurance',
      body: 'Up $82.50 this year',
      open: idOf(after, 'Tallowwood Insurance'),
    },
  ]);
});

test('a backlog with nothing new ends quietly, and the next one is announced', () => {
  const { shown, n } = make();
  n.saw(after);
  n.arrived(100);
  n.settled();
  n.arrived(50);
  expect(shown).toHaveLength(2);
});

test('20 or fewer arrivals are quiet', () => {
  const { shown, n } = make();
  n.arrived(20);
  expect(shown).toEqual([]);
});
