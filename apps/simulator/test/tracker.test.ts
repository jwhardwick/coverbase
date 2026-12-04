import { expect, test } from 'vitest';
import { tracker } from '../src/stories/tracker.ts';
import { sydney } from '../src/time.ts';
import { driver } from './driver.ts';

const DAY = 24 * 3600_000;
const run = () => driver([tracker]);
const FEB = Date.UTC(2026, 1, 14, 14, 0);
const MAR = Date.UTC(2026, 2, 14, 14, 0);
const bills = (d: ReturnType<typeof run>) =>
  d
    .charges('TrailPing')
    .filter((t) => t.createdAt > sydney('2026-02-02'))
    .map((t) => [t.createdAt, t.cents]);

test('history holds two short active spells and one still running for 44 days', () => {
  const d = run();
  const events = d
    .inbox()
    .filter((m) => /now active|paused/i.test(m.subject))
    .map((m) => [/active/i.test(m.subject), m.at] as const);
  expect(events.map(([on]) => on)).toEqual([true, false, true, false, true]);
  const t = events.map(([, at]) => at);
  expect(
    [t[1]! - t[0]!, t[3]! - t[2]!].map((x) => Math.round(x / DAY)),
  ).toEqual([19, 26]);
  expect(Math.round((sydney('2026-02-02', '00:00') - t[4]!) / DAY)).toBe(44);
});

test('past invoices follow whether it was on', () => {
  const d = run();
  const months = (cents: number) =>
    d
      .charges('TrailPing')
      .filter((t) => t.cents === cents)
      .map((t) => new Date(t.createdAt).toISOString().slice(0, 7));
  expect(months(-3400)).toEqual(['2024-12', '2025-10', '2026-01']);
  expect(months(-500)).toHaveLength(21);
});

test('left on: $34.00 each month', () => {
  const d = run();
  d.go('2026-04-12');
  expect(bills(d)).toEqual([
    [FEB, -3400],
    [MAR, -3400],
  ]);
});

test('the 14th in UTC is the 15th in Sydney', () => {
  const d = run();
  d.go('2026-02-14', '23:59');
  expect(bills(d)).toEqual([]);
  d.go('2026-02-15', '01:00');
  expect(bills(d)).toEqual([[FEB, -3400]]);
});

test('paused before the 14th: $5.00, with a mail about SOS', () => {
  const d = run();
  d.go('2026-02-10');
  expect(d.page('trailping')!.warning).toContain('SOS');
  d.press('trailping', 'pause');
  expect(d.inbox().at(-1)!.subject).toMatch(/paused.*SOS/i);
  d.go('2026-02-16');
  expect(bills(d)).toEqual([[FEB, -500]]);
});

test('it can be resumed, but not paused twice in one billing cycle', () => {
  const d = run();
  d.go('2026-02-05');
  d.press('trailping', 'pause');
  d.press('trailping', 'resume');
  d.press('trailping', 'pause');
  expect(d.world.notice).toContain('once per billing cycle');
  expect(d.page('trailping')!.buttons.map((b) => b.id)).toEqual(['pause']);
  d.go('2026-02-16');
  expect(bills(d)).toEqual([[FEB, -3400]]);
  d.press('trailping', 'pause');
  d.go('2026-03-16');
  expect(bills(d)).toEqual([
    [FEB, -3400],
    [MAR, -500],
  ]);
});

test('replies are told nobody reads them', () => {
  const d = run();
  d.send('noreply@trailping.example', 'Please pause it');
  expect(d.inbox().at(-1)!.text).toContain('not monitored');
});
