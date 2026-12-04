import { expect, test } from 'vitest';
import { priorityOf } from '../src/core/sorter.ts';

const known = {
  senders: new Set(['bills@grid.example']),
  watched: new Set(['tallowwood.example']),
};
const h = (
  from: string,
  subject: string,
  hasAttachment = false,
  headers: Record<string, string> = {},
) => ({ from, subject, headers, hasAttachment });
const bulk = { 'List-Unsubscribe': '<x>' };

test('soonest first: watched, known, money or deadline, attachment, plain, bulk', () => {
  const order = [
    h('Tallowwood <service@tallowwood.example>', 'Hello'),
    h('Grid <bills@grid.example>', 'Hello'),
    h('a@b.example', 'Your bill is due'),
    h('a@b.example', 'Photos', true),
    h('a@b.example', 'Lunch?'),
    h('a@b.example', 'Our newsletter', false, bulk),
  ].map((x) => priorityOf(x, known));
  expect(order).toEqual([...order].sort((a, b) => a - b));
  expect(new Set(order).size).toBe(6);
});

test('bulk mail stays last even when it talks about money', () => {
  expect(
    priorityOf(
      h('shop@x.example', 'Final days: 50% off your bill', true, bulk),
      known,
    ),
  ).toBeGreaterThan(priorityOf(h('a@b.example', 'Lunch?'), known));
});

test('a known company is not treated as bulk because of its unsubscribe link', () => {
  expect(
    priorityOf(h('Grid <bills@grid.example>', 'Statement', false, bulk), known),
  ).toBe(priorityOf(h('bills@grid.example', 'Hi'), known));
});

test('a subdomain of a watched company counts, a lookalike does not', () => {
  const at = (from: string) => priorityOf(h(from, 'x'), known);
  expect(at('n@mail.tallowwood.example')).toBe(at('s@tallowwood.example'));
  expect(at('n@nottallowwood.example')).toBe(at('a@b.example'));
});

test.each([
  'Invoice 42',
  'Your trial ends soon',
  'Payment due Friday',
  'Renewal offer',
  'Rates notice',
  'Action needed',
  'Price change',
  'Total $12.40',
])('%s reads as money or a deadline', (s) => {
  expect(priorityOf(h('a@b.example', s), known)).toBeLessThan(
    priorityOf(h('a@b.example', 'Photos', true), known),
  );
});
