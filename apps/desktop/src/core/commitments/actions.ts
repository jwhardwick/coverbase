import { dayOf, daysBetween, type Span, ZONE } from '../dates.ts';
import type { Money } from '../money.ts';
import { type Ask, type Asked, subjectOf } from './asked.ts';
import { amountNow, first } from './charges.ts';
import type { Group } from './group.ts';
import { type Happened, hasPrice } from './happened.ts';
import type { Kind } from './kinds.ts';
import {
  AHEAD_DAYS,
  type CommitmentRecord,
  type LastDay,
  type MarkedPaid,
  trialOf,
} from './record.ts';
import { type Length, lengthsFor } from './snooze.ts';

export type Deal = {
  amount: Money | null;
  every: Span | null;
  paidBy: 'automatic' | 'by_hand' | null;
};
export type Challenge = {
  kind: 'challenge';
  to: string;
  reference: string | null;
  about: string | null;
  subject: string;
} & (
  | { why: 'price'; from: Money | null; price: Money }
  | { why: 'charged'; amount: Money; on: string; cancelledOn: string }
  | { why: 'conflict'; a: Money; b: Money }
  | { why: 'invoice'; amount: Money | null }
);
export type Action =
  | { kind: 'snooze'; lengths: Length[]; seen: string[]; deal: Deal }
  | {
      kind: 'cancel';
      how: string | null;
      lastDay: LastDay | null;
      warning: string | null;
    }
  | { kind: 'paid'; date: string; items: string[]; amount: Money | null }
  | Challenge
  | { kind: 'reply'; to: string; subject: string }
  | { kind: 'fix'; link: string; by: string | null }
  | { kind: 'open' };

export type ChoiceInput =
  | { kind: 'snooze'; until: string | null; seen: string[]; deal: Deal }
  | { kind: 'paid'; date: string; items: string[] }
  | { kind: 'stopped'; after?: string }
  | ({ kind: 'asked' } & Omit<Ask, 'at' | 'known'>)
  | { kind: 'archived' }
  | { kind: 'undo' }
  | {
      kind: 'back';
      what: 'snooze' | 'paid' | 'stopped' | 'archived';
      date?: string;
    };
export type Choice = { anchors: string[]; at: number } & ChoiceInput;
export type Snooze = {
  until: string | null;
  at: number;
  seen: string[] | null;
  deal: Deal | null;
};
export type Chosen = {
  snooze: Snooze | null;
  stopped: number | null;
  stoppedAfter: string | null;
  paid: MarkedPaid[];
  asked: Ask[];
  archived: boolean;
};

const NOT_READ = /^(no|do[-_.]?not|dont)[-_.]?reply/i;

export function actionsOf(
  g: Group,
  r: CommitmentRecord,
  kind: Kind | null,
  happened: Happened[],
  now: number,
  asked: Asked | null = null,
): Action[] {
  const answers = asked !== null && asked.outcome !== 'waiting';
  if (r.state === 'closed' && !answers) return [];
  const out: Action[] = [];
  const add = (...actions: (Action | null)[]) => {
    for (const a of actions)
      if (a && (a.kind === 'paid' || !out.some((b) => b.kind === a.kind)))
        out.push(a);
  };
  const cancel = cancelOf(r);
  const open: Action = { kind: 'open' };
  const reply =
    answers || happened.some((h) => h.type === 'no_reply')
      ? replyOf(g, asked!)
      : null;
  const challenge = (h: Happened | null) =>
    answers || (asked && (!h || asked.seen.includes(h.key)))
      ? null
      : challengeOf(g, r, h);
  for (const h of happened) {
    if (
      (r.stopped || r.state === 'closed') &&
      h.type !== 'charged_anyway' &&
      h.type !== 'replied'
    )
      continue;
    switch (h.type) {
      case 'replied':
      case 'no_reply':
        add(reply);
        break;
      case 'charged_anyway':
        add(challenge(h) ?? open);
        break;
      case 'failed':
      case 'late':
        add(fixOf(g, r) ?? open);
        break;
      case 'two_answers':
        add(open, challenge(h));
        break;
      case 'unknown':
        add(open);
        break;
      case 'trial':
        if (kind !== 'locked_in') add(cancel);
        break;
      case 'rise':
        if (kind !== 'locked_in') add(challenge(h));
        break;
      case 'lower':
      case 'overdue':
      case 'due':
      case 'jump':
        break;
    }
  }
  if (happened.some((h) => h.type === 'charged_anyway')) return out;
  if (r.paidBy?.value !== 'automatic') add(...paidOf(g, r, happened, now));
  const snooze: Action = {
    kind: 'snooze',
    lengths: lengthsFor(r, kind, happened, now),
    seen: happened.map((h) => h.key),
    deal: dealOf(g, r),
  };
  if (answers && (r.stopped || r.state === 'closed')) add(snooze, reply);
  if (r.stopped || r.state === 'closed') return out;
  if (kind === 'one_off') add(challenge(null));
  add(snooze, reply);
  if (kind === 'free_to_change' || kind === 'optional') add(cancel);
  return out;
}

const cancelOf = (r: CommitmentRecord): Action => ({
  kind: 'cancel',
  how: r.stop?.value ?? null,
  lastDay: r.lastDay,
  warning: r.warning?.value ?? null,
});

