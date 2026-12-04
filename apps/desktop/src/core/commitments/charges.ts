import { dayOf, daysBetween, ZONE } from '../dates.ts';
import type { Money } from '../money.ts';
import type { Payment } from '../types.ts';
import { squash } from './facts.ts';
import type { Group } from './group.ts';
import type { Evidence, Fact, FactKind } from './types.ts';

export type Stated = {
  date: string | null;
  zone: string;
  money: Money | null;
  quote: string;
};

export const first = (e: Evidence, ...kinds: FactKind[]): Fact | undefined => {
  for (const k of kinds) {
    const f = e.facts.find((x) => x.kind === k);
    if (f) return f;
  }
  return undefined;
};

export function statedIn(e: Evidence): Stated | null {
  if (
    e.kind === 'receipt' ||
    e.kind === 'refund' ||
    e.kind === 'statement' ||
    first(e, 'refund') ||
    first(e, 'payment_failed')
  )
    return null;
  const amount = first(e, 'amount_due', 'price');
  const trial =
    e.kind === 'trial'
      ? first(e, 'trial_end', 'due_date', 'price_from')
      : first(e, 'trial_end');
  if (trial && !amount) return null;
  if (
    !trial &&
    !first(e, 'amount_due', 'due_date') &&
    !(
      amount &&
      e.kind === 'renewal' &&
      /^re:/i.test(e.title) &&
      !first(e, 'price_from')
    )
  )
    return null;
  const date = trial ?? first(e, 'due_date');
  return {
    date: date?.date ?? null,
    zone: first(e, 'time_zone')?.text ?? ZONE,
    money: amount?.money ?? null,
    quote: (first(e, 'amount_due') ?? amount ?? date)!.quote,
  };
}

export function paidAs(
  p: { cents: number; foreign: Money | null },
  currency: string,
): number | null {
  if (p.foreign?.currency === currency) return Math.abs(p.foreign.cents);
  return currency === 'AUD' ? Math.abs(p.cents) : null;
}

export type Charge = {
  date: string | null;
  zone: string;
  invoice: string | null;
  stated: { money: Money; itemId: string; quote: string; at: number }[];
  items: string[];
  periodEnd: string | null;
  paidBy: string | null;
  failed: { itemId: string; quote: string; fixBy: string | null } | null;
  knownAt: number;
};

const DAY = 24 * 3600_000;
const SAME_DAYS = 5;
const LATE_DAYS = 60;
const AHEAD_DAYS = 45;
const EARLY_DAYS = 14;

export const amountNow = (c: Charge): Money | null =>
  c.stated.at(-1)?.money ?? null;

export function chargesOf(g: Group, automatic: boolean): Charge[] {
  const charges: Charge[] = [];
  const undated: Evidence[] = [];
  for (const e of g.items) {
    const s = statedIn(e);
    if (s?.date)
      add(
        find(charges, s.date, invoiceOf(e)) ??
          fresh(charges, e, s.date, s.zone),
        e,
        s,
      );
    else if (s || first(e, 'payment_failed')) undated.push(e);
  }
  for (const e of undated) {
    match(charges, g.payments, automatic);
    const open = byDate(charges)
      .filter(
        (c) =>
          c.knownAt <= e.at &&
          !paidBefore(c, g.payments, e.at) &&
          sameInvoice(c.invoice, invoiceOf(e)),
      )
      .at(-1);
    if (first(e, 'payment_failed')) {
      const day = dayOf(e.at, ZONE);
      const c = open ?? fresh(charges, e, day, ZONE);
      const money = first(e, 'amount_due')?.money ?? null;
      if (!open || c.stated.length === 0)
        add(c, e, {
          date: day,
          zone: c.zone,
          money,
          quote: first(e, 'payment_failed')!.quote,
        });
      else if (!c.items.includes(e.itemId)) c.items.push(e.itemId);
      c.failed = {
        itemId: e.itemId,
        quote: first(e, 'payment_failed')!.quote,
        fixBy: first(e, 'fix_by', 'due_date')?.date ?? null,
      };
    } else {
      const s = statedIn(e)!;
      if (
        (!open || automatic) &&
        s.money &&
        justPaid(s.money, g.payments, e.at)
      )
        continue;
      add(open ?? fresh(charges, e, null, s.zone), e, s);
    }
  }
  for (const c of charges.filter((x) => x.date === null)) {
    const home = byDate(charges).find(
      (d) =>
        d.date !== null &&
        d.stated.length === 0 &&
        d.knownAt >= c.knownAt &&
        daysBetween(dayOf(c.knownAt, ZONE), d.date) <= AHEAD_DAYS &&
        sameInvoice(d.invoice, c.invoice),
    );
    if (!home) continue;
    home.stated.push(...c.stated);
    home.items.unshift(...c.items);
    home.invoice ??= c.invoice;
    if (
      c.periodEnd !== null &&
      (home.periodEnd === null || c.periodEnd > home.periodEnd)
    )
      home.periodEnd = c.periodEnd;
    home.knownAt = c.knownAt;
    charges.splice(charges.indexOf(c), 1);
  }
  match(charges, g.payments, automatic);
  return byDate(charges);
}

