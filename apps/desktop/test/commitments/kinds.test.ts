import { expect, test } from 'vitest';
import {
  grownKinds,
  type Kind,
  kindFor,
  kindUnasked,
  type SavedKind,
} from '../../src/core/commitments/kinds.ts';

const same = (id: string) => id;
const of = (...items: string[]) => ({ items, payments: [] });
const row = (
  id: number,
  anchors: string[],
  kind: Kind | null,
  withMail = false,
): SavedKind => ({ id, anchors, kind, withMail });

test('a kind is found by any item or payment, and not by others', () => {
  const saved = [row(1, ['p', 'm'], 'optional')];
  expect([
    kindFor({ items: [], payments: ['p'] }, saved, same)?.kind,
    kindFor(of('m'), saved, same)?.kind,
    kindFor(of('x'), saved, same),
  ]).toEqual(['optional', 'optional', null]);
});

test('one given with mail wins, then the latest', () => {
  expect(
    kindFor(
      of('a'),
      [row(1, ['a'], 'optional', true), row(2, ['a'], 'locked_in')],
      same,
    )?.kind,
  ).toBe('optional');
  expect(
    kindFor(
      of('a'),
      [row(1, ['a'], 'optional'), row(2, ['a'], 'locked_in')],
      same,
    )?.kind,
  ).toBe('locked_in');
});

test('not sure is an answer', () => {
  expect(
    kindUnasked({ items: [], payments: ['p'] }, [row(1, ['p'], null)], same),
  ).toBe(false);
  expect(
    kindUnasked({ items: [], payments: ['q'] }, [row(1, ['p'], null)], same),
  ).toBe(true);
});

test('it is asked again at the first item and only then', () => {
  const before = [row(1, ['p'], 'optional')];
  expect(kindUnasked({ items: ['m'], payments: ['p'] }, before, same)).toBe(
    true,
  );
  expect(
    kindUnasked(
      { items: ['m', 'n'], payments: ['p'] },
      [...before, row(2, ['p', 'm'], null, true)],
      same,
    ),
  ).toBe(false);
});

test('it follows what took the place of a payment', () => {
  expect(
    kindFor(
      { items: [], payments: ['new'] },
      [row(1, ['held'], 'optional')],
      (id) => (id === 'held' ? 'new' : id),
    )?.kind,
  ).toBe('optional');
});

test('a kind is tied to whatever its bill gains, so each part keeps it when the bill splits', () => {
  expect(
    grownKinds(
      [{ items: ['a', 'b'], payments: ['p'] }],
      [row(1, ['a'], 'optional', true)],
      same,
    ),
  ).toEqual([{ id: 1, anchors: ['a', 'b', 'p'] }]);
  expect(
    grownKinds([of('a')], [row(1, ['a'], 'optional', true)], same),
  ).toEqual([]);
});
