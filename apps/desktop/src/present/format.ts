import type { Commitment } from '../core/commitments/build.ts';
import { dayOf, daysBetween, type Span, ZONE } from '../core/dates.ts';
import type { Money } from '../core/money.ts';
import type { Expected } from './rows.ts';
import type { Look } from './state.ts';

const day = new Intl.DateTimeFormat('en-AU', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});
const dayYear = new Intl.DateTimeFormat('en-AU', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});
const moment = new Intl.DateTimeFormat('en-AU', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  hour: 'numeric',
  minute: '2-digit',
  timeZone: ZONE,
});
const bare = new Intl.DateTimeFormat('en-AU', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});
const monthYear = new Intl.DateTimeFormat('en-AU', {
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});
const hour = new Intl.DateTimeFormat('en-AU', {
  hour: 'numeric',
  minute: '2-digit',
  timeZone: ZONE,
});

const at = (date: string) => new Date(`${date}T12:00:00Z`);

export const onDay = (date: string): string =>
  day.format(at(date)).replace(',', '');
export const ofMonth = (date: string): string => bare.format(at(date));
export const inMonthYear = (date: string): string => monthYear.format(at(date));
export const onDayYear = (date: string): string => dayYear.format(at(date));
export const atMoment = (t: number): string => moment.format(t);
export const today = (now: number): string => dayOf(now, ZONE);

export const clockAt = (t: number, now: number): string =>
  today(t) === today(now) ? hour.format(t) : atMoment(t);

export const onDayFor = (date: string, now: number): string =>
  date.slice(0, 4) === today(now).slice(0, 4) ? onDay(date) : onDayYear(date);

export const comesBack = (until: string | null, now: number): string =>
  until === null ? 'only if something happens' : `back ${onDayFor(until, now)}`;

export const snoozedTo = (until: string | null, now: number): string =>
  until === null
    ? 'snoozed until it changes'
    : `snoozed to ${onDayFor(until, now)}`;

export function away(date: string, now: number): string {
  const n = daysBetween(today(now), date);
  if (n === 0) return 'today';
  if (n === 1) return 'tomorrow';
  if (n === -1) return 'yesterday';
  return n > 0 ? `in ${n} days` : `${-n} days ago`;
}

export const capital = (s: string): string =>
  s.charAt(0).toUpperCase() + s.slice(1);

export function countdown(
  date: string,
  seen: Look,
  now: number,
): string | null {
  const n = daysBetween(today(now), date);
  if (n < 0)
    return seen === 'late'
      ? `${-n} ${n === -1 ? 'day' : 'days'} overdue`
      : null;
  return n < 7 ? away(date, now) : null;
}

const several = (n: number, one: string, more: string): string[] =>
  n === 0 ? [] : [`${n} ${n === 1 ? one : more}`];

export const leaves = ({ sums, unknown, repeats }: Expected): string =>
  [
    ...sums.map(money),
    ...several(unknown, 'unknown', 'unknown'),
    ...several(repeats, 'repeat', 'repeats'),
  ].join(' + ');

export function leavesInFull(e: Expected, by: string): string {
  const out = [
    ...several(e.unknown, 'amount is not known', 'amounts are not known'),
    ...several(
      e.repeats,
      'charge repeats by then and is not added',
      'charges repeat by then and are not added',
    ),
  ];
  return [
    `${e.sums.map(money).join(' + ') || 'Nothing known'} expected to leave by ${onDay(by)}`,
    ...out,
  ].join('. ');
}

export function paidFrom(
  paidBy: 'automatic' | 'by_hand' | undefined,
  card: string | null,
): string {
  if (card !== null) return `Bank · card ${card}`;
  return paidBy === 'automatic'
    ? 'Bank · direct debit'
    : paidBy === 'by_hand'
      ? 'Bank · paid by hand'
      : 'Bank';
}

export function money(m: Money): string {
  const sign =
    m.currency === 'AUD'
      ? '$'
      : m.currency === 'USD'
        ? 'US$'
        : `${m.currency} `;
  return (
    sign +
    (m.cents / 100).toLocaleString('en-AU', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
  );
}

export function every(s: Span | undefined): string | null {
  if (!s) return null;
  if (s.n === 1)
    return { day: 'Daily', week: 'Weekly', month: 'Monthly', year: 'Yearly' }[
      s.unit
    ];
  return s.n === 2 && s.unit === 'week'
    ? 'Fortnightly'
    : `Every ${s.n} ${s.unit}s`;
}

export function kind(c: Commitment, card: string | null = null): string {
  const often = every(c.record.rhythm?.every) ?? 'One-off';
  const how =
    c.record.paidBy?.value === 'automatic'
      ? card
        ? `taken from card ${card}`
        : 'taken automatically'
      : c.record.paidBy
        ? 'you pay it'
        : 'you pay it, as far as I can tell';
  return [often, how].filter(Boolean).join(', ');
}
