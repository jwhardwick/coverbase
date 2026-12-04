import type { Commitment } from '../core/commitments/build.ts';
import { amountNow } from '../core/commitments/charges.ts';
import { addDays, addSpan, dayOf, ZONE } from '../core/dates.ts';
import type { Money } from '../core/money.ts';
import type { Board, BoardPayment } from '../core/view.ts';
import { dayFor } from './state.ts';

export type Due = { key: string; c: Commitment; day: string };
export type Paid = Due & { id: string; payment: BoardPayment };
export type Row = Due | Paid;
export type Marker = { label: string; day: string };
export type Expected = { sums: Money[]; unknown: number; repeats: number };

export const isPaid = (r: Row): r is Paid => 'payment' in r;
export const paidKey = (c: Commitment, paymentId: string): string =>
  `${c.id}@${paymentId}`;

const byDay = (a: Due, z: Due) =>
  a.day.localeCompare(z.day) || a.c.company.localeCompare(z.c.company);

export const dueRows = (b: Board): Due[] =>
  b.commitments
    .filter(
      (c) =>
        c.record.onTimeline ||
        (c.record.state !== 'closed' && c.record.next !== null) ||
        (!c.snoozed &&
          c.happened.some((h) => h.type === 'lower' || h.type === 'replied')),
    )
    .map((c) => ({ key: c.id, c, day: dayFor(c, b.now) }))
    .sort(byDay);

export function restOf(
  b: Board,
  rows: Due[] = dueRows(b),
): {
  later: Commitment[];
  finished: Commitment[];
} {
  const listed = new Set(rows.map((r) => r.c));
  const rest = b.commitments.filter((c) => !listed.has(c));
  return {
    later: rest.filter((c) => c.record.state !== 'closed'),
    finished: rest.filter((c) => c.record.state === 'closed'),
  };
}

export const historyOf = (b: Board): Paid[] =>
  b.commitments
    .flatMap((c) =>
      paymentsOf(b, c).map(({ id, payment }) => ({
        key: paidKey(c, id),
        c,
        id,
        payment,
        day: dayOf(payment.at, ZONE),
      })),
    )
    .sort(byDay);

export const paymentsOf = (
  b: Board,
  c: Commitment,
): { id: string; payment: BoardPayment }[] =>
  c.payments
    .flatMap((id) => {
      const payment = b.payments[id];
      return payment && payment.aud < 0 ? [{ id, payment }] : [];
    })
    .sort((a, z) => a.payment.at - z.payment.at);

export function newlyPaid(c: Commitment): string | null {
  const from = c.record.paid?.from[0];
  return from && 'paymentId' in from ? paidKey(c, from.paymentId) : null;
}

export function markers(now: number): Marker[] {
  const t = dayOf(now, ZONE);
  return [
    { label: 'Today', day: t },
    { label: '1 week', day: addDays(t, 7) },
    { label: '2 weeks', day: addDays(t, 14) },
    { label: '1 month', day: addSpan(t, { n: 1, unit: 'month' }) },
  ];
}

export function timeOf(rows: Due[], now: number): (Due | Marker)[] {
  const all = [...markers(now), ...rows].sort(
    (a, z) => a.day.localeCompare(z.day) || Number('c' in z) - Number('c' in a),
  );
  return all.filter(
    (e, i) => 'c' in e || e.label === 'Today' || 'c' in (all[i - 1] ?? {}),
  );
}

export function expectedBy(
  b: Board,
  end: string,
  rows: Due[] = dueRows(b),
): Expected {
  const sums = new Map<string, number>();
  let [unknown, repeats] = [0, 0];
  const count = (m: Money | null) => {
    if (m) sums.set(m.currency, (sums.get(m.currency) ?? 0) + m.cents);
    else unknown++;
  };
  for (const { c } of rows) {
    const { next, owed, rhythm, state, stopped, marked } = c.record;
    if (
      !next ||
      state === 'expecting_nothing' ||
      next.date > end ||
      (marked && !marked.disputed)
    )
      continue;
    count(next.amount);
    const more = owed.slice(1).filter((x) => x.date! <= end);
    for (const x of more) count(amountNow(x));
    if (rhythm && !stopped) {
      let times = 1;
      while (addSpan(next.date, rhythm.every, times) <= end) times++;
      repeats += Math.max(0, times - 1 - more.length);
    }
  }
  const home = [...sums].sort(
    ([a], [z]) =>
      Number(z === 'AUD') - Number(a === 'AUD') || a.localeCompare(z),
  );
  return {
    sums: home.map(([currency, cents]) => ({ cents, currency })),
    unknown,
    repeats,
  };
}

export const ROW = 42;
export const YEAR = 36;
export type Placed = { row: Paid; top: number } | { year: string; top: number };
export type Laid = {
  placed: Placed[];
  height: number;
  topOf: Map<string, number>;
};

export function layOut(history: Paid[], thisYear: string): Laid {
  const placed: Placed[] = [];
  const topOf = new Map<string, number>();
  let height = 0;
  let year = thisYear;
  for (const row of history) {
    const its = row.day.slice(0, 4);
    if (its !== year) {
      placed.push({ year: its, top: height });
      height += YEAR;
      year = its;
    }
    placed.push({ row, top: height });
    topOf.set(row.key, height);
    height += ROW;
  }
  return { placed, height, topOf };
}

export function within(
  { placed }: Laid,
  from: number,
  to: number,
): [number, number] {
  const firstAfter = (y: number) => {
    let [low, high] = [0, placed.length];
    while (low < high) {
      const mid = (low + high) >> 1;
      if (placed[mid]!.top < y) low = mid + 1;
      else high = mid;
    }
    return low;
  };
  return [Math.max(0, firstAfter(from) - 1), firstAfter(to)];
}
