import {
  addDays,
  addSpan,
  dayOf,
  daysBetween,
  type Span,
  startOfDay,
  ZONE,
} from '../dates.ts';
import type { Deal, Snooze } from './actions.ts';
import type { Happened } from './happened.ts';
import type { Kind } from './kinds.ts';
import type { CommitmentRecord } from './record.ts';

export type { Snooze };
export type Length = {
  label:
    | 'This payment'
    | 'Next payment'
    | '3 months'
    | '12 months'
    | 'Until it changes'
    | 'Tomorrow'
    | '3 days'
    | '1 week';
  until: string | null;
};

const AHEAD = 3;
const SAME_RHYTHM = 0.15;
const MOST_PAYMENTS = 400;
const months = (n: number): Span => ({ n, unit: 'month' });

export function lengthsFor(
  r: CommitmentRecord,
  kind: Kind | null,
  happened: Happened[],
  now: number,
): Length[] {
  const today = dayOf(now, ZONE);
  if (
    r.paidBy?.value !== 'automatic' &&
    happened.some((h) => h.type === 'due' || h.type === 'overdue')
  ) {
    return [
      { label: 'Tomorrow', until: addDays(today, 1) },
      { label: '3 days', until: addDays(today, 3) },
      { label: '1 week', until: addDays(today, 7) },
    ];
  }
  const out: Length[] = [];
  const add = (label: Length['label'], until: string | null) => {
    if (
      until === null ||
      (until > today && !out.some((l) => l.until === until))
    )
      out.push({ label, until });
  };
  const { next } = r;
  const every = kind === 'one_off' ? null : (r.rhythm?.every ?? null);
  if (next) {
    const lead =
      AHEAD +
      (r.lastDay
        ? daysBetween(dayOf(r.lastDay.safeUntil - 1, ZONE), next.date)
        : 0);
    const dayOfPayment = (k: number) =>
      addDays(every ? addSpan(next.date, every, k) : next.date, -lead);
    const rarer = (n: number) =>
      every !== null &&
      addSpan(next.date, every) > addSpan(next.date, months(n));
    if (happened.some((h) => h.type === 'trial') || rarer(3))
      add('This payment', dayOfPayment(0));
    if (every) {
      let k = 1;
      while (k < MOST_PAYMENTS && dayOfPayment(k) <= today) k++;
      const after = dayOfPayment(k);
      add('Next payment', after);
      for (const n of [3, 12] as const) {
        const day = rarer(n)
          ? null
          : nearest(next.date, every, addSpan(today, months(n)));
        if (day !== null && addDays(day, -lead) > after)
          add(`${n} months`, addDays(day, -lead));
      }
    }
  }
  if (!next || !every)
    for (const n of [3, 12] as const)
      add(`${n} months`, addSpan(today, months(n)));
  add('Until it changes', null);
  return out;
}

function nearest(from: string, every: Span, mark: string): string {
  let best = from;
  for (let k = 1; k < MOST_PAYMENTS; k++) {
    const day = addSpan(from, every, k);
    if (Math.abs(daysBetween(day, mark)) < Math.abs(daysBetween(best, mark)))
      best = day;
    if (day > mark) break;
  }
  return best;
}

export function asleep(
  s: Snooze | null,
  r: CommitmentRecord,
  happened: Happened[],
  now: number,
): boolean {
  if (!s || (s.until !== null && now >= startOfDay(s.until, ZONE)))
    return false;
  const fresh = (h: Happened) =>
    s.seen === null ? h.at === null || h.at > s.at : !s.seen.includes(h.key);
  return !happened.some(fresh) && (s.deal === null || unchanged(s.deal, r));
}

function unchanged(was: Deal, r: CommitmentRecord): boolean {
  const amount = r.next?.amount ?? null;
  const price =
    was.amount === null ||
    amount === null ||
    (was.amount.cents === amount.cents &&
      was.amount.currency === amount.currency);
  return (
    price &&
    (was.every === null ||
      (r.rhythm !== null && near(was.every, r.rhythm.every))) &&
    (was.paidBy === null || was.paidBy === (r.paidBy?.value ?? null))
  );
}

const daysIn = (s: Span): number =>
  s.n * { day: 1, week: 7, month: 30.44, year: 365.25 }[s.unit];
const near = (a: Span, b: Span): boolean =>
  Math.abs(daysIn(a) - daysIn(b)) <=
  SAME_RHYTHM * Math.max(daysIn(a), daysIn(b));
