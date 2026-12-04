import { expect, test } from 'vitest';
import {
  addBusinessDays,
  nextMidnight,
  sydney,
  toBusinessHours,
} from '../src/time.ts';

test('offset changes with daylight saving', () => {
  expect(sydney('2026-03-23', '01:30')).toBe(Date.UTC(2026, 2, 22, 14, 30));
  expect(sydney('2026-04-07', '00:30')).toBe(Date.UTC(2026, 3, 6, 14, 30));
});
test('time defaults to nine in the morning', () => {
  expect(sydney('2026-02-02')).toBe(Date.UTC(2026, 1, 1, 22, 0));
});
test('the 25-hour day still ends at midnight', () => {
  expect(
    nextMidnight(sydney('2026-04-05', '00:00')) - sydney('2026-04-05', '00:00'),
  ).toBe(25 * 3600_000);
});
test('business days skip weekends and Easter', () => {
  expect(addBusinessDays(sydney('2026-04-02', '10:00'), 1)).toBe(
    sydney('2026-04-07', '10:00'),
  );
  expect(addBusinessDays(sydney('2026-02-06', '10:00'), 2)).toBe(
    sydney('2026-02-10', '10:00'),
  );
});
test('out of hours moves to the next opening', () => {
  expect(toBusinessHours(sydney('2026-02-07', '20:00'))).toBe(
    sydney('2026-02-09', '09:00'),
  );
  expect(toBusinessHours(sydney('2026-02-09', '05:00'))).toBe(
    sydney('2026-02-09', '09:00'),
  );
  expect(toBusinessHours(sydney('2026-02-09', '17:00'))).toBe(
    sydney('2026-02-10', '09:00'),
  );
  expect(toBusinessHours(sydney('2026-02-09', '11:20'))).toBe(
    sydney('2026-02-09', '11:20'),
  );
});
