import { addDays, dayOf, daysBetween, startOfDay, ZONE } from '../dates.ts';
import type { Money } from '../money.ts';
import type { Payment } from '../types.ts';
import { amountNow, type Charge, first } from './charges.ts';
import { squash } from './facts.ts';
import type { Group } from './group.ts';
import {
  AHEAD_DAYS,
  type CommitmentRecord,
  detailKind,
  dueBy,
  moneyOf,
  type Source,
  sourcesOf,
  trialOf,
} from './record.ts';
import type { Evidence, Fact } from './types.ts';

export type FindingType =
  | 'price_rise'
  | 'discount_ending'
  | 'trial_ending'
  | 'unpaid_bill'
  | 'overdue_bill'
  | 'charge_after_cancel'
  | 'conflict';
export type Finding = {
  type: FindingType;
  values: { [name: string]: string };
  sources: Source[];
};

const NEAR_DAYS = 5;

export function findingsOf(
  g: Group,
  r: CommitmentRecord,
  now: number,
  bankSeenTo: number,
): Finding[] {
  const t = Math.min(now, bankSeenTo);
  if (r.state === 'closed') return [];
  const bank = bankSeenTo > 0;
  return [
    priceRise(g, r),
    discountEnding(g, r),
    trialEnding(g, r),
    ...(bank ? r.owed.map((c) => owing(g, r, c, t)) : []),
    bank ? afterCancel(g, r) : null,
    ...conflicts(g, r),
  ].filter((f) => f !== null);
}

export const written = (m: Money): string => (m.cents / 100).toFixed(2);

function priceRise(g: Group, r: CommitmentRecord): Finding | null {
  if (r.stopped) return null;
  const paid = sinceChange(g);
  const known = (m: Money) =>
    g.items.some((i) => first(i, 'paused')) &&
    g.payments.slice(0, -1).some((p) => same(moneyOf(p), m));
  if (r.charge && trialOf(r.charge, g)) return null;
  const said = r.charge
    ? statedFor(r.charge, g)
    : (undated(r) ?? announced(g, r));
  if (said) {
    const last = paid.at(-1);
    if (
      !last ||
      moneyOf(last).currency !== said.money.currency ||
      moneyOf(last).cents >= said.money.cents
    )
      return null;
    if (
      r.offer &&
      same(r.offer.to, said.money) &&
      r.offer.endsOn <= r.next!.date
    )
      return null;
    const steady =
      paid.length > 1 && same(moneyOf(paid.at(-2)!), moneyOf(last));
    const yearly = yearAgo(last, r.next?.date);
    if ((!steady && !yearly && !said.announced) || known(said.money))
      return null;
    return rise(moneyOf(last), said.money, [
      said.source,
      { paymentId: last.id },
    ]);
  }
  if (!r.rhythm) return null;
  const [a, b, c] = paid.slice(-3);
  if (
    !a ||
    !b ||
    !c ||
    !same(moneyOf(a), moneyOf(b)) ||
    moneyOf(c).currency !== moneyOf(b).currency ||
    moneyOf(c).cents <= moneyOf(b).cents ||
    known(moneyOf(c))
  )
    return null;
  return rise(moneyOf(b), moneyOf(c), [
    ...mentions(g, c),
    { paymentId: c.id },
    { paymentId: b.id },
  ]);
}

function rise(from: Money, to: Money, sources: Source[]): Finding {
  const by = to.cents - from.cents;
  return {
    type: 'price_rise',
    sources,
    values: {
      from: written(from),
      to: written(to),
      by: (by / 100).toFixed(2),
      percent: ((by / from.cents) * 100).toFixed(1),
      currency: to.currency,
    },
  };
}

const same = (a: Money, b: Money) =>
  a.cents === b.cents && a.currency === b.currency;

function sinceChange(g: Group): Payment[] {
  let since = 0;
  let paused = false;
  for (const i of g.items) {
    if (first(i, 'paused')) paused = true;
    if (first(i, 'paused') || (paused && first(i, 'resumed'))) since = i.at;
  }
  return g.payments.filter((p) => p.createdAt > since);
}

type Said = { money: Money; source: Source; announced: boolean };

function statedFor(c: Charge, g: Group): Said | null {
  const due = startOfDay(addDays(c.date!, 1), c.zone);
  const s = c.stated.filter((x) => x.at < due).at(-1) ?? c.stated[0];
  if (!s) return null;
  const item = g.items.find((i) => i.itemId === s.itemId);
  const announced =
    item !== undefined &&
    (item.kind === 'price_change' || first(item, 'price_from') !== undefined);
  return {
    money: s.money,
    source: { itemId: s.itemId, quote: s.quote },
    announced,
  };
}

function undated(r: CommitmentRecord): Said | null {
  const s = r.charges
    .find((c) => c.date === null && c.paidBy === null && c.stated.length > 0)
    ?.stated.at(-1);
  return s && r.next?.amount && same(r.next.amount, s.money)
    ? {
        money: s.money,
        source: { itemId: s.itemId, quote: s.quote },
        announced: false,
      }
    : null;
}

function yearAgo(p: Payment, date: string | undefined): boolean {
  const days =
    date === undefined ? 0 : daysBetween(dayOf(p.createdAt, ZONE), date);
  return days >= 350 && days <= 380;
}

