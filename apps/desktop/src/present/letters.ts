import type { Action, Challenge } from '../core/commitments/actions.ts';
import type { Commitment } from '../core/commitments/build.ts';
import { capital, money, onDay, onDayYear, today } from './format.ts';
import { noChange } from './status.ts';

const inFull = new Intl.DateTimeFormat('en-AU', {
  day: 'numeric',
  month: 'long',
  timeZone: 'UTC',
});
const monthInFull = new Intl.DateTimeFormat('en-AU', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

export function letterFor(
  c: Commitment,
  a: Challenge | Extract<Action, { kind: 'reply' }>,
  firstPaid: number | null = null,
): string {
  if (a.kind === 'reply')
    return noChange(c)
      ? `Hi ${c.company},\n\n${pushBack(c, firstPaid)}\n\nThanks,`
      : '';
  const about = a.reference ? ` (${a.reference})` : '';
  const account = `my ${c.company} account${about}`;
  return `Hi ${c.company},\n\n${asks(c, a, account, about)}\n\nThanks,`;
}

function pushBack(c: Commitment, firstPaid: number | null): string {
  const { yearAgo } = c.about;
  const { lastDay } = c.record;
  const since =
    firstPaid === null
      ? null
      : `I have paid you since ${monthInFull.format(new Date(`${today(firstPaid)}T12:00:00Z`))}`;
  const was = yearAgo ? `last year it was ${money(yearAgo.was)}` : null;
  const paid =
    since || was
      ? ` ${capital([since, was].filter(Boolean).join(', and '))}.`
      : '';
  const by =
    lastDay?.now === 'open'
      ? ` before ${onDay(today(lastDay.safeUntil - 1))}`
      : '';
  return `Thanks for your reply.${paid} ${money(c.asked!.price!)} is still more than I want to pay. Could you look at it again${by}? If not, I will need to decide whether to stay.`;
}

function asks(
  c: Commitment,
  a: Challenge,
  account: string,
  about: string,
): string {
  switch (a.why) {
    case 'price': {
      const renewal = `My ${c.company} renewal${a.reference ? ` for ${a.reference}` : ''}`;
      const rise = a.from
        ? `has gone from ${money(a.from)} to ${money(a.price)}, up ${(((a.price.cents - a.from.cents) / a.from.cents) * 100).toFixed(1)}%`
        : `is now ${money(a.price)}`;
      const by = c.record.next
        ? ` before it renews on ${inFull.format(new Date(`${c.record.next.date}T12:00:00Z`))}`
        : '';
      return `${renewal} ${rise}. Could you review it and offer a better price${by}?`;
    }
    case 'charged':
      return `I cancelled ${account} on ${onDayYear(a.cancelledOn)}, but was charged ${money(a.amount)} on ${onDayYear(a.on)}.\n\nPlease refund it and confirm that the account is cancelled.`;
    case 'conflict':
      return `Your latest bill for ${account} gives two answers, ${money(a.a)} and ${money(a.b)}.\n\nWhich one is right?`;
    case 'invoice':
      return `I have received your bill${about}${a.amount ? ` for ${money(a.amount)}` : ''}.\n\nCan you tell me what it is for?`;
  }
}
