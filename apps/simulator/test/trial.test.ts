import { expect, test } from 'vitest';
import { trial } from '../src/stories/trial.ts';
import { sydney } from '../src/time.ts';
import { driver } from './driver.ts';

const run = () => driver([trial]);
const CHARGE = Date.UTC(2026, 2, 22, 14, 30);
const charged = (d: ReturnType<typeof run>) =>
  d.charges('Marlo Office').map((t) => [t.createdAt, t.cents]);
const confirmations = (d: ReturnType<typeof run>) =>
  d.inbox().filter((m) => /cancelled/i.test(m.subject)).length;
const end = (d: ReturnType<typeof run>) => d.go('2026-04-12', '23:00');

test('it starts on 23 February and says when it will charge, in UTC', () => {
  const d = run();
  expect(d.page('marlo')).toBeNull();
  d.go('2026-02-23', '23:00');
  const m = d.inbox().at(-1)!;
  for (const want of [
    'March 22, 2026',
    '169.00',
    'at least 2 days before',
    'Coordinated Universal Time',
  ])
    expect(m.text).toContain(want);
});

test('ignored: it charges on 23 March, Sydney time', () => {
  const d = run();
  end(d);
  expect(charged(d)).toEqual([[CHARGE, -16900]]);
  expect(CHARGE).toBe(sydney('2026-03-23', '01:30'));
});

test('cancelled just before the cut-off: confirmed and not charged', () => {
  const d = run();
  d.go('2026-03-21', '01:29');
  d.press('marlo', 'cancel');
  expect(confirmations(d)).toBe(1);
  end(d);
  expect(charged(d)).toEqual([]);
});

test('just after the cut-off it is too late', () => {
  const d = run();
  d.go('2026-03-21', '01:31');
  d.press('marlo', 'cancel');
  expect([d.world.notice, confirmations(d)]).toEqual([
    expect.stringContaining('too late'),
    0,
  ]);
  end(d);
  expect(charged(d)).toEqual([[CHARGE, -16900]]);
});

test('outcome: confirmed but charged anyway', () => {
  const d = run();
  d.go('2026-03-01');
  d.setting('trial', 'outcome', 'charged');
  d.press('marlo', 'cancel');
  end(d);
  expect([confirmations(d), charged(d)]).toEqual([1, [[CHARGE, -16900]]]);
});

test('outcome: confirmed on screen only', () => {
  const d = run();
  d.go('2026-03-01');
  d.setting('trial', 'outcome', 'silent');
  d.press('marlo', 'cancel');
  expect(d.world.notice).toContain('cancelled');
  end(d);
  expect([confirmations(d), charged(d)]).toEqual([0, []]);
});

test('an outcome that does not exist is refused', () => {
  expect(() => run().setting('trial', 'outcome', 'explode')).toThrow(
    'no such choice',
  );
});

test('mail cannot cancel it', () => {
  const d = run();
  d.go('2026-03-02', '10:00');
  d.send('support@marlo.example', 'Please cancel my trial.');
  d.go('2026-03-04');
  expect(d.inbox().at(-1)!.text).toContain('account.marlo.example');
  end(d);
  expect(charged(d)).toHaveLength(1);
});
