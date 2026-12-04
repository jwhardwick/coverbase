import { dayOf, daysBetween, type Span, ZONE } from '../dates.ts';
import type { Payment } from '../types.ts';
import { first, paidAs, statedIn } from './charges.ts';
import { squash } from './facts.ts';
import type { Evidence, Fact } from './types.ts';

export type Group = {
  id: string;
  company: string;
  items: Evidence[];
  payments: Payment[];
  reference: Fact | null;
  every?: Span | null;
  ended?: number | null;
};
export type Outsider = {
  itemId: string;
  why: 'other_sender' | 'which_account';
};
export type Grouped = { groups: Group[]; outsiders: Outsider[] };

const NEAR_DAYS = 5;
const LEGAL = /\b(pty|ltd|limited|inc|llc|gmbh|corp|co)\b\.?/g;
const PROCESSOR = /^\s*(sq|paypal)\s*\*\s*/i;
const SECOND = new Set([
  'com',
  'net',
  'org',
  'edu',
  'gov',
  'asn',
  'id',
  'co',
  'ac',
  'ltd',
  'plc',
  'me',
]);
const STATES = new Set(['nsw', 'vic', 'qld', 'sa', 'wa', 'tas', 'act', 'nt']);
const ACCOUNTS = ['policy', 'account', 'device'];
const REFERENCES = [...ACCOUNTS, 'order', 'other'];

export function tidy(name: string): string {
  return squash(name.toLowerCase().replace(PROCESSOR, '').replace(LEGAL, ' '));
}

export function siteOf(from: string): { domain: string; label: string } | null {
  const host = /@([\p{L}\p{N}.-]+)/u
    .exec(addressOf(from))?.[1]
    ?.toLowerCase()
    .replace(/\.+$/, '');
  const parts = host?.split('.') ?? [];
  if (parts.length < 2 || parts.includes('')) return null;
  const [second, last] = [parts.at(-2)!, parts.at(-1)!];
  const inState =
    last === 'au' &&
    (second === 'gov' || second === 'edu') &&
    STATES.has(parts.at(-3) ?? '') &&
    parts.length > 3;
  const ending = inState
    ? 3
    : last.length === 2 && SECOND.has(second) && parts.length > 2
      ? 2
      : 1;
  return {
    domain: parts.slice(-ending - 1).join('.'),
    label: squash(parts.at(-ending - 1)!),
  };
}

export function addressOf(from: string): string {
  return (
    /<([^<>]*@[^<>]*)>[^<>]*$/.exec(from)?.[1]?.trim() ??
    /\S+@\S+/.exec(from)?.[0] ??
    ''
  );
}

export type Part = { items: Evidence[]; payments: Payment[] };

export function accounts(
  items: Evidence[],
  payments: Payment[],
  outsiders: Outsider[],
): Part[] {
  const refOf = (i: Evidence, label: string) =>
    i.facts.find((f) => f.kind === 'reference' && f.label === label);
  for (const label of ACCOUNTS) {
    const values = distinct(
      items
        .map((i) => refOf(i, label))
        .filter((f) => f !== undefined)
        .map((f) => squash(f.text)),
    );
    if (values.length < 2) continue;
    const parts = new Map(
      values.map((v) => [
        v,
        { items: [] as Evidence[], payments: [] as Payment[] },
      ]),
    );
    const bare: Evidence[] = [];
    for (const i of items) {
      const value = squash(refOf(i, label)?.text ?? '');
      const home =
        value && values.find((v) => v.startsWith(value) || value.startsWith(v));
      if (home) parts.get(home)!.items.push(i);
      else bare.push(i);
    }
    const stated = new Map(
      [...parts].map(([v, p]) => [
        v,
        p.items.map(statedIn).filter((s) => s !== null),
      ]),
    );
    for (const i of bare) {
      const amount = statedIn(i)?.money;
      const homes = amount
        ? values.filter((v) =>
            stated
              .get(v)!
              .some(
                (s) =>
                  s.money?.cents === amount.cents &&
                  s.money.currency === amount.currency,
              ),
          )
        : [];
      if (homes.length === 1) parts.get(homes[0]!)!.items.push(i);
      else outsiders.push({ itemId: i.itemId, why: 'which_account' });
    }
    for (const p of payments) {
      const distance = (v: string) =>
        Math.min(
          ...stated.get(v)!.map((s) => {
            const cents = s.money ? paidAs(p, s.money.currency) : null;
            if (cents === null) return Infinity;
            const close =
              s.date !== null &&
              Math.abs(daysBetween(s.date, dayOf(p.createdAt, ZONE))) <=
                NEAR_DAYS;
            return cents === s.money!.cents && close
              ? -1
              : Math.abs(cents - s.money!.cents);
          }),
          Infinity,
        );
      const best = [...values].sort(
        (a, b) => distance(a) - distance(b) || byId(a, b),
      )[0]!;
      parts.get(best)!.payments.push(p);
    }
    return [...parts.values()].map((p) => ({
      ...p,
      items: p.items.sort((a, b) => a.at - b.at || byId(a.itemId, b.itemId)),
    }));
  }
  return [{ items, payments }];
}

function distinct(values: string[]): string[] {
  const out: string[] = [];
  for (const v of [...new Set(values)].sort())
    if (!out.some((o) => v.startsWith(o))) out.push(v);
  return out;
}

export function starts(e: Evidence): boolean {
  if (
    e.kind === 'other' ||
    e.kind === 'refund' ||
    e.kind === 'statement' ||
    first(e, 'refund')
  )
    return false;
  if (first(e, 'amount_due', 'price') && first(e, 'every')) return true;
  return statedIn(e)?.money != null && e.kind !== 'cancellation';
}

export function made(items: Evidence[], payments: Payment[]): Group {
  const all = [
    ...items.map((i) => ({ id: i.itemId, at: i.at })),
    ...payments.map((p) => ({ id: p.id, at: p.createdAt })),
  ];
  all.sort((a, b) => a.at - b.at || byId(a.id, b.id));
  const named = items
    .map((i) => first(i, 'company')?.text)
    .filter((t) => t !== undefined);
  const display = (items[0]?.from ?? '').replace(/<.*$/, '').trim();
  const references = items
    .flatMap((i) => i.facts.filter((f) => f.kind === 'reference'))
    .reverse();
  return {
    id: all[0]!.id,
    items,
    payments,
    company:
      payments.at(-1)?.description ?? named.at(-1) ?? (display || 'Unknown'),
    reference:
      REFERENCES.map((l) => references.find((f) => f.label === l)).find(
        (f) => f !== undefined,
      ) ?? null,
  };
}

export const byId = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
