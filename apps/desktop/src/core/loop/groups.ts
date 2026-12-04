import { first } from '../commitments/charges.ts';
import {
  accounts,
  type Group,
  type Grouped,
  made,
  type Outsider,
  siteOf,
  starts,
  tidy,
} from '../commitments/group.ts';
import { outgoing } from '../commitments/rhythm.ts';
import type { Evidence } from '../commitments/types.ts';
import type { Span } from '../dates.ts';
import type { Payment } from '../types.ts';
import { hostOf, sameSender, senderOf, type Verdict } from './agent.ts';
import { type Candidate, sizeOf } from './candidates.ts';

export type Found = { candidate: Candidate; verdict: Verdict; at?: number };

const DAY = 24 * 3600_000;
const KEPT_DAYS = 400;

const SHORTEST = 4;
const SPANS: Record<string, Span> = {
  week: { n: 1, unit: 'week' },
  fortnight: { n: 2, unit: 'week' },
  month: { n: 1, unit: 'month' },
  quarter: { n: 3, unit: 'month' },
  year: { n: 1, unit: 'year' },
};

export const holds = (f: Found): boolean =>
  f.verdict.recurring && f.verdict.grounded;

export function groupsFrom(
  found: Found[],
  all: Evidence[],
  payments: Payment[],
  now: number,
): Grouped & { from: Map<string, Found> } {
  const evidence = all.filter((e) => e.at >= now - KEPT_DAYS * DAY);
  const kept = found.filter(holds);
  const perPayee = Map.groupBy(kept, (f) => f.candidate.payee);
  const from = new Map<string, Found>();
  const taken = new Set<string>();
  const paidOut = outgoing(payments);
  const outsiders: Outsider[] = [];
  const senders = Map.groupBy(
    evidence.filter((e) => e.from),
    (e) => senderOf(e.from!) ?? e.from!,
  );
  const named = new Map(
    [...senders].map(([sender, items]) => [
      sender,
      [
        ...items.map((i) => tidy(first(i, 'company')?.text ?? '')),
        siteOf(items[0]!.from ?? '')?.label ?? '',
      ].filter((n) => n.length >= SHORTEST),
    ]),
  );
  const goesBy = (sender: string, payee: string) =>
    (named.get(sender) ?? []).includes(payee);

  const payees = [
    ...new Set(found.map((f) => f.candidate.payee.toLowerCase())),
  ].filter((name) => name.length >= SHORTEST);
  const groups: Group[] = kept.flatMap((f) => {
    const { candidate, verdict } = f;
    const alone = perPayee.get(candidate.payee)!.length === 1;
    const sizes = new Set(candidate.payments.map(sizeOf));
    const gathered = new Set(verdict.mails.map((id) => `mail:${id}`));
    const payee = tidy(candidate.payee);
    const others = payees.filter(
      (name) => name !== candidate.payee.toLowerCase(),
    );
    const items = evidence.filter((e) => {
      const sender = senderOf(e.from ?? '') ?? e.from ?? '';
      const title = e.title.toLowerCase();
      if (others.some((name) => title.includes(name))) return false;
      return (
        (gathered.has(e.itemId) ||
          sameSender(hostOf(e.from ?? ''), verdict.sender) ||
          goesBy(sender, payee)) &&
        (alone ||
          e.facts.some((fact) => fact.money && sizes.has(fact.money.cents)))
      );
    });
    for (const e of items) taken.add(e.itemId);
    const billed = new Set(
      items.flatMap((e) =>
        e.facts.flatMap((fact) =>
          fact.kind === 'amount_due' && fact.money ? [fact.money.cents] : [],
        ),
      ),
    );
    const mine = new Set(candidate.payments.map((p) => p.id));
    const paid = paidOut.filter(
      (p) =>
        mine.has(p.id) ||
        (alone && p.description === candidate.payee && billed.has(sizeOf(p))),
    );
    return accounts(items, paid, outsiders).map((part) => {
      const group: Group = {
        ...made(part.items, part.payments),
        company: candidate.payee,
        every: SPANS[verdict.every ?? ''] ?? null,
        ended: verdict.status === 'cancelled' ? (f.at ?? now) : null,
      };
      from.set(group.id, f);
      return group;
    });
  });

  const claimed = new Set(kept.map((f) => f.candidate.payee));
  const free = Map.groupBy(
    paidOut.filter((p) => !claimed.has(p.description)),
    (p) => tidy(p.description),
  );
  for (const [sender, all] of senders) {
    const items = all.filter((e) => !taken.has(e.itemId));
    if (!items.some(starts)) continue;
    const paid = [...free].flatMap(([payee, theirs]) =>
      goesBy(sender, payee) ? theirs : [],
    );
    for (const part of accounts(items, paid, outsiders))
      if (part.items.length || part.payments.length)
        groups.push(made(part.items, part.payments));
  }
  groups.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return { groups, outsiders, from };
}
