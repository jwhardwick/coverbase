import { expect, test } from 'vitest';
import {
  COLOURS,
  foundFor,
  give,
  logoFor,
  picked,
  type SavedLogo,
} from '../../src/core/commitments/logos.ts';

const same = (id: string) => id;
const row = (
  id: number,
  anchors: string[],
  over: Partial<SavedLogo> = {},
): SavedLogo => ({
  id,
  anchors,
  colour: 'teal',
  mark: null,
  by: 'model',
  ...over,
});
const of = (...items: string[]) => ({ items, payments: [] });

test('a logo is found by any item or payment', () => {
  const saved = [row(1, ['p', 'q'])];
  expect(logoFor({ items: ['a'], payments: ['p'] }, saved, same)?.id).toBe(1);
  expect(logoFor({ items: ['q'], payments: [] }, saved, same)?.id).toBe(1);
  expect(logoFor({ items: ['a'], payments: ['b'] }, saved, same)).toBeNull();
});

test('it follows what took the place of a payment', () => {
  const now = (id: string) => (id === 'held' ? 'settled' : id);
  expect(
    logoFor({ items: [], payments: ['settled'] }, [row(1, ['held'])], now)?.id,
  ).toBe(1);
});

test("a person's wins, then the oldest", () => {
  const saved = [row(1, ['a']), row(2, ['a']), row(3, ['a'], { by: 'person' })];
  expect(logoFor(of('a'), saved, same)?.id).toBe(3);
  expect(logoFor(of('a'), saved.slice(0, 2), same)?.id).toBe(1);
});

test('of two a person chose, the latest wins', () => {
  expect(
    logoFor(
      of('a'),
      [row(1, ['a'], { by: 'person' }), row(2, ['a'], { by: 'person' })],
      same,
    )?.id,
  ).toBe(2);
});

test('each new commitment takes the least used colour, ties to the first', () => {
  const all = Array.from({ length: 13 }, (_, n) => of(`i${n}`));
  expect(give(all, [], same).map((l) => l.colour)).toEqual([
    ...COLOURS,
    COLOURS[0],
  ]);
});

test('one that has a logo is given nothing', () => {
  const saved = [row(1, ['a'])];
  expect(give([of('a')], saved, same)).toEqual([]);
  expect(give([of('a'), of('b')], saved, same).map((l) => l.colour)).toEqual([
    'blue',
  ]);
});

test('colours of commitments that are gone do not count', () => {
  expect(
    give([of('b')], [row(1, ['gone'])], same).map((l) => l.colour),
  ).toEqual(['teal']);
});

test('a commitment that splits keeps its logo in both parts', () => {
  expect(give([of('a'), of('b')], [row(1, ['a', 'b'])], same)).toEqual([]);
});

test('what is given is tied to every item and payment, and has no mark yet', () => {
  expect(give([{ items: ['a', 'b'], payments: ['p'] }], [], same)).toEqual([
    { anchors: ['a', 'b', 'p'], colour: 'teal', mark: null, by: 'model' },
  ]);
});

const icon = { type: 'icon', icon: 'fitness' } as const;
const initials = { type: 'initials' } as const;

test('the person picks initials, and can go back to what was found', () => {
  const found = row(1, ['a'], { mark: icon });
  const first = picked(of('a'), 'initials', [found], same)!;
  expect(first).toEqual({
    anchors: ['a'],
    colour: 'teal',
    mark: initials,
    by: 'person',
  });
  const then = [found, { ...first, id: 2 }];
  expect(logoFor(of('a'), then, same)?.mark).toEqual(initials);
  expect(foundFor(of('a'), then, same)).toBe('fitness');
  const back = picked(of('a'), 'found', then, same)!;
  expect(logoFor(of('a'), [...then, { ...back, id: 3 }], same)?.mark).toEqual(
    icon,
  );
});

test('picking what is already shown, or what was never found, saves nothing', () => {
  expect(
    picked(of('a'), 'found', [row(1, ['a'], { mark: icon })], same),
  ).toBeNull();
  expect(
    picked(of('a'), 'found', [row(1, ['a'], { mark: initials })], same),
  ).toBeNull();
  expect(
    picked(of('a'), 'initials', [row(1, ['a'], { mark: initials })], same),
  ).toBeNull();
  expect(picked(of('a'), 'initials', [], same)).toBeNull();
});
