import { expect, test } from 'vitest';
import {
  isComing,
  nearest,
  openFromMenu,
  type Place,
  reconcilePlace,
  stillShown,
  type TimelineSnapshot,
} from '../src/renderer/state/navigation.ts';
import { boardOn, find } from './commitments/world.ts';

const snap = (over: Partial<TimelineSnapshot> = {}): TimelineSnapshot => ({
  asking: ['a', 'b', 'c'],
  shown: ['a', 'b', 'c', 'd'],
  shows: 'needs',
  paid: new Map(),
  ...over,
});

test('nearest picks the next remaining item, or the previous one when the last leaves', () => {
  expect(nearest(['a', 'b', 'c'], 'b', ['a', 'c'])).toBe('c');
  expect(nearest(['a', 'b', 'c'], 'c', ['a', 'b'])).toBe('b');
  expect(nearest(['a', 'b', 'c'], 'a', ['b', 'c'])).toBe('b');
  expect(nearest(['a'], 'a', [])).toBeNull();
});

test('reconcilePlace opens the first needing row when nothing is open', () => {
  const place: Place = { open: null, shows: 'needs', held: null };
  const s = snap();
  expect(reconcilePlace(place, s, s, false, null)).toEqual({
    open: 'a',
    shows: 'needs',
    held: null,
  });
});

test('reconcilePlace follows a newly paid bill into everything', () => {
  const place: Place = { open: 'a', shows: 'needs', held: null };
  const prev = snap({ paid: new Map([['a', null]]) });
  const curr = snap({
    asking: ['b', 'c'],
    paid: new Map([['a', 'a@pay1']]),
  });
  expect(reconcilePlace(place, curr, prev, false, null)).toEqual({
    open: 'a@pay1',
    shows: 'everything',
    held: null,
  });
});

test('reconcilePlace moves to the nearest remaining row when an asking item is resolved', () => {
  const place: Place = { open: 'b', shows: 'needs', held: null };
  const prev = snap({ asking: ['a', 'b', 'c'] });
  const curr = snap({ asking: ['a', 'c'], shown: ['a', 'c'] });
  expect(reconcilePlace(place, curr, prev, false, null)).toEqual({
    open: 'c',
    shows: 'needs',
    held: null,
  });
});

test('reconcilePlace moves to the nearest shown row when archiving in everything view', () => {
  const place: Place = { open: 'd', shows: 'everything', held: null };
  const prev = snap({
    shows: 'everything',
    asking: ['a'],
    shown: ['a', 'b', 'c', 'd'],
  });
  const curr = snap({
    shows: 'everything',
    asking: ['a'],
    shown: ['a', 'b', 'c'],
  });
  expect(reconcilePlace(place, curr, prev, false, null)).toEqual({
    open: 'c',
    shows: 'everything',
    held: null,
  });
});

test('openFromMenu opens timeline rows on the timeline and finished commitments on their page', () => {
  const b = boardOn('2026-03-19');
  const council = find(b, 'Northbank City Council');
  const waveform = find(b, 'Waveform Music');
  const quillon = find(b, 'Quillon Plus');

  expect(isComing(waveform)).toBe(true);
  expect(isComing(quillon)).toBe(false);
  expect(stillShown('needs', council)).toBe('needs');
  expect(stillShown('needs', waveform)).toBe('everything');
  expect(stillShown('upcoming', waveform)).toBe('upcoming');

  expect(
    openFromMenu(b, waveform.id, {
      open: council.id,
      shows: 'needs',
      held: null,
    }),
  ).toEqual({
    page: 'timeline',
    place: { open: waveform.id, shows: 'everything', held: null },
  });

  expect(openFromMenu(b, quillon.id, null)).toEqual({
    page: 'commitment',
    commitment: quillon.id,
    showing: null,
  });
});