function announced(g: Group, r: CommitmentRecord): Said | null {
  const source = r.next?.from[0];
  if (!r.next?.amount || !source || !('itemId' in source)) return null;
  const item = g.items.find((i) => i.itemId === source.itemId);
  const says =
    item !== undefined &&
    (item.kind === 'price_change' || first(item, 'price_from') !== undefined);
  return says && first(item, 'price', 'amount_due')?.money
    ? { money: r.next.amount, source, announced: true }
    : null;
}

function mentions(g: Group, p: Payment): Source[] {
  const m = moneyOf(p);
  return g.items.flatMap((i): Source[] => {
    const f = first(i, 'amount_due', 'price');
    const close =
      Math.abs(daysBetween(dayOf(i.at, ZONE), dayOf(p.createdAt, ZONE))) <=
      NEAR_DAYS;
    return f?.money && close && same(f.money, m)
      ? [{ itemId: i.itemId, quote: f.quote }]
      : [];
  });
}

function discountEnding(g: Group, r: CommitmentRecord): Finding | null {
  if (!r.offer || !r.next || r.stopped || r.offer.endsOn > r.next.date)
    return null;
  const last = g.payments.at(-1)!;
  return {
    type: 'discount_ending',
    sources: [r.offer.source, { paymentId: last.id }],
    values: {
      date: r.next.date,
      from: written(r.offer.from),
      to: written(r.offer.to),
      currency: r.offer.to.currency,
    },
  };
}

function trialEnding(g: Group, r: CommitmentRecord): Finding | null {
  if (!r.charge || r.stopped || !r.next?.amount) return null;
  return trialOf(r.charge, g)
    ? {
        type: 'trial_ending',
        values: dated(r.next.date, r.next.amount),
        sources: r.next.from,
      }
    : null;
}

const dated = (date: string, m: Money) => ({
  date,
  amount: written(m),
  currency: m.currency,
});

function owing(
  g: Group,
  r: CommitmentRecord,
  c: Charge,
  t: number,
): Finding | null {
  const amount = amountNow(c);
  if (!amount) return null;
  const automatic = r.paidBy?.value === 'automatic';
  const sources = sourcesOf(c);
  if (c.failed || t >= dueBy(c, automatic)) {
    const known =
      c.failed === null ||
      sources.some((s) => 'itemId' in s && s.itemId === c.failed!.itemId);
    return {
      type: 'overdue_bill',
      values: dated(c.date!, amount),
      sources: known
        ? sources
        : [...sources, { itemId: c.failed!.itemId, quote: c.failed!.quote }],
    };
  }
  const soon = daysBetween(dayOf(t, ZONE), c.date!) <= AHEAD_DAYS;
  return automatic || trialOf(c, g) || !soon
    ? null
    : { type: 'unpaid_bill', values: dated(c.date!, amount), sources };
}

function afterCancel(g: Group, r: CommitmentRecord): Finding | null {
  const p = g.payments.filter((x) => r.stopped?.charges.includes(x.id)).at(-1);
  if (!p) return null;
  const said = [...g.items].reverse().find((i) => first(i, 'cancelled'));
  const sources: Source[] = said
    ? [{ itemId: said.itemId, quote: first(said, 'cancelled')!.quote }]
    : [];
  return {
    type: 'charge_after_cancel',
    values: dated(dayOf(p.createdAt, ZONE), moneyOf(p)),
    sources: [...sources, { paymentId: p.id }],
  };
}

function conflicts(g: Group, r: CommitmentRecord): Finding[] {
  if (!r.charge) return [];
  const out: Finding[] = [];
  for (const i of g.items.filter((x) => r.charge!.items.includes(x.itemId))) {
    const amounts = disagreeing(
      i,
      'amount_due',
      (a, b) =>
        !same(a.money!, b.money!) &&
        !(a.printedIn ?? []).includes(b.part) &&
        !(b.printedIn ?? []).includes(a.part),
    );
    if (amounts)
      out.push(
        conflict(
          'amount',
          written(amounts[0].money!),
          written(amounts[1].money!),
          i,
          amounts,
        ),
      );
    const dates = disagreeing(i, 'due_date', (a, b) => a.date !== b.date);
    if (dates)
      out.push(conflict('date', dates[0].date!, dates[1].date!, i, dates));
  }
  for (const d of r.details) {
    const other = g.items
      .flatMap((i) => i.facts.map((f) => ({ i, f })))
      .find(
        ({ f }) =>
          f.kind === 'payment_details' &&
          detailKind(f.label) === detailKind(d.label) &&
          squash(f.text) !== squash(d.value),
      );
    if (other)
      out.push({
        type: 'conflict',
        values: { what: 'details', a: d.value, b: other.f.text },
        sources: [...d.from, { itemId: other.i.itemId, quote: other.f.quote }],
      });
  }
  return out;
}

function disagreeing(
  i: Evidence,
  kind: 'amount_due' | 'due_date',
  differ: (a: Fact, b: Fact) => boolean,
): [Fact, Fact] | null {
  const facts = i.facts.filter((f) => f.kind === kind);
  for (const a of facts)
    for (const b of facts)
      if (
        facts.indexOf(a) < facts.indexOf(b) &&
        a.part !== b.part &&
        differ(a, b)
      )
        return [a, b];
  return null;
}

function conflict(
  what: string,
  a: string,
  b: string,
  i: Evidence,
  facts: [Fact, Fact],
): Finding {
  return {
    type: 'conflict',
    values: { what, a, b },
    sources: facts.map((f) => ({ itemId: i.itemId, quote: f.quote })),
  };
}