function paidOf(
  g: Group,
  r: CommitmentRecord,
  happened: Happened[],
  now: number,
): Action[] {
  const today = dayOf(now, ZONE);
  const bills = r.owed.filter(
    (c) => !trialOf(c, g) && daysBetween(today, c.date!) <= AHEAD_DAYS,
  );
  if (
    bills.length === 0 &&
    r.next &&
    r.owed.length === 0 &&
    happened.some((h) => h.type === 'overdue')
  )
    return [
      { kind: 'paid', date: r.next.date, items: [], amount: r.next.amount },
    ];
  return bills.map((c) => ({
    kind: 'paid',
    date: c.date!,
    items: c.items,
    amount: amountNow(c),
  }));
}

function fixOf(g: Group, r: CommitmentRecord): Action | null {
  const failed = r.charge?.failed;
  const problem = g.items.find((i) => i.itemId === failed?.itemId);
  const link = (problem && first(problem, 'stop')?.text) ?? r.stop?.value;
  return link === undefined
    ? null
    : { kind: 'fix', link, by: failed?.fixBy ?? null };
}

function challengeOf(
  g: Group,
  r: CommitmentRecord,
  h: Happened | null,
): Challenge | null {
  const to = repliesTo(g);
  if (!to) return null;
  const sources = (h ? h.finding?.sources : r.next?.from) ?? [];
  const about =
    sources.flatMap((s) =>
      'itemId' in s
        ? g.items.filter((i) => i.itemId === s.itemId && i.from !== null)
        : [],
    )[0] ?? null;
  const base = {
    kind: 'challenge' as const,
    to,
    reference: g.reference?.text ?? null,
    about: about?.itemId ?? null,
    subject: about ? subjectOf(about.title) : accountOf(g),
  };
  if (!h) return { ...base, why: 'invoice', amount: r.next?.amount ?? null };
  const { values } = h.finding!;
  const currency =
    values.currency ?? (r.charge && amountNow(r.charge)?.currency) ?? 'AUD';
  const money = (text: string): Money => ({
    cents: Math.round(Number(text) * 100),
    currency,
  });
  switch (h.type) {
    case 'rise':
      return {
        ...base,
        why: 'price',
        from: values.from === undefined ? null : money(values.from),
        price: money(values.to!),
      };
    case 'charged_anyway':
      return {
        ...base,
        why: 'charged',
        amount: money(values.amount!),
        on: values.date!,
        cancelledOn: dayOf(r.stopped!.at, ZONE),
      };
    case 'two_answers':
      return values.what === 'amount'
        ? { ...base, why: 'conflict', a: money(values.a!), b: money(values.b!) }
        : null;
    default:
      return null;
  }
}

function replyOf(g: Group, asked: Asked): Action | null {
  const to = repliesTo(g);
  return to === null
    ? null
    : { kind: 'reply', to, subject: asked.subject ?? accountOf(g) };
}

const accountOf = (g: Group): string =>
  [`About my ${g.company} account`, g.reference && `(${g.reference.text})`]
    .filter(Boolean)
    .join(' ');

function repliesTo(g: Group): string | null {
  if (g.items.some((i) => first(i, 'no_replies'))) return null;
  return (
    [...g.items]
      .reverse()
      .map((i) => /([\w.+-]+@[\w.-]+)>?\s*$/.exec(i.from ?? '')?.[1])
      .find((a) => a !== undefined && !NOT_READ.test(a)) ?? null
  );
}

export function dealOf(g: Group, r: CommitmentRecord): Deal {
  return {
    amount: hasPrice(g) ? (r.next?.amount ?? null) : null,
    every: r.rhythm?.every ?? null,
    paidBy: r.paidBy?.value ?? null,
  };
}

const NOTHING: Chosen = {
  snooze: null,
  stopped: null,
  stoppedAfter: null,
  paid: [],
  asked: [],
  archived: false,
};

export function choicesFor(
  g: Group,
  all: Choice[],
  now: (id: string) => string = (id) => id,
): Chosen {
  const mine = new Set([
    ...g.items.map((i) => i.itemId),
    ...g.payments.map((p) => p.id),
  ]);
  const made: Choice[] = [];
  for (const c of all) {
    if (!c.anchors.some((a) => mine.has(a) || mine.has(now(a)))) continue;
    if (c.kind !== 'undo') made.push(c);
    else if (made.some((m) => m.kind !== 'asked'))
      made.splice(
        made.findLastIndex((m) => m.kind !== 'asked'),
        1,
      );
  }
  return made.reduce((chosen, c) => after(chosen, c, now), NOTHING);
}

function after(chosen: Chosen, c: Choice, now: (id: string) => string): Chosen {
  switch (c.kind) {
    case 'snooze':
      return {
        ...chosen,
        snooze: { until: c.until, at: c.at, seen: c.seen, deal: c.deal },
      };
    case 'paid':
      return {
        ...chosen,
        paid: [
          ...chosen.paid,
          { date: c.date, items: c.items.map(now), at: c.at },
        ],
      };
    case 'stopped':
      return { ...chosen, stopped: c.at, stoppedAfter: c.after ?? null };
    case 'asked':
      return {
        ...chosen,
        asked: [
          ...chosen.asked,
          {
            at: c.at,
            message: c.message,
            conversation: c.conversation,
            price: c.price,
            seen: c.seen,
            known: c.anchors,
          },
        ],
      };
    case 'archived':
      return { ...chosen, archived: true };
    case 'back':
      if (c.what === 'archived') return { ...chosen, archived: false };
      return {
        ...chosen,
        [c.what]:
          c.what === 'paid'
            ? chosen.paid.filter(
                (m) => c.date !== undefined && m.date !== c.date,
              )
            : null,
      };
    default:
      return chosen;
  }
}
