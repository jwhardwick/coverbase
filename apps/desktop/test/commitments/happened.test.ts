import { expect, test } from 'vitest';
import { findingsOf } from '../../src/core/commitments/findings.ts';
import type { Group } from '../../src/core/commitments/group.ts';
import { happenedOf, varies } from '../../src/core/commitments/happened.ts';
import { recordOf } from '../../src/core/commitments/record.ts';
import { build } from './grouping.ts';
import { at, fact, item, monthly, pay, usd } from './kit.ts';
import {
  brightgrid,
  fernlink,
  groupOf,
  marlo,
  rates,
  tallowwood,
} from './stories.ts';

const happened = (g: Group, when: string, bank = at(when)) => {
  const r = recordOf(g, null, at(when), bank);
  return happenedOf(g, r, findingsOf(g, r, at(when), bank), at(when));
};
const types = (g: Group, when: string) => happened(g, when).map((h) => h.type);
const keys = (g: Group, when: string) => happened(g, when).map((h) => h.key);

test('each thing that can happen', () => {
  expect(types(tallowwood.group(), '2026-03-06')).toEqual(['rise']);
  expect(
    types(
      tallowwood.group(tallowwood.offer, tallowwood.problem),
      '2026-03-30',
    )[0],
  ).toBe('failed');
  expect(types(marlo.group(), '2026-03-06')).toEqual(['trial']);
  expect(types(rates.group(), '2026-02-20')).toEqual(['due']);
  expect(types(rates.group(), '2026-03-05')).toEqual(['overdue']);
  expect(
    types(
      marlo.group(
        [marlo.welcome, marlo.cancelled, marlo.receipt],
        [marlo.charge],
      ),
      '2026-03-24',
    ),
  ).toEqual(['charged_anyway']);
  expect(types(fernlink.group(), '2026-02-10')).toContain('rise');
});

test('nothing happens to what is stopped and watched, or closed', () => {
  expect(types(brightgrid.group(true, false), '2026-02-10')).toEqual([]);
  expect(types(brightgrid.group(true, true), '2026-09-01')).toEqual([]);
});

test('an automatic one expected by now is late, with or without a bill', () => {
  expect(
    types(
      groupOf(
        'W',
        [],
        monthly('W', ['2025-11', '2025-12', '2026-01'], '04', '13.99'),
      ),
      '2026-02-12',
    ),
  ).toEqual(['late']);
  const bill = item('b', '2026-02-01', 'X <help@x.example>', 'bill', [
    fact('amount_due', '$20.00'),
    fact('due_date', '2026-02-10'),
    fact('paid_by', 'automatic'),
  ]);
  expect(types(groupOf('X', [bill], []), '2026-02-20')).toEqual(['late']);
});

test('by hand and expected by now is overdue, with no bill', () => {
  const past = ['2025-11-04', '2025-12-04', '2026-01-04'].map((d) =>
    pay('H', d, '13.99', { cardSuffix: null }),
  );
  expect(types(groupOf('H', [], past), '2026-02-12')).toEqual(['overdue']);
});

test('two answers, and an amount nobody has said', () => {
  const two = item('b', '2026-03-01', 'X <help@x.example>', 'bill', [
    fact('amount_due', '$20.00', { part: 'a.pdf' }),
    fact('amount_due', '$25.00', { part: 'b.pdf' }),
    fact('due_date', '2026-03-20'),
    fact('paid_by', 'automatic'),
  ]);
  expect(types(groupOf('X', [two], []), '2026-03-05')).toEqual(['two_answers']);
  const none = item('b', '2026-03-01', 'X <help@x.example>', 'bill', [
    fact('due_date', '2026-03-20'),
    fact('paid_by', 'by_hand'),
  ]);
  expect(types(groupOf('X', [none], []), '2026-03-05')).toEqual([
    'unknown',
    'due',
  ]);
});

test('an amount over a fifth above the most in a year is a jump, only where amounts vary', () => {
  const grid = (last: string) =>
    groupOf(
      'G',
      [
        item('b', '2026-02-10', 'G <a@g.example>', 'bill', [
          fact('amount_due', last),
          fact('due_date', '2026-02-24'),
          fact('paid_by', 'automatic'),
        ]),
      ],
      brightgrid.past,
    );
  expect(types(grid('$171.12'), '2026-02-12')).not.toContain('jump');
  expect(types(grid('$171.13'), '2026-02-12')).toContain('jump');
  expect(types(tallowwood.group(), '2026-03-06')).not.toContain('jump');
});

test('amounts vary when no two of the last three match', () => {
  expect([
    varies(brightgrid.group(false, false)),
    varies(rates.group()),
    varies(fernlink.group()),
  ]).toEqual([true, false, false]);
  expect(
    varies(groupOf('T', [], monthly('T', ['2026-01', '2026-02'], '04', '5'))),
  ).toBe(false);
  const abroad = ['30.87', '31.42', '31.31'].map((a, i) =>
    pay('F', `2026-0${i + 1}-26`, a, usd('20')),
  );
  expect(varies(groupOf('F', [], abroad))).toBe(false);
});

test('a settled payment under a new id changes no key', () => {
  const group = (id: string) =>
    groupOf(
      'T',
      [],
      [
        pay('T', '2025-12-04', '5'),
        pay('T', '2026-01-04', '5'),
        pay('T', '2026-02-04', '9', { id }),
      ],
    );
  expect(keys(group('held'), '2026-02-10')).toHaveLength(1);
  expect(keys(group('held'), '2026-02-10')).toEqual(
    keys(group('settled'), '2026-02-10'),
  );
});

test('a key says which one it is: a new price, a new date or a new amount is another', () => {
  const dearer = {
    ...tallowwood.offer,
    facts: tallowwood.offer.facts.map((f) =>
      f.kind === 'amount_due' ? fact('amount_due', '$520.00') : f,
    ),
  };
  expect(keys(tallowwood.group(dearer), '2026-03-06')).not.toEqual(
    keys(tallowwood.group(), '2026-03-06'),
  );
  expect(
    keys(rates.group([rates.notice, rates.reminder]), '2026-03-12'),
  ).not.toEqual(keys(rates.group(), '2026-03-12'));
  expect(keys(rates.group(), '2026-03-12')).toEqual(
    keys(rates.group(), '2026-03-05'),
  );
});

test('what is worse comes first', () => {
  const two = { ...tallowwood.problem, facts: [...tallowwood.problem.facts] };
  expect(types(tallowwood.group(tallowwood.offer, two), '2026-03-30')).toEqual([
    'failed',
    'rise',
  ]);
});

test('it says when it was known', () => {
  expect(happened(tallowwood.group(), '2026-03-06')[0]!.at).toBe(
    tallowwood.offer.at,
  );
  expect(
    happened(
      groupOf(
        'W',
        [],
        monthly('W', ['2025-11', '2025-12', '2026-01'], '04', '13.99'),
      ),
      '2026-02-12',
    )[0]!.at,
  ).toBeNull();
});

test('nothing is late before the bank has been read', () => {
  expect(happened(rates.group(), '2026-03-05', 0)).toEqual([]);
});

test('a commitment carries what happened to it', () => {
  const now = at('2026-03-06');
  const built = build({
    evidence: [tallowwood.offer],
    payments: [tallowwood.lastYear],
    choices: [],
    same: () => true,
    now,
    bankSeenTo: now,
  });
  expect(built.commitments.map((c) => c.happened.map((h) => h.type))).toEqual([
    ['rise'],
  ]);
});
