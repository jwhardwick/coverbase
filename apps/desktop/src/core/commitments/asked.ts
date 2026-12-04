import type { Money } from '../money.ts';
import { addressOf } from '../sorter.ts';
import type { Chosen } from './actions.ts';
import type { Group } from './group.ts';
import { AHEAD_DAYS, type CommitmentRecord } from './record.ts';

export type Post = {
  itemId: string;
  at: number;
  from: string | null;
  title?: string;
  read?: boolean;
};
export type Letter = {
  itemId: string;
  at: number;
  mine: boolean;
  title: string;
  read: boolean;
};
export type Ask = {
  at: number;
  message: string;
  conversation: string;
  price: Money | null;
  seen: string[];
  known: string[];
};
export type Asked = Ask & {
  reply: Letter | null;
  subject: string | null;
  first: { price: Money | null; at: number };
} & (
    | { outcome: 'waiting' | 'replied' }
    | { outcome: 'lower'; price: Money; to: Money }
  );

const DAY = 24 * 3600_000;

export const subjectOf = (title: string): string =>
  title.replace(/^(re: ?)?/i, 'Re: ');
const letterOf = (p: Post, mine: boolean): Letter => ({
  itemId: p.itemId,
  at: p.at,
  mine,
  title: p.title ?? '',
  read: p.read ?? true,
});

export function lettersOf(
  asks: Ask[],
  conversation: (id: string) => Post[],
): Letter[] {
  const letters = new Map<string, Letter>();
  for (const ask of asks) {
    const posts = conversation(ask.conversation);
    const sent = posts.find((p) => p.itemId === ask.message);
    letters.set(
      ask.message,
      letterOf(sent ?? { itemId: ask.message, at: ask.at, from: null }, true),
    );
    const me = addressOf(sent?.from ?? '');
    const before = new Set([ask.message, ...ask.known]);
    for (const p of sent ? posts : [])
      if (
        p.at >= sent!.at &&
        !before.has(p.itemId) &&
        addressOf(p.from ?? '') !== me
      )
        letters.set(p.itemId, letterOf(p, false));
  }
  return [...letters.values()].sort((a, b) => a.at - b.at);
}

export function askedOf(
  g: Group,
  r: CommitmentRecord,
  { asked, paid }: Chosen,
  letters: Letter[],
  now: number,
): Asked | null {
  const ask = asked.at(-1);
  if (!ask) return null;
  const last = letters.at(-1)!;
  const reply = last.mine ? null : last;
  const next = r.next?.amount ?? null;
  const lower =
    ask.price !== null &&
    next !== null &&
    next.currency === ask.price.currency &&
    next.cents < ask.price.cents;
  const acted =
    (r.stopped !== null && r.stopped.at >= last.at) ||
    (r.owed.length === 0 && paid.some((m) => m.at > last.at));
  const charged =
    r.state === 'closed' ||
    g.payments.some((p) => p.cents < 0 && p.createdAt > last.at);
  if (acted || (charged && now - last.at > AHEAD_DAYS * DAY)) return null;
  const opened = asked.find((a) => a.conversation === ask.conversation)!;
  const first = {
    price: opened.price,
    at: letters.find((l) => l.itemId === opened.message)!.at,
  };
  const title = (reply ?? letters.find((l) => l.itemId === ask.message))!.title;
  const subject = title === '' ? null : subjectOf(title);
  if (lower)
    return {
      ...ask,
      outcome: 'lower',
      price: ask.price!,
      to: next,
      reply,
      subject,
      first,
    };
  return {
    ...ask,
    outcome: reply ? 'replied' : 'waiting',
    reply,
    subject,
    first,
  };
}
