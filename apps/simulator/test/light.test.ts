import { expect, test } from 'vitest';
import { brightgrid, framewell, quillon } from '../src/stories/light.ts';
import { sydney, sydneyDate } from '../src/time.ts';
import { driver } from './driver.ts';

const since = sydney('2026-02-02');

test('Quillon: started and cancelled a minute apart, never charged', () => {
  const d = driver([quillon]);
  d.go('2026-04-12');
  const [start, stop] = d.inbox();
  expect([sydneyDate(start!.at), stop!.at - start!.at]).toEqual([
    '2026-03-03',
    53_000,
  ]);
  expect(stop!.text).toContain('3 April 2026');
  expect(d.world.txns()).toEqual([]);
});

test('Framewell: US$20.00 on the 26th, settling at another amount than was held', () => {
  const d = driver([framewell]);
  d.go('2026-02-26', '23:00');
  const held = d.charges('Framewell').at(-1)!;
  expect([held.status, held.foreign, sydneyDate(held.createdAt)]).toEqual([
    'HELD',
    { currency: 'USD', cents: -2000 },
    '2026-02-26',
  ]);
  d.go('2026-03-02');
  const settled = d.charges('Framewell').at(-1)!;
  expect([settled.id, settled.status, settled.hold]).toEqual([
    held.id,
    'SETTLED',
    { cents: held.cents },
  ]);
  expect(settled.cents).not.toBe(held.cents);
});

test('Framewell: in March the held payment comes back under a new id', () => {
  const d = driver([framewell]);
  d.go('2026-03-26', '23:00');
  const held = d.charges('Framewell').at(-1)!;
  d.go('2026-03-30');
  const all = d.charges('Framewell');
  expect(all.some((t) => t.id === held.id)).toBe(false);
  expect(all.at(-1)).toMatchObject({
    status: 'SETTLED',
    createdAt: held.createdAt,
  });
});

test('Framewell: the only notice is a receipt, and cancelling stops it', () => {
  const d = driver([framewell]);
  d.go('2026-03-01');
  expect(
    d
      .inbox()
      .filter((m) => m.at > since)
      .map((m) => /receipt/i.test(m.subject)),
  ).toEqual([true]);
  d.press('framewell', 'cancel');
  d.go('2026-04-12');
  expect(
    d.charges('Framewell').filter((t) => t.createdAt > sydney('2026-03-01')),
  ).toEqual([]);
});

test('Brightgrid: a final bill after moving to another company', () => {
  const d = driver([brightgrid]);
  expect(
    d
      .inbox()
      .some(
        (m) => sydneyDate(m.at) === '2026-01-16' && m.from.includes('Kelpie'),
      ),
  ).toBe(true);
  d.go('2026-02-09', '23:00');
  expect(d.inbox().at(-1)!.text).toContain('$84.15');
  d.go('2026-02-25');
  expect(d.charges('Brightgrid Energy').at(-1)).toMatchObject({ cents: -8415 });
  expect(sydneyDate(d.charges('Brightgrid Energy').at(-1)!.createdAt)).toBe(
    '2026-02-24',
  );
  d.go('2026-04-12');
  expect(d.charges('Brightgrid Energy').at(-1)!.cents).toBe(-8415);
  expect(d.charges('Kelpie Energy').length).toBeGreaterThan(1);
});

test.each([
  'Why was I charged $84.15? I moved in January.',
  'I already left, please cancel this',
  'Can you reduce this?',
])('Brightgrid explains when asked: %s', (text) => {
  const d = driver([brightgrid]);
  d.go('2026-02-25', '10:00');
  d.send('help@brightgrid.example', text);
  d.go('2026-02-27');
  expect(d.inbox().at(-1)!.text).toContain('final bill');
});
