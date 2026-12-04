import type { Deal } from '../core/commitments/actions.ts';
import type { Commitment } from '../core/commitments/build.ts';
import type { Finding } from '../core/commitments/findings.ts';
import { type Happened, wakesOn } from '../core/commitments/happened.ts';
import { daysBetween } from '../core/dates.ts';
import type { View } from '../core/view.ts';
import { comesNext, downTo, fresh, noReply } from './copy.ts';
import {
  away,
  capital,
  clockAt,
  countdown,
  every,
  money,
  onDay,
  snoozedTo,
  today,
} from './format.ts';
import { look, markedPaid, settled } from './state.ts';

const amount = (f: Finding, key: string): string =>
  money({
    cents: Math.round(Number(f.values[key]) * 100),
    currency: f.values.currency ?? 'AUD',
  });

export function finding(f: Finding, now: number): string {
  switch (f.type) {
    case 'price_rise':
      return `Goes up ${amount(f, 'by')} (${f.values.percent}%), from ${amount(f, 'from')} to ${amount(f, 'to')}`;
    case 'discount_ending':
      return `Discount ends ${onDay(f.values.date!)}: ${amount(f, 'from')} becomes ${amount(f, 'to')}`;
    case 'trial_ending':
      return `Free trial ends. ${amount(f, 'amount')} is charged ${onDay(f.values.date!)}`;
    case 'unpaid_bill':
      return `No payment seen yet. Due ${away(f.values.date!, now)}`;
    case 'overdue_bill':
      return `Overdue. Was due ${away(f.values.date!, now)}`;
    case 'charge_after_cancel':
      return `Charged ${amount(f, 'amount')} on ${onDay(f.values.date!)}, after it was cancelled`;
    case 'conflict':
      return `Two answers for the ${f.values.what}: ${f.values.a} and ${f.values.b}`;
  }
}

export function tag({ type, finding: f }: Happened): string | null {
  switch (type) {
    case 'charged_anyway':
      return 'charged anyway';
    case 'failed':
      return 'payment bounced';
    case 'late':
      return 'not seen yet';
    case 'overdue':
      return null;
    case 'lower':
      return 'lower price';
    case 'replied':
      return 'they replied';
    case 'no_reply':
      return noReply.note;
    case 'two_answers':
      return 'two answers';
    case 'unknown':
      return 'amount not known yet';
    case 'trial':
      return 'free trial ends';
    case 'rise':
      return f?.type === 'discount_ending'
        ? 'discount ends'
        : `↑ ${f?.values.percent ?? ''}%`;
    case 'jump':
      return 'higher than usual';
    case 'due':
      return 'not paid';
  }
}

export function quiet(c: Commitment, now: number): string | null {
  if (settled(c)) return null;
  if (c.record.stopped)
    return c.record.stopped.confirmed
      ? 'Cancelled'
      : 'Cancelled, not confirmed';
  if (markedPaid(c)) return 'You marked this paid';
  if (c.snoozed?.until === null) return keptQuiet(c.snoozed.deal);
  return c.snoozed ? capital(snoozedTo(c.snoozed.until, now)) : null;
}

function keptQuiet(deal: Deal | null): string {
  const how =
    deal?.paidBy === 'automatic'
      ? 'taken automatically'
      : deal?.paidBy === 'by_hand'
        ? 'paid by hand'
        : null;
  const agreed = deal
    ? [
        [
          deal.amount && money(deal.amount),
          every(deal.every ?? undefined)?.toLowerCase(),
        ]
          .filter(Boolean)
          .join(' '),
        how,
      ]
        .filter(Boolean)
        .join(', ')
    : '';
  const back = [
    deal?.amount && 'a different amount',
    deal?.paidBy === 'automatic' && 'a missed payment',
    'a new notice',
  ].filter((s): s is string => Boolean(s));
  const brings =
    back.length === 1
      ? back[0]!
      : `${back.slice(0, -1).join(', ')} or ${back.at(-1)}`;
  return [
    'Quiet until it changes',
    agreed && `Agreed: ${agreed}`,
    `${capital(brings)} brings it back`,
  ]
    .filter(Boolean)
    .join('. ');
}

export function sum(c: Commitment): string | null {
  const f = c.findings.find((x) => x.type === 'charge_after_cancel');
  return f
    ? amount(f, 'amount')
    : c.record.next?.amount
      ? money(c.record.next.amount)
      : null;
}

function brief(c: Commitment): string {
  if (c.waiting) return 'waiting for a reply';
  return c.record.stopped ? 'watching' : 'you marked this paid';
}

export const noChange = (c: Commitment): boolean => {
  const reply =
    c.asked?.outcome === 'replied' && c.asked.price !== null
      ? c.asked.reply
      : null;
  if (!reply?.read) return false;
  return c.record.charges.some((x) =>
    x.stated.some((s) => s.itemId === reply.itemId),
  );
};

