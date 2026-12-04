import type { Asked } from '../core/commitments/asked.ts';
import type { Money } from '../core/money.ts';
import type { Missing, NotOpened } from '../core/types.ts';
import { money, onDay } from './format.ts';

export const letterGoes = {
  approve: 'Approve and send',
  again: 'Send again',
  discard: 'Discard',
  sending: 'Sending',
  failed: "Mail didn't answer, so nothing was sent. Your letter is still here.",
  sent: (company: string) => `Letter sent to ${company}`,
  yours: 'Your letter',
  open: 'Open',
  leaves: (to: string) => `Only this letter leaves your computer, to ${to}.`,
  name: 'Your full name',
  why: 'Companies ask who is writing.',
  signs: (name: string) => `${name}, at the end of every letter`,
  unsigned: 'Not given yet. It is asked for before the first letter',
  change: 'Change',
  save: 'Save',
};

export const signed = (text: string, name: string | null): string =>
  name === null ? text : `${text}\n${name}`;

export const modelRow = (name: string): string =>
  `Built to run on this computer. Here it calls Base Compute's endpoint, ${name}`;

export const askedFor = (a: Asked): string =>
  a.price ? 'Asked for a better price' : 'You wrote to them';

export const comesNext = {
  back: (day: string) =>
    `I'll bring this back when they answer, or on ${onDay(day)} if they haven't.`,
  charged: (amount: Money, day: string) =>
    `${money(amount)} should be charged on ${onDay(day)}.`,
};

const days = (n: number): string => `${n} ${n === 1 ? 'day' : 'days'}`;

export const noReply = {
  big: 'No reply yet',
  note: 'no reply',
  line: (sent: string, ago: number, left: number | null) =>
    `Sent ${onDay(sent)}, ${days(ago)} ago.${left === null ? '' : ` ${days(left)} left to act.`}`,
};

export const downTo = (to: Money): string => `Down to ${money(to)}`;

export const upTo = (by: Money | null, to: Money): string =>
  by === null
    ? `Found a price of ${money(to)}`
    : `Found a rise of ${money(by)}`;

export const expand = { label: 'Expand', title: 'Everything about it (→)' };

export const theCase = {
  title: 'The case so far',
  asked: (a: Asked) =>
    a.price ? 'You asked for a better price' : 'You wrote to them',
  again: 'You wrote again',
  replied: (company: string) => `${company} replied`,
  sent: 'Sent',
  reply: 'Reply',
  next: 'Next',
};

export const menuBar = {
  needs: (n: number) =>
    n === 0 ? 'Nothing needs you' : `${n} ${n === 1 ? 'needs' : 'need'} you`,
  bill: (company: string, headline: string) => `${company}: ${headline}`,
  more: (n: number) => `and ${n} more`,
  name: 'CoverBase',
  open: 'Open CoverBase',
  quit: 'Quit',
  watching: 'CoverBase is still watching. Find it in the menu bar.',
};

export const firstRead = {
  title: 'First read',
  opening:
    'Reading your mail for the first time. This takes about half a minute and only happens once.',
  does: [
    'I find what you pay for, in your mail and your bank.',
    'I tell you when something changes, or a deadline is close.',
    'I never pay anything, and never send anything without your approval.',
  ],
  mail: 'Mail checked',
  money: 'About money',
  found: 'Commitments found',
  finished: (mail: number, found: number, needs: number, added: number) =>
    `Read ${mail} ${mail === 1 ? 'email' : 'emails'}. Found ${found} ${found === 1 ? 'commitment' : 'commitments'}. ${[menuBar.needs(needs), ...(added > 0 ? [`${added} ${added === 1 ? 'is' : 'are'} new`] : [])].join(', ')}.`,
};

export const fresh = {
  note: 'new',
  line: (n: number) => `${n} new, nothing unusual.`,
  keep: (n: number) => (n === 1 ? 'Keep it quiet' : 'Keep them quiet'),
  look: (n: number) => (n === 1 ? 'Look at it' : 'Look through them'),
  kept: (n: number) =>
    `${n} kept quiet until ${n === 1 ? 'it changes' : 'they change'}`,
  right: 'Looks right',
  said: 'looks right, quiet until it changes',
};

export const copying = { copy: 'Copy', done: 'Copied' };

export const appearance = {
  label: 'Appearance',
  system: 'Match System',
  light: 'Light',
  dark: 'Dark',
};

export function missing(why: Missing, opening: boolean): string {
  const said =
    why === 'gone'
      ? 'This is no longer in your mailbox.'
      : 'Mail is not answering, so this could not be fetched.';
  return opening ? `${said} This is how it starts:` : said;
}

export function notOpened(why: NotOpened): string {
  switch (why) {
    case 'gone':
      return 'This is no longer in your mailbox.';
    case 'unreachable':
      return missing('unreachable', false);
    case 'not_pdf':
      return 'This is not a PDF, so it was not opened.';
    case 'no_viewer':
      return 'Your computer could not open it.';
  }
}
