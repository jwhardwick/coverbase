import { expect, test } from 'vitest';
import { sydney } from '../../simulator/src/time.ts';
import {
  addDays,
  addSpan,
  dayOf,
  daysBetween,
  span,
  startOfDay,
  zoneOf,
} from '../src/core/dates.ts';

test.each([
  ['2 days', 2, 'day'],
  ['at least 2 days', 2, 'day'],
  ['48 hours', 2, 'day'],
  ['two weeks', 2, 'week'],
  ['1 year', 1, 'year'],
  ['every 1 year', 1, 'year'],
  ['annually', 1, 'year'],
  ['a year', 1, 'year'],
  ['monthly', 1, 'month'],
  ['month', 1, 'month'],
  ['first 6 months', 6, 'month'],
  ['six months', 6, 'month'],
  ['quarterly', 3, 'month'],
  ['fortnightly', 2, 'week'],
  ['12-month', 12, 'month'],
  ['$19.99 monthly', 1, 'month'],
  ['$10.00 monthly', 1, 'month'],
  ['$495.10 yearly', 1, 'year'],
  ['$12 weekly', 1, 'week'],
  ['2026-03-16 monthly', 1, 'month'],
])('%s is %i %s', (text, n, unit) => {
  expect(span(text)).toEqual({ n, unit });
});

test.each(['', 'soon', '0 days', 'Professional'])(
  '"%s" is not a length of time',
  (text) => {
    expect(span(text)).toBeNull();
  },
);

test('zones are known by name', () => {
  expect(
    [
      'UTC',
      'Coordinated Universal Time',
      'All dates are in UTC',
      'Australia/Perth',
      'Sydney time',
      'the moon',
    ].map(zoneOf),
  ).toEqual(['UTC', 'UTC', 'UTC', 'Australia/Perth', 'Australia/Sydney', null]);
});

test('a day starts at midnight where it is', () => {
  expect(startOfDay('2026-03-20', 'UTC')).toBe(sydney('2026-03-20', '11:00'));
  expect(startOfDay('2026-03-20', 'Australia/Sydney')).toBe(
    sydney('2026-03-20', '00:00'),
  );
  expect(startOfDay('2026-04-06', 'Australia/Sydney')).toBe(
    sydney('2026-04-06', '00:00'),
  );
});

test('the same moment is a different day in another zone', () => {
  const t = Date.UTC(2026, 2, 22, 14, 30);
  expect([dayOf(t, 'UTC'), dayOf(t, 'Australia/Sydney')]).toEqual([
    '2026-03-22',
    '2026-03-23',
  ]);
});

test('days and spans are added on the calendar', () => {
  expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  expect(addSpan('2026-01-31', { n: 1, unit: 'month' })).toBe('2026-02-28');
  expect(addSpan('2025-08-28', { n: 6, unit: 'month' })).toBe('2026-02-28');
  expect(addSpan('2025-03-27', { n: 1, unit: 'year' })).toBe('2026-03-27');
  expect(addSpan('2026-03-01', { n: 2, unit: 'week' }, 2)).toBe('2026-03-29');
  expect(daysBetween('2026-02-28', '2026-03-11')).toBe(11);
});
