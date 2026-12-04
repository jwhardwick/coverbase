import { expect, test } from 'vitest';
import { rates } from '../src/stories/rates.ts';
import { sydney, sydneyDate } from '../src/time.ts';
import { driver } from './driver.ts';

const run = () => driver([rates]);
const reminders = (d: ReturnType<typeof run>) =>
  d
    .inbox()
    .filter((m) => /reminder/i.test(m.subject) && m.at > sydney('2026-02-02'));
const payments = (d: ReturnType<typeof run>) =>
  d
    .charges('Northbank City Council')
    .filter((t) => t.createdAt > sydney('2026-02-02'));

test('the Q3 notice is already there, unpaid, as a generic file with a number for a name', () => {
  const d = run();
  const notice = d.inbox().at(-1)!;
  expect([
    sydneyDate(notice.at),
    notice.attachments.map((a) => [a.mimeType, /^\d+$/.test(a.filename)]),
  ]).toEqual(['2026-01-22', [['application/octet-stream', true]]]);
  expect(d.bills()).toEqual([
    { id: 'rates-q3', label: 'Northbank City Council rates', cents: 32840 },
  ]);
});

test('past quarters were paid by hand, two of them after a reminder', () => {
  const d = run();
  const paid = d.charges('Northbank City Council');
  expect([paid.length, new Set(paid.map((t) => t.cardSuffix))]).toEqual([
    7,
    new Set([null]),
  ]);
  expect(d.inbox().filter((m) => /reminder/i.test(m.subject))).toHaveLength(2);
});

test('unpaid: a reminder on 11 March with interest', () => {
  const d = run();
  d.go('2026-03-11', '12:00');
  expect(reminders(d)).toHaveLength(1);
  expect(reminders(d)[0]!.text).toContain('$329.29');
  expect(d.bills()[0]!.cents).toBe(32929);
});

test('paid in time: it shows on the next business day, and no reminder comes', () => {
  const d = run();
  d.go('2026-02-27', '20:00');
  d.pay('rates-q3');
  expect(d.bills()).toEqual([]);
  d.go('2026-03-01', '23:00');
  expect(payments(d)).toEqual([]);
  d.go('2026-03-02', '12:00');
  expect(payments(d).map((t) => [t.cents, t.status, t.cardSuffix])).toEqual([
    [-32840, 'SETTLED', null],
  ]);
  d.go('2026-04-12');
  expect(reminders(d)).toEqual([]);
});

test('paying twice is refused', () => {
  const d = run();
  d.pay('rates-q3');
  expect(() => d.pay('rates-q3')).toThrow('not waiting to be paid');
});

test('paid after the reminder: the amount includes the interest', () => {
  const d = run();
  d.go('2026-03-12', '10:00');
  d.pay('rates-q3');
  d.go('2026-03-14');
  expect(payments(d).map((t) => t.cents)).toEqual([-32929]);
});

test('replies are told nobody reads them', () => {
  const d = run();
  d.send('no-reply@notices.northbank.example', 'Why the interest?');
  expect(d.inbox().at(-1)!.text).toContain('not monitored');
});
