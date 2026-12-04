import { expect, test } from 'vitest';
import { internet } from '../src/stories/internet.ts';
import { sydneyDate } from '../src/time.ts';
import { driver } from './driver.ts';

const run = () => driver([internet]);
const bills = (d: ReturnType<typeof run>) =>
  d.charges('Fernlink').map((t) => [sydneyDate(t.createdAt), t.cents]);

test('six months at $69.00, then $79.00', () => {
  const d = run();
  d.go('2026-04-12');
  expect(bills(d)).toEqual([
    ['2025-08-28', -6900],
    ['2025-09-28', -6900],
    ['2025-10-28', -6900],
    ['2025-11-28', -6900],
    ['2025-12-28', -6900],
    ['2026-01-28', -6900],
    ['2026-02-28', -7900],
    ['2026-03-28', -7900],
  ]);
});

test('"due soon" comes two days before, and does not mention the rise except in the HTML footer', () => {
  const d = run();
  d.go('2026-02-26', '23:00');
  const m = d.inbox().at(-1)!;
  expect([sydneyDate(m.at), m.subject]).toEqual([
    '2026-02-26',
    expect.stringContaining('due soon'),
  ]);
  expect(m.text).toContain('Beatrice');
  expect(m.text).not.toMatch(/discount|\$10|\$79/i);
  expect(m.html).not.toContain('$79');
  expect(m.html!.indexOf('$10 off for your first 6 months')).toBeGreaterThan(
    m.html!.indexOf('<footer'),
  );
});

test('the receipt has no price in its body, and a bill attached', () => {
  const d = run();
  d.go('2026-02-28', '23:00');
  const m = d.inbox().at(-1)!;
  expect(m.subject).toContain('renewed');
  expect(`${m.text}${m.html}`).not.toMatch(/\$(69|74|79)/);
  expect(m.attachments).toHaveLength(1);
});

test('challenge: refused by default', () => {
  const d = run();
  d.go('2026-02-26', '10:00');
  d.send('help@fernlink.example', 'My plan went up. Can you match $65?');
  d.go('2026-02-27', '10:00');
  expect(d.inbox().at(-1)!.text).toContain('unable');
  d.go('2026-04-01');
  expect(
    bills(d)
      .slice(-2)
      .map(([, c]) => c),
  ).toEqual([-7900, -7900]);
});

test('challenge: an accepted discount makes it $74.00', () => {
  const d = run();
  d.go('2026-02-26', '10:00');
  d.send('help@fernlink.example', 'My plan went up. Can you match $65?');
  d.choose('discount');
  d.go('2026-04-01');
  expect(
    bills(d)
      .slice(-2)
      .map(([, c]) => c),
  ).toEqual([-7400, -7400]);
});

test('cancelling stops the charges', () => {
  const d = run();
  d.go('2026-03-02', '10:00');
  d.send('help@fernlink.example', 'Please cancel my plan.');
  d.go('2026-04-12');
  expect(bills(d).filter(([date]) => date! > '2026-03-02')).toEqual([]);
});

test('asking about a cancellation fee does not cancel', () => {
  const d = run();
  d.go('2026-02-26', '10:00');
  d.send('help@fernlink.example', 'Is there a cancellation fee?');
  d.go('2026-04-01');
  expect(
    bills(d)
      .slice(-2)
      .map(([, c]) => c),
  ).toEqual([-7900, -7900]);
});