export function noteOf(c: Commitment, now: number): string | null {
  const seen = look(c);
  if (seen === 'quiet') return brief(c);
  if (seen === 'fine')
    return c.snoozed
      ? c.snoozed.until
        ? snoozedTo(c.snoozed.until, now)
        : 'snoozed'
      : null;
  if (seen === 'review') return fresh.note;
  const [first] = c.happened;
  if (c.record.marked?.disputed) return 'they say not paid';
  if (first!.type === 'lower' && c.asked?.outcome === 'lower')
    return `${money({ ...c.asked.to, cents: (c.asked.first.price ?? c.asked.price).cents - c.asked.to.cents })} less`;
  if (first!.type === 'replied' && noChange(c)) return 'no change';
  return tag(first!);
}

export type Side = { text: string; tone: 'late' | 'act' | 'soon' };
const shortDay = (date: string): string => onDay(date).replace(/ \w+$/, '');

export function sideOf(c: Commitment, day: string, now: number): Side | null {
  const seen = look(c);
  const { lastDay, next, paidBy } = c.record;
  const overdue = c.findings.every((f) => f.type !== 'charge_after_cancel');
  if (seen === 'late' && day < today(now) && overdue)
    return { text: countdown(day, seen, now)!, tone: 'late' };
  if (seen === 'needs' || seen === 'late') {
    if (
      paidBy?.value !== 'automatic' &&
      next &&
      next.date >= today(now) &&
      c.actions.some((a) => a.kind === 'paid')
    )
      return { text: `pay by ${shortDay(next.date)}`, tone: 'act' };
    if (lastDay?.now === 'open')
      return {
        text: `act by ${shortDay(today(lastDay.safeUntil - 1))}`,
        tone: 'act',
      };
  }
  if (day < today(now) || !next) return null;
  const n = countdown(day, seen, now);
  return n ? { text: n, tone: 'soon' } : null;
}

export function toneOf(c: Commitment): 'late' | 'rise' | 'good' | null {
  const [first] = c.happened;
  if (look(c) === 'late') return 'late';
  if (first?.type === 'rise' && look(c) === 'needs') return 'rise';
  return first?.type === 'lower' && look(c) === 'needs' ? 'good' : null;
}

export function hasNotice(c: Commitment): boolean {
  const { next, lastDay } = c.record;
  return (
    next !== null &&
    lastDay !== null &&
    daysBetween(today(lastDay.safeUntil), next.date) > 1
  );
}

export function nextOf(c: Commitment): string | null {
  const a = c.asked!;
  if (c.waiting) return comesNext.back(wakesOn(a.at, c.record.lastDay));
  return a.outcome === 'lower' && c.snoozed && c.record.next
    ? comesNext.charged(a.to, c.record.next.date)
    : null;
}

export const askedWhen = (c: Commitment): string =>
  `Sent ${onDay(today(c.asked!.at))}. ${nextOf(c)}`;

export function outcomeOf(c: Commitment): {
  text: string;
  how: string | null;
  good: boolean;
} {
  const a = c.asked!;
  switch (a.outcome) {
    case 'waiting':
      return { text: 'No reply yet', how: null, good: false };
    case 'lower':
      return {
        text: downTo(a.to),
        how: a.reply
          ? 'worked out from their reply'
          : 'worked out from what they sent',
        good: true,
      };
    case 'replied':
      return noChange(c)
        ? {
            text: `No change: still ${money(c.record.next?.amount ?? a.price!)}`,
            how: 'worked out from their reply',
            good: false,
          }
        : {
            text: 'They replied',
            how: a.reply?.read === false ? 'not read yet' : null,
            good: false,
          };
  }
}

export type Status = {
  tone: 'down' | 'wait' | 'busy' | 'fine';
  text: string;
  detail: string | null;
  progress: number | null;
};

export function statusOf(
  view: View | null,
  watching: number,
  now: number,
): Status {
  const say = (
    tone: Status['tone'],
    text: string,
    detail: string | null = null,
    progress: number | null = null,
  ): Status => ({ tone, text, detail, progress });
  if (view && !view.connected) {
    const { mail, bank } = view;
    const which =
      mail.failing === bank.failing
        ? "Mail and bank aren't"
        : mail.failing
          ? "Mail isn't"
          : "Bank isn't";
    const both =
      mail.lastChecked === null || bank.lastChecked === null
        ? null
        : Math.min(mail.lastChecked, bank.lastChecked);
    const last =
      mail.failing === bank.failing
        ? both
        : (mail.failing ? mail : bank).lastChecked;
    return say(
      'down',
      `${which} answering`,
      last === null
        ? 'not answered yet'
        : `last answered ${clockAt(last, now)}`,
    );
  }
  if (view && !view.modelReachable) {
    const waiting = view.progress
      ? view.progress.total - view.progress.read
      : 0;
    return say(
      'wait',
      "Model isn't answering",
      waiting > 0
        ? `${waiting} new ${waiting === 1 ? 'mail' : 'mails'} waiting`
        : null,
    );
  }
  if (view?.progress)
    return say(
      'busy',
      `Reading ${view.progress.read} of ${view.progress.total}`,
      null,
      view.progress.read / view.progress.total,
    );
  if (!view || view.lastChecked === null)
    return say('busy', 'Checking mail and bank');
  return say(
    'fine',
    'Up to date',
    `checked ${clockAt(view.lastChecked, now)} · ${watching} watched`,
  );
}
