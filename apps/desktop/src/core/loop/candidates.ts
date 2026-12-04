import { isRegular, outgoing } from '../commitments/rhythm.ts';
import type { Payment } from '../types.ts';

export type Candidate = {
  key: string;
  kind: 'payee' | 'amount' | 'yearly' | 'once';
  payee: string;
  why: string;
  payments: Payment[];
  others: number;
  steady: boolean;
};

const DAY = 86_400_000;
const WINDOW_DAYS = 400;
const AMOUNT_WITHIN = 0.03;
const YEAR_DAYS: [number, number] = [330, 400];
const RARE = 3;
const RARE_WITHIN = 0.6;
const SHOWN_PAIRS = 3;
const YEAR = 365;
const SAME_DAY_WITHIN = 7;
const ONCE_LEAST = 2000;
const ONCE_FROM_DAYS = 300;
const OWN =
  /^(auto transfer|transfer (to|from)|round up|cover (to|from)|forward to|quick save|interest$)/i;

export const sizeOf = (p: Payment): number =>
  Math.abs(p.foreign?.cents ?? p.cents);

export const moneyOf = (p: Payment): string =>
  p.foreign
    ? `${p.foreign.currency} ${(Math.abs(p.foreign.cents) / 100).toFixed(2)}`
    : `$${(Math.abs(p.cents) / 100).toFixed(2)}`;

export const dayOf = (at: number): string =>
  new Date(at).toISOString().slice(0, 10);

const close = (a: number, b: number, within: number): boolean =>
  Math.abs(a - b) <= within * Math.max(a, b);

function gapOf(payments: Payment[]): number {
  const gaps = payments
    .slice(1)
    .map((p, i) => (p.createdAt - payments[i]!.createdAt) / DAY)
    .sort((a, b) => a - b);
  return Math.round(gaps[Math.floor(gaps.length / 2)] ?? 0);
}

export function candidatesFrom(all: Payment[], now: number): Candidate[] {
  const since = now - WINDOW_DAYS * DAY;
  const byPayee = Map.groupBy(
    outgoing(all).filter((p) => !OWN.test(p.description)),
    (p) => p.description,
  );
  const found: Candidate[] = [];
  for (const [payee, paid] of byPayee) {
    const recent = paid.filter((p) => p.createdAt >= since);
    if (recent.length >= 3 && isRegular(recent)) {
      found.push({
        key: `payee:${payee}`,
        kind: 'payee',
        payee,
        why: `paid about every ${gapOf(recent)} days, ${recent.length} times in the last 13 months`,
        payments: paid,
        others: 0,
        steady: true,
      });
      continue;
    }
    const sizes: Payment[][] = [];
    for (const p of paid) {
      const same = sizes.find((s) =>
        close(sizeOf(s[0]!), sizeOf(p), AMOUNT_WITHIN),
      );
      if (same) same.push(p);
      else sizes.push([p]);
    }
    const taken = new Set<Payment>();
    for (const size of sizes) {
      const recentSame = size.filter((p) => p.createdAt >= since);
      if (
        size.length === paid.length ||
        recentSame.length < 3 ||
        !isRegular(recentSame)
      )
        continue;
      for (const p of size) taken.add(p);
      found.push({
        key: `amount:${payee}:${sizeOf(recentSame.at(-1)!)}`,
        kind: 'amount',
        payee,
        why: `${moneyOf(recentSame.at(-1)!)} about every ${gapOf(recentSame)} days, ${recentSame.length} times, among ${paid.length} payments to this payee`,
        payments: size,
        others: paid.length - size.length,
        steady: true,
      });
    }
    const rare = recent.length <= RARE;
    const pairs: [Payment, Payment][] = [];
    for (const p of recent) {
      if (
        taken.has(p) ||
        pairs.some(([, later]) => sizeOf(later) === sizeOf(p))
      )
        continue;
      const before = paid.find(
        (q) =>
          q !== p &&
          p.createdAt - q.createdAt >= YEAR_DAYS[0] * DAY &&
          p.createdAt - q.createdAt <= YEAR_DAYS[1] * DAY &&
          (q.foreign?.currency ?? '') === (p.foreign?.currency ?? '') &&
          (rare
            ? close(sizeOf(q), sizeOf(p), RARE_WITHIN)
            : sizeOf(q) === sizeOf(p)),
      );
      if (before) pairs.push([before, p]);
    }
    if (pairs.length === 0) {
      const [only] = recent;
      if (
        recent.length === 1 &&
        sizes.every((size) => !taken.has(size[0]!)) &&
        sizeOf(only!) >= ONCE_LEAST &&
        now - only!.createdAt >= ONCE_FROM_DAYS * DAY
      )
        found.push({
          key: `once:${payee}`,
          kind: 'once',
          payee,
          why: `one payment of ${moneyOf(only!)} on ${dayOf(only!.createdAt)}, about a year ago, so it may be due again soon`,
          payments: [only!],
          others: paid.length - 1,
          steady: false,
        });
      continue;
    }
    const alike = paid.filter((q) =>
      pairs.some(
        ([before, later]) =>
          q === before || close(sizeOf(q), sizeOf(later), AMOUNT_WITHIN),
      ),
    );
    found.push({
      key: `yearly:${payee}`,
      kind: 'yearly',
      payee,
      why: `${pairs
        .slice(-SHOWN_PAIRS)
        .map(
          ([before, later]) =>
            `${moneyOf(before)} on ${dayOf(before.createdAt)} then ${moneyOf(later)} on ${dayOf(later.createdAt)}`,
        )
        .join(
          '; ',
        )}, about a year apart${pairs.length > SHOWN_PAIRS ? `, and ${pairs.length - SHOWN_PAIRS} more such pairs` : ''}`,
      payments: alike,
      others: paid.length - alike.length,
      steady: pairs.some(
        ([before, later]) =>
          sizeOf(before) === sizeOf(later) &&
          Math.abs(later.createdAt - before.createdAt - YEAR * DAY) <=
            SAME_DAY_WITHIN * DAY,
      ),
    });
  }
  return found.sort((a, b) => (a.key < b.key ? -1 : 1));
}
