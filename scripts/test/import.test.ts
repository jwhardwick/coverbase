import { expect, test } from 'vitest';
import { outsideOnly, patternFrom } from '../import-pattern.ts';

const txn = (
  id: string,
  category: string | null,
  cents: number,
  createdAt: string,
) => ({
  id,
  attributes: {
    description: 'Quartz Lane Cafe',
    amount: { valueInBaseUnits: cents },
    createdAt,
  },
  relationships: { category: { data: category ? { id: category } : null } },
});

test('only category, how often, rounded amounts and invented names come out', () => {
  const p = patternFrom([
    txn('a', 'restaurants-and-cafes', -1873, '2025-01-05T10:00:00+11:00'),
    txn('b', 'restaurants-and-cafes', -4112, '2025-02-05T10:00:00+11:00'),
    txn('c', 'restaurants-and-cafes', -950, '2025-02-25T10:00:00+11:00'),
    txn('d', null, 250000, '2025-02-01T10:00:00+11:00'),
  ]);
  expect(p.categories).toEqual([
    {
      name: 'income',
      perMonth: 1,
      cents: [250000, 250000],
      merchants: ['Payer 1'],
      income: true,
    },
    {
      name: 'restaurants-and-cafes',
      perMonth: 2,
      cents: [1000, 4000],
      merchants: ['restaurants-and-cafes 1', 'restaurants-and-cafes 2'],
    },
  ]);
  expect(JSON.stringify(p)).not.toMatch(/quartz/i);
});

test('an export inside the repo is refused', () => {
  expect(() => outsideOnly('/repo/data/up.json', '/repo')).toThrow(
    'outside the repo',
  );
  expect(() => outsideOnly('/repo/../repo/up.json', '/repo')).toThrow(
    'outside the repo',
  );
  expect(outsideOnly('/home/me/up.json', '/repo')).toBe('/home/me/up.json');
  expect(outsideOnly('/repo-other/up.json', '/repo')).toBe(
    '/repo-other/up.json',
  );
});
