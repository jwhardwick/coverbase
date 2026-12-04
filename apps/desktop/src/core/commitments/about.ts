import { addSpan, dayOf, daysBetween, type Span, ZONE } from '../dates.ts';
import type { Money } from '../money.ts';
import type { Payment } from '../types.ts';
import { amountNow } from './charges.ts';
import type { Group } from './group.ts';
import { varies } from './happened.ts';
import { type CommitmentRecord, moneyOf } from './record.ts';
import { outgoing } from './rhythm.ts';

export type About = {
  perYear: Money | null;
  yearAgo: { was: Money; now: Money; by: number; percent: string } | null;
  since: { date: string; atLeast: boolean } | null;
  total: { aud: number; count: number } | null;
  late: { late: number; of: number } | null;
  usual: { last: Money; low: Money; high: Money } | null;
  firstTime: boolean;
};

const DAY = 24 * 3600_000;
const YEAR_DAYS = 365.25;
const ENOUGH = 4;
const NEAR_DAYS = 45;
const REACH_DAYS = 35;
const LATE_OF = 4;
const USUAL_OF = 12;

export function aboutOf(
  g: Group,
  r: CommitmentRecord,
  since: number,
  now: number,
): About {
  const paid = outgoing(g.payments);
  return {
    perYear: perYear(g, r, paid, now),
    yearAgo: yearAgo(r, paid),
    since: sinceWhen(paid, since),
    late: lateOf(g, r),
    usual: usualOf(paid),
    firstTime: paid.length === 0,
    total:
      paid.length === 0
        ? null
        : { aud: paid.reduce((n, p) => n - p.cents, 0), count: paid.length },
  };
}

function perYear(
  g: Group,
  r: CommitmentRecord,
  paid: Payment[],
  now: number,
): Money | null {
  if (varies(g)) {
    if (paid[0]!.createdAt > now - 365 * DAY) return null;
    const lately = paid
      .filter((p) => p.createdAt > now - 365 * DAY)
      .map(moneyOf);
    return lately.length > 0 &&
      lately.every((m) => m.currency === lately[0]!.currency)
      ? { ...lately[0]!, cents: lately.reduce((n, m) => n + m.cents, 0) }
      : null;
  }
  const price =
    r.next?.amount ?? (paid.length > 0 ? moneyOf(paid.at(-1)!) : null);
  const times = timesAYear(paid, r.rhythm?.every ?? null);
  return price && price.cents > 0 && times >= 1
    ? { ...price, cents: price.cents * times }
    : null;
}

function timesAYear(paid: Payment[], every: Span | null): number {
  if (paid.length >= ENOUGH) {
    const days = (paid.at(-1)!.createdAt - paid[0]!.createdAt) / DAY;
    return days < 1 ? 0 : Math.round((YEAR_DAYS * (paid.length - 1)) / days);
  }
  return every
    ? Math.round(
        { day: YEAR_DAYS, week: 52, month: 12, year: 1 }[every.unit] / every.n,
      )
    : 0;
}

function yearAgo(r: CommitmentRecord, paid: Payment[]): About['yearAgo'] {
  const last = paid.at(-1);
  const stated = r.charge
    ? amountNow(r.charge)
    : r.next?.from.some((s) => 'itemId' in s)
      ? r.next.amount
      : null;
  const now = stated ?? (last ? moneyOf(last) : null);
  if (!now) return null;
  const day = addSpan(stated ? r.next!.date : dayOf(last!.createdAt, ZONE), {
    n: -1,
    unit: 'year',
  });
  const off = (p: Payment) =>
    Math.abs(daysBetween(dayOf(p.createdAt, ZONE), day));
  const then = paid
    .filter((p) => off(p) <= NEAR_DAYS && moneyOf(p).currency === now.currency)
    .sort((a, b) => off(a) - off(b))[0];
  if (!then || then.cents === 0) return null;
  const was = moneyOf(then);
  return {
    was,
    now,
    by: now.cents - was.cents,
    percent: (((now.cents - was.cents) / was.cents) * 100).toFixed(1),
  };
}

function sinceWhen(paid: Payment[], since: number): About['since'] {
  const all = paid.map(moneyOf);
  const last = all.at(-1);
  if (!last) return null;
  const start =
    all.findLastIndex(
      (m) => m.cents !== last.cents || m.currency !== last.currency,
    ) + 1;
  if (paid.length - start < 2) return null;
  const first = paid[start]!;
  return {
    date: dayOf(first.createdAt, ZONE),
    atLeast: start === 0 && first.createdAt - since <= REACH_DAYS * DAY,
  };
}

function lateOf(g: Group, r: CommitmentRecord): About['late'] {
  if (r.paidBy?.value === 'automatic') return null;
  const done = r.charges
    .flatMap((c) => {
      const p = c.date !== null && g.payments.find((x) => x.id === c.paidBy);
      return p ? [dayOf(p.createdAt, ZONE) > c.date!] : [];
    })
    .slice(-LATE_OF);
  return done.length === 0
    ? null
    : { late: done.filter(Boolean).length, of: done.length };
}

function usualOf(paid: Payment[]): About['usual'] {
  const last = paid.at(-1) && moneyOf(paid.at(-1)!);
  if (!last) return null;
  const cents = paid
    .slice(-USUAL_OF)
    .map(moneyOf)
    .filter((m) => m.currency === last.currency)
    .map((m) => m.cents);
  return {
    last,
    low: { ...last, cents: Math.min(...cents) },
    high: { ...last, cents: Math.max(...cents) },
  };
}
