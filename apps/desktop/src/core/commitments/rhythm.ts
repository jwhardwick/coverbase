import { addDays, addSpan, dayOf, type Span, ZONE } from '../dates.ts';
import type { Payment } from '../types.ts';

export type Rhythm = { every: Span };

const DAY = 24 * 3600_000;
const FEWEST = 3;
const FEWEST_DAYS = 6;
const SHARE = 0.75;
const KNOWN_SHARE = 0.6;
const GAP_WITHIN = 0.2;
const AMOUNT_WITHIN = 0.1;
const MOST_RISE = 1.5;
const REFUND_DAYS = 14;
const USUAL: [number, number, Span][] = [
  [6, 8, { n: 1, unit: 'week' }],
  [13, 15, { n: 2, unit: 'week' }],
  [27, 32, { n: 1, unit: 'month' }],
  [88, 95, { n: 3, unit: 'month' }],
  [360, 370, { n: 1, unit: 'year' }],
];

export function outgoing(payments: Payment[]): Payment[] {
  const kept = payments.filter((p) => p.status !== 'withdrawn').sort(byTime);
  const refunded = new Set<Payment>();
  for (const back of kept.filter((p) => p.cents > 0)) {
    const paid = kept.findLast(
      (p) =>
        p.cents < 0 &&
        !refunded.has(p) &&
        p.createdAt <= back.createdAt &&
        back.createdAt - p.createdAt <= REFUND_DAYS * DAY &&
        p.description === back.description &&
        sameMoney(p, back),
    );
    if (paid) refunded.add(paid);
  }
  return kept.filter((p) => p.cents < 0 && !refunded.has(p));
}

function byTime(a: Payment, b: Payment): number {
  return a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1);
}

function sameMoney(paid: Payment, back: Payment): boolean {
  return paid.foreign && back.foreign
    ? paid.foreign.currency === back.foreign.currency &&
        Math.abs(paid.foreign.cents) === Math.abs(back.foreign.cents)
    : Math.abs(paid.cents) === Math.abs(back.cents);
}

export function isRegular(payments: Payment[]): boolean {
  const out = outgoing(payments);
  if (out.length < FEWEST) return false;
  const abroad = out[0]!.foreign?.currency;
  const home = out.map((p) => Math.abs(p.cents));
  const there =
    abroad && out.every((p) => p.foreign?.currency === abroad)
      ? out.map((p) => Math.abs(p.foreign!.cents))
      : home;
  return (
    middle(gapsOf(out)) >= FEWEST_DAYS &&
    steady(gapsOf(out), GAP_WITHIN) &&
    (alike(home) || alike(there))
  );
}

export function rhythmOf(
  payments: Payment[],
  stated: Span | null,
): Rhythm | null {
  const out = outgoing(payments);
  if (out.length < FEWEST || !steady(gapsOf(out), GAP_WITHIN, KNOWN_SHARE))
    return stated && { every: stated };
  const gap = Math.round(middle(gapsOf(out)));
  return {
    every: USUAL.find(([lo, hi]) => gap >= lo && gap <= hi)?.[2] ?? {
      n: Math.max(1, gap),
      unit: 'day',
    },
  };
}

export function nextAfter(payments: Payment[], r: Rhythm): string {
  const days = outgoing(payments).map((p) => dayOf(p.createdAt, ZONE));
  const last = days.at(-1)!;
  const next = addSpan(last, r.every);
  if (r.every.unit === 'day' || r.every.unit === 'week') return next;
  const endOfMonth = addDays(last, 1).endsWith('-01');
  const usual = endOfMonth
    ? Math.max(...days.slice(-3).map((d) => Number(d.slice(8))))
    : Number(last.slice(8));
  const lastOfNext = Number(
    addDays(
      addSpan(`${next.slice(0, 7)}-01`, { n: 1, unit: 'month' }),
      -1,
    ).slice(8),
  );
  return `${next.slice(0, 7)}-${String(Math.min(usual, lastOfNext)).padStart(2, '0')}`;
}

function gapsOf(out: Payment[]): number[] {
  return out.slice(1).map((p, i) => (p.createdAt - out[i]!.createdAt) / DAY);
}

function alike(amounts: number[]): boolean {
  if (steady(amounts, AMOUNT_WITHIN)) return true;
  const before = amounts.slice(0, -1);
  if (before.length < FEWEST) return false;
  const last = amounts.at(-1)!;
  return (
    before.every((a) => a === before[0]) &&
    last > before[0]! &&
    last <= before[0]! * MOST_RISE
  );
}

function steady(values: number[], within: number, share = SHARE): boolean {
  const m = middle(values);
  return (
    values.filter((v) => Math.abs(v - m) <= within * m).length /
      values.length >=
    share
  );
}

function middle(values: number[]): number {
  return [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]!;
}
