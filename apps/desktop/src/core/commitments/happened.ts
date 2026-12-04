import { addDays, dayOf, daysBetween, startOfDay, ZONE } from '../dates.ts';
import type { Money } from '../money.ts';
import type { Payment } from '../types.ts';
import type { Asked } from './asked.ts';
import { amountNow, type Charge } from './charges.ts';
import type { Finding } from './findings.ts';
import type { Group } from './group.ts';
import {
  AHEAD_DAYS,
  type CommitmentRecord,
  dueBy,
  type LastDay,
  moneyOf,
  trialOf,
} from './record.ts';

export const HAPPENED = [
  'charged_anyway',
  'failed',
  'late',
  'overdue',
  'lower',
  'replied',
  'no_reply',
  'two_answers',
  'unknown',
  'trial',
  'rise',
  'jump',
  'due',
] as const;
export type HappenedType = (typeof HAPPENED)[number];
export type Jump = { amount: Money; most: Money };
export type Happened = {
  type: HappenedType;
  key: string;
  at: number | null;
  finding: Finding | null;
  jump: Jump | null;
};

const DAY = 24 * 3600_000;
const NO_REPLY_DAYS = 7;
export const BEFORE_LAST_DAY = 3;
const NOT_IN_KEYS = new Set(['by', 'percent']);
const NOT_IN_RISES = new Set([...NOT_IN_KEYS, 'date']);

export function happenedOf(
  g: Group,
  r: CommitmentRecord,
  findings: Finding[],
  now: number,
  asked: Asked | null = null,
): Happened[] {
  const automatic = r.paidBy?.value === 'automatic';
  const out = findings.map((f): Happened => {
    const type = typeOf(f, r, automatic);
    const bill = r.owed.find((c) => c.date === f.values.date);
    const left = type === 'rise' ? NOT_IN_RISES : NOT_IN_KEYS;
    const values = Object.entries(f.values)
      .filter(([name]) => !left.has(name))
      .map(([, v]) => v);
    const missed =
      bill && (type === 'late' || type === 'overdue')
        ? dueBy(bill, automatic)
        : null;
    return {
      type,
      key: keyOf(type, [
        ...values,
        ...(type === 'failed' ? [bill!.failed!.itemId] : []),
      ]),
      at: missed ?? knownAt(g, f),
      finding: f,
      jump: null,
    };
  });
  const without = (
    type: HappenedType,
    of: string[],
    jump: Jump | null = null,
  ) => out.push({ type, key: keyOf(type, of), at: null, finding: null, jump });
  if (
    r.state === 'overdue' &&
    r.next &&
    !out.some((h) => ['failed', 'late', 'overdue'].includes(h.type))
  )
    without(automatic ? 'late' : 'overdue', [r.next.date]);
  if (r.onTimeline && !r.stopped && r.next && r.next.amount === null)
    without('unknown', [r.next.date]);
  for (const c of automatic ? [] : r.owed)
    if (blank(c, g, r, now)) without('due', [c.date!]);
  const jump =
    r.stopped || r.state === 'closed' || out.some((h) => h.type === 'rise')
      ? null
      : jumpOf(g, r, now);
  if (jump)
    without('jump', [jump.amount.currency, String(jump.amount.cents)], jump);
  if (asked && asked.outcome !== 'waiting') {
    const amounts =
      asked.outcome === 'lower'
        ? [
            asked.price.currency,
            String(asked.price.cents),
            String(asked.to.cents),
          ]
        : [];
    out.push({
      type: asked.outcome,
      key: keyOf(asked.outcome, [...amounts, asked.reply?.itemId ?? '']),
      at: asked.reply?.at ?? null,
      finding: null,
      jump: null,
    });
  }
  const wakes =
    asked?.outcome === 'waiting' ? wakesOn(asked.at, r.lastDay) : null;
  if (wakes && now >= startOfDay(wakes, ZONE))
    out.push({
      type: 'no_reply',
      key: keyOf('no_reply', [asked!.message]),
      at: startOfDay(wakes, ZONE),
      finding: null,
      jump: null,
    });
  const place = (h: Happened) =>
    HAPPENED.indexOf(h.type) +
    (asked?.seen.includes(h.key) ? HAPPENED.length : 0);
  return out.sort((a, b) => place(a) - place(b));
}

function typeOf(
  f: Finding,
  r: CommitmentRecord,
  automatic: boolean,
): HappenedType {
  switch (f.type) {
    case 'charge_after_cancel':
      return 'charged_anyway';
    case 'overdue_bill':
      return r.owed.some((c) => c.failed && c.date === f.values.date)
        ? 'failed'
        : automatic
          ? 'late'
          : 'overdue';
    case 'conflict':
      return 'two_answers';
    case 'trial_ending':
      return 'trial';
    case 'unpaid_bill':
      return 'due';
    case 'price_rise':
    case 'discount_ending':
      return 'rise';
  }
}

const keyOf = (type: HappenedType, of: string[]): string =>
  [type, ...of].join(' ');

export function wakesOn(sent: number, lastDay: LastDay | null): string {
  const day = dayOf(sent, ZONE);
  const late = addDays(day, NO_REPLY_DAYS);
  const close = lastDay
    ? addDays(dayOf(lastDay.safeUntil - 1, ZONE), -BEFORE_LAST_DAY)
    : late;
  const soonest = close < late ? close : late;
  return soonest > day ? soonest : addDays(day, 1);
}

function knownAt(g: Group, f: Finding): number | null {
  const times = f.sources.flatMap((s) => {
    const at =
      'itemId' in s
        ? g.items.find((i) => i.itemId === s.itemId)?.at
        : g.payments.find((p) => p.id === s.paymentId)?.createdAt;
    return at === undefined ? [] : [at];
  });
  return times.length > 0 ? Math.max(...times) : null;
}

export function varies(g: Group): boolean {
  const last = g.payments
    .filter((p) => p.cents < 0)
    .slice(-3)
    .map(priceOf);
  return last.length === 3 && new Set(last).size === 3;
}

export function hasPrice(g: Group): boolean {
  const last = g.payments.filter((p) => p.cents < 0).slice(-3);
  return (
    last.length > 1 &&
    (last.length === 2 ? new Set(last.map(priceOf)).size === 1 : !varies(g))
  );
}

const priceOf = (p: Payment): string =>
  `${moneyOf(p).currency} ${moneyOf(p).cents}`;

function blank(c: Charge, g: Group, r: CommitmentRecord, now: number): boolean {
  return (
    r.state !== 'overdue' &&
    amountNow(c) === null &&
    !trialOf(c, g) &&
    daysBetween(dayOf(now, ZONE), c.date!) <= AHEAD_DAYS
  );
}

function jumpOf(g: Group, r: CommitmentRecord, now: number): Jump | null {
  if (hasPrice(g)) return null;
  const paid = g.payments.filter((p) => p.cents < 0);
  const last = paid.at(-1);
  const asked = r.next?.amount;
  const ahead = asked && jumped(asked, paid, now);
  return (
    ahead ||
    (last ? jumped(moneyOf(last), paid.slice(0, -1), last.createdAt) : null)
  );
}

function jumped(amount: Money, paid: Payment[], until: number): Jump | null {
  const before = paid
    .filter((p) => p.createdAt > until - 365 * DAY)
    .map(moneyOf)
    .filter((m) => m.currency === amount.currency);
  const most = before.reduce<Money | null>(
    (a, m) => (a === null || m.cents > a.cents ? m : a),
    null,
  );
  return most && amount.cents * 5 > most.cents * 6 ? { amount, most } : null;
}