function fresh(
  charges: Charge[],
  e: Evidence,
  date: string | null,
  zone: string,
): Charge {
  const c: Charge = {
    date,
    zone,
    invoice: null,
    stated: [],
    items: [],
    periodEnd: null,
    paidBy: null,
    failed: null,
    knownAt: e.at,
  };
  charges.push(c);
  return c;
}

function add(c: Charge, e: Evidence, s: Stated): void {
  c.items.push(e.itemId);
  c.invoice ??= invoiceOf(e);
  if (s.money)
    c.stated.push({
      money: s.money,
      itemId: e.itemId,
      quote: s.quote,
      at: e.at,
    });
  for (const f of e.facts)
    if (
      f.kind === 'period_end' &&
      (c.periodEnd === null || f.date! > c.periodEnd)
    )
      c.periodEnd = f.date!;
}

function find(
  charges: Charge[],
  date: string,
  invoice: string | null,
): Charge | undefined {
  return charges.find(
    (c) =>
      c.date !== null &&
      Math.abs(daysBetween(c.date, date)) <= SAME_DAYS &&
      sameInvoice(c.invoice, invoice),
  );
}

const invoiceOf = (e: Evidence): string | null =>
  e.facts.find((f) => f.kind === 'reference' && f.label === 'invoice')?.text ??
  null;
const sameInvoice = (a: string | null, b: string | null): boolean =>
  a === null || b === null || squash(a) === squash(b);

function byDate(charges: Charge[]): Charge[] {
  return [...charges].sort((a, b) =>
    (a.date ?? '9') < (b.date ?? '9')
      ? -1
      : (a.date ?? '9') > (b.date ?? '9')
        ? 1
        : a.knownAt - b.knownAt,
  );
}

const paymentOf = (c: Charge, payments: Payment[]) =>
  payments.find((p) => p.id === c.paidBy);
const paidBefore = (c: Charge, payments: Payment[], t: number) =>
  (paymentOf(c, payments)?.createdAt ?? Infinity) <= t;
const justPaid = (m: Money, payments: Payment[], t: number) =>
  payments.some(
    (p) =>
      p.cents < 0 &&
      p.status !== 'withdrawn' &&
      paidAs(p, m.currency) === m.cents &&
      p.createdAt <= t &&
      t - p.createdAt <= SAME_DAYS * DAY,
  );

function match(
  charges: Charge[],
  payments: Payment[],
  automatic: boolean,
): void {
  for (const c of charges) c.paidBy = null;
  const out = payments
    .filter((p) => p.cents < 0 && p.status !== 'withdrawn')
    .map((p) => ({ p, day: dayOf(p.createdAt, ZONE) }));
  const taken = new Set<string>();
  const give = (
    fits: (c: Charge, p: Payment) => boolean,
    most: number,
    early: number,
  ) => {
    const pairs: { c: Charge; p: Payment; days: number }[] = [];
    for (const c of charges) {
      if (c.paidBy !== null) continue;
      const day = c.date ?? dayOf(c.knownAt, ZONE);
      for (const { p, day: paid } of out) {
        if (taken.has(p.id) || !fits(c, p)) continue;
        const days = Math.abs(daysBetween(day, paid));
        if (
          days <= most &&
          (p.createdAt >= c.knownAt - DAY || (c.date !== null && days <= early))
        )
          pairs.push({ c, p, days });
      }
    }
    pairs.sort(
      (a, b) =>
        a.days - b.days ||
        a.p.createdAt - b.p.createdAt ||
        a.c.knownAt - b.c.knownAt ||
        (a.p.id < b.p.id ? -1 : 1),
    );
    for (const { c, p } of pairs) {
      if (c.paidBy !== null || taken.has(p.id)) continue;
      c.paidBy = p.id;
      taken.add(p.id);
    }
  };
  give(
    (c, p) =>
      c.stated.some((s) => paidAs(p, s.money.currency) === s.money.cents),
    LATE_DAYS,
    EARLY_DAYS,
  );
  give(
    (c, p) =>
      c.stated.some((s) => over(paidAs(p, s.money.currency), s.money.cents)),
    LATE_DAYS,
    0,
  );
  if (automatic) give((c) => c.date !== null, SAME_DAYS, 0);
}

const over = (paid: number | null, asked: number): boolean =>
  paid !== null && paid >= asked && paid <= asked * 1.05;
