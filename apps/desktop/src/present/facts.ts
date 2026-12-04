import type { Commitment } from '../core/commitments/build.ts';
import type { Finding } from '../core/commitments/findings.ts';
import {
  BEFORE_LAST_DAY,
  type Happened,
} from '../core/commitments/happened.ts';
import type { Source } from '../core/commitments/record.ts';
import { dayOf, daysBetween, type Span, ZONE } from '../core/dates.ts';
import type { Money } from '../core/money.ts';
import type { Board, BoardPayment } from '../core/view.ts';
import { askedFor, noReply, upTo } from './copy.ts';
import {
  atMoment,
  away,
  inMonthYear,
  money,
  ofMonth,
  onDay,
  onDayYear,
  today,
} from './format.ts';
import { paymentsOf } from './rows.ts';
import { isLate, markedPaid, settled } from './state.ts';
import { askedWhen, finding, hasNotice, noChange, tag } from './status.ts';

export type Top = {
  big: string;
  line: string | null;
  also: string[];
  late: boolean;
  good?: boolean;
};

export type Fact = {
  label: string;
  value: string;
  copy?: string;
  act?: boolean;
};

const RECENT_PAYMENTS = 6;

const when = (date: string, now: number): string =>
  `${onDay(date)} · ${away(date, now)}`;
const isAutomatic = (c: Commitment): boolean =>
  c.record.paidBy?.value === 'automatic';
const isYearly = (c: Commitment): boolean =>
  c.record.rhythm?.every.unit === 'year' && c.record.rhythm.every.n === 1;
const dueWhen = (c: Commitment, now: number): string =>
  `${isAutomatic(c) ? '' : 'Due '}${when(c.record.next!.date, now)}`;
const each = (s: Span | undefined): string =>
  s === undefined
    ? ''
    : s.n === 1
      ? ` a ${s.unit}`
      : ` every ${s.n} ${s.unit}s`;

function sinceOf(c: Commitment): string | null {
  const { since } = c.about;
  return (
    since && `${since.atLeast ? 'at least ' : ''}${inMonthYear(since.date)}`
  );
}
const sameSince = (c: Commitment): string | null => {
  const since = sinceOf(c);
  return since && `Same price since ${since}`;
};

export function topOf(c: Commitment, board: Board): Top {
  const { now } = board;
  const calm = (big: string, line: string | null = null): Top => ({
    big,
    line,
    also: [],
    late: false,
  });
  const { record: r } = c;
  const answered =
    c.happened.some((h) => h.type === 'lower' || h.type === 'replied') &&
    !c.snoozed;
  if (settled(c) && !answered)
    return calm(
      `Paid on ${onDay(today(r.paid!.at))}`,
      `${r.paid!.date < today(now) ? 'Was due' : 'Due'} ${onDay(r.paid!.date)}`,
    );
  if (c.waiting) return calm(askedFor(c.asked!), askedWhen(c));
  const [first, ...rest] = c.happened;
  if (first?.type === 'lower' && c.asked?.outcome === 'lower') {
    const { to, first: opened, price } = c.asked;
    const was = opened.price ?? price;
    const year =
      c.about.yearAgo && c.about.yearAgo.was.currency === to.currency
        ? to.cents - c.about.yearAgo.was.cents
        : null;
    const also =
      year === null || year === 0
        ? []
        : [
            `Still ${money({ ...to, cents: Math.abs(year) })} ${year > 0 ? 'more' : 'less'} than last year`,
          ];
    return {
      big: `${money({ ...to, cents: was.cents - to.cents })} less`,
      line: `Down to ${money(to)} from ${money(was)}`,
      also,
      late: false,
      good: true,
    };
  }
  if (first) {
    const { big, line } = said(first, c, now);
    return {
      big,
      line,
      also: rest
        .map((h) => (h.finding ? finding(h.finding, now) : (tag(h) ?? '')))
        .filter(Boolean),
      late: isLate(c),
    };
  }
  if (r.state === 'closed') return calm('Finished');
  if (r.stopped) return calm('Watching that no charge lands', watched(c, now));
  if (markedPaid(c))
    return calm('You marked this paid', 'The bank has not shown it yet');
  if (!r.next) return calm('Nothing more is expected');
  switch (c.kind) {
    case 'optional':
      return c.about.perYear
        ? calm(`${money(c.about.perYear)} a year`, sameSince(c))
        : calm(dueWhen(c, now), sameSince(c));
    case 'free_to_change':
      return comparedOf(c) ?? calm(dueWhen(c, now), sameSince(c));
    case 'one_off':
      return calm(dueWhen(c, now));
    case 'locked_in':
    case null:
      return calm(dueWhen(c, now), sameSince(c));
  }
}

function comparedOf(c: Commitment): Top | null {
  const { yearAgo } = c.about;
  if (!yearAgo) return null;
  if (yearAgo.by === 0)
    return {
      big: 'Same price as a year ago',
      line: sameSince(c),
      also: [],
      late: false,
    };
  const up = yearAgo.by > 0;
  const by = money({ ...yearAgo.was, cents: Math.abs(yearAgo.by) });
  return {
    big: `${up ? 'Up' : 'Down'} ${by} on a year ago`,
    also: [],
    late: false,
    line: `A ${yearAgo.percent.replace('-', '')}% ${up ? 'rise' : 'drop'}, from ${money(yearAgo.was)} to ${money(yearAgo.now)}`,
  };
}

function watched(c: Commitment, now: number): string {
  const { stopped, next } = c.record;
  const how = stopped!.confirmed
    ? 'Cancelled.'
    : 'You cancelled it, they have not confirmed.';
  if (stopped!.after && stopped!.after >= today(now))
    return `${how} It was too late to stop ${onDay(stopped!.after)}’s charge`;
  if (!next) return how.replace(/\.$/, '');
  return next.date >= today(now)
    ? `${how} One would land ${onDay(next.date)}`
    : `${how} One would have landed ${onDay(next.date)}, and none was seen`;
}

function said(
  h: Happened,
  c: Commitment,
  now: number,
): { big: string; line: string | null } {
  const { record: r, about } = c;
  const f = h.finding;
  const amount = (name: string) => money(of(f!, name, c));
  switch (h.type) {
    case 'charged_anyway':
      return {
        big: `Charged ${amount('amount')} after cancelling`,
        line: `On ${onDay(f!.values.date!)}. Cancelled on ${onDay(today(r.stopped!.at))}`,
      };
    case 'failed': {
      const by = r.charge?.failed?.fixBy;
      return {
        big: 'Payment failed',
        line: by
          ? `They want it fixed by ${when(by, now)}`
          : `Was due ${onDay(f!.values.date!)}`,
      };
    }
    case 'late':
      return {
        big: 'Not seen in the bank yet',
        line: `Expected ${when(f?.values.date ?? r.next!.date, now)}`,
      };
    case 'overdue': {
      const date = f?.values.date ?? r.next!.date;
      const n = daysBetween(date, today(now));
      const was = `${f ? 'Was due' : 'Expected'} ${onDay(date)}`;
      return {
        big: `${n} ${n === 1 ? 'day' : 'days'} overdue`,
        line: r.marked?.disputed ? `They say this is not paid. ${was}` : was,
      };
    }
    case 'lower':
      return { big: 'Lower price', line: null };
    case 'no_reply': {
      const left = r.lastDay
        ? daysBetween(today(now), dayOf(r.lastDay.safeUntil - 1, ZONE))
        : null;
      return {
        big: noReply.big,
        line: noReply.line(
          today(c.asked!.at),
          daysBetween(today(c.asked!.at), today(now)),
          left !== null && left >= 0 && left <= BEFORE_LAST_DAY ? left : null,
        ),
      };
    }
    case 'replied':
      return noChange(c)
        ? {
            big: `No change: still ${money(r.next?.amount ?? c.asked!.price!)}`,
            line: 'They answered, but the price is the same.',
          }
        : {
            big: 'They replied',
            line: c.asked?.reply?.read === false ? 'Not read yet.' : null,
          };
    case 'two_answers': {
      const { what, a, b } = f!.values;
      if (what === 'amount')
        return {
          big: 'Two different amounts',
          line: `${amount('a')} and ${amount('b')}`,
        };
      return what === 'date'
        ? { big: 'Two different dates', line: `${onDay(a!)} and ${onDay(b!)}` }
        : { big: 'Two sets of payment details', line: `${a} and ${b}` };
    }
    case 'unknown': {
      const { usual } = about;
      return {
        big: 'Amount not known yet',
        line: usual
          ? `Last ${money(usual.last)}${usual.low.cents === usual.high.cents ? '' : `, usually ${money(usual.low)} to ${money(usual.high)}`}`
          : dueWhen(c, now),
      };
    }
    case 'trial': {
      const by =
        r.lastDay?.now === 'open'
          ? ` Cancel by ${atMoment(r.lastDay.safeUntil)}`
          : '';
      return {
        big: `Free trial ends ${onDay(f!.values.date!)}`,
        line: `Then ${amount('amount')}${each(r.rhythm?.every)}.${by}`.replace(
          /\.$/,
          '',
        ),
      };
    }
    case 'rise': {
      if (f!.type === 'discount_ending')
        return {
          big: `Discount ends ${onDay(f!.values.date!)}`,
          line: `${amount('from')} becomes ${amount('to')}`,
        };
      return {
        big: `Up ${amount('by')}${isYearly(c) ? ' this year' : each(r.rhythm?.every)}`,
        line: `From ${amount('from')}${isYearly(c) ? ' last year' : ''} to ${amount('to')}, up ${f!.values.percent}%.`,
      };
    }
    case 'jump':
      return {
        big: 'Higher than usual',
        line: `${money(h.jump!.amount)}. The most in the year before was ${money(h.jump!.most)}`,
      };
    case 'due':
      return {
        big: `Due ${when(f?.values.date ?? r.next!.date, now)}`,
        line: r.marked?.disputed ? 'They say this is not paid' : null,
      };
  }
}

function of(f: Finding, name: string, c: Commitment): Money {
  const currency =
    f.values.currency ?? c.record.next?.amount?.currency ?? 'AUD';
  return { cents: Math.round(Number(f.values[name]) * 100), currency };
}

export function rowsOf(
  c: Commitment,
  board: Board,
  top: Top = topOf(c, board),
): Fact[] {
  const { now } = board;
  const { record: r, about, kind, happened } = c;
  const out: Fact[] = [];
  const add = (
    label: string,
    value: string | null | undefined,
    more: Partial<Fact> = {},
  ) => {
    if (value) out.push({ label, value, ...more });
  };
  const has = (...types: Happened['type'][]) =>
    happened.some((h) => types.includes(h.type));
  if (settled(c)) {
    add('Next', r.next && when(r.next.date, now));
    return out;
  }
  const calm =
    happened.length === 0 &&
    !r.stopped &&
    !markedPaid(c) &&
    r.state !== 'closed';
  const dated = [top.big, top.line].some(
    (t) => r.next && t?.includes(onDay(r.next.date)),
  );
  if (
    r.next &&
    r.state !== 'closed' &&
    !r.stopped &&
    !dated &&
    !has('overdue', 'late', 'failed')
  )
    add(
      isAutomatic(c) ? (isYearly(c) ? 'Renews' : 'Next payment') : 'Due',
      when(r.next.date, now),
    );
  const { lastDay } = r;
  if (
    lastDay &&
    !has('trial') &&
    c.actions.some((a) => a.kind === 'cancel') &&
    (hasNotice(c) || isYearly(c))
  ) {
    add(
      'Last safe moment to act',
      lastDay.now === 'open'
        ? when(dayOf(lastDay.safeUntil - 1, ZONE), now)
        : lastDay.now === 'maybe_late'
          ? 'Today, it may be too late'
          : 'Passed',
      { act: lastDay.now !== 'too_late' },
    );
  }
  if (
    (kind === 'locked_in' || (kind === 'free_to_change' && !calm)) &&
    about.yearAgo &&
    about.yearAgo.by !== 0 &&
    !has('rise')
  ) {
    add(
      'A year ago',
      `${money(about.yearAgo.was)}, so ${about.yearAgo.by > 0 ? 'up' : 'down'} ${about.yearAgo.percent.replace('-', '')}%`,
    );
  }
  if (kind === 'free_to_change' && about.perYear && !isYearly(c) && !r.stopped)
    add('Cost per year', money(about.perYear));
  if (
    !r.stopped &&
    !top.line?.startsWith('Same price') &&
    !has('rise', 'trial') &&
    !priceChanged(c, paidOf(c, board))
  )
    add('Same price since', sinceOf(c));
  if (kind === 'optional' && about.total && about.total.count > 1)
    add(
      'Paid so far',
      `${money({ cents: about.total.aud, currency: 'AUD' })} over ${about.total.count} payments`,
    );
  if (about.late && about.late.late > 0)
    add(`Last ${about.late.of} bills`, `${about.late.late} paid late`);
  if (about.firstTime && !isAutomatic(c))
    add('Paid before', 'No earlier payment to them seen');
  const bill = c.actions.find((a) => a.kind === 'paid');
  if (bill?.kind === 'paid') {
    if (r.details.length === 0) add('To pay with', 'Not found in the bill');
    else if (bill.amount)
      add('Amount', money(bill.amount), {
        copy: (bill.amount.cents / 100).toFixed(2),
      });
    for (const d of r.details)
      add(d.label || 'To pay with', d.value, { copy: d.value });
  }
  add('They warn', r.stopped ? null : r.warning?.value);
  return out;
}

const paidOf = (c: Commitment, board: Board): BoardPayment[] =>
  paymentsOf(board, c).map((p) => p.payment);

function priceChanged(c: Commitment, paid: BoardPayment[]): boolean {
  if (c.kind === 'one_off' || c.record.stopped) return false;
  const recent = paid.slice(-RECENT_PAYMENTS);
  return recent.some(
    (p) =>
      p.money.cents !== recent[0]!.money.cents ||
      p.money.currency !== recent[0]!.money.currency,
  );
}

export function sourceOf(
  c: Commitment,
  board: Board,
): { itemId: string | null; words: string } {
  const reply = c.asked?.reply;
  const said: Source[] = [
    ...(reply ? [{ itemId: reply.itemId, quote: '' }] : []),
    ...c.happened.flatMap((h) => h.finding?.sources ?? []),
    ...(c.record.next?.from ?? []),
  ];
  const itemId =
    said.flatMap((s) => ('itemId' in s ? [s.itemId] : []))[0] ?? c.items.at(-1);
  const item = itemId === undefined ? undefined : board.items[itemId];
  if (item) {
    const day = today(item.at);
    return {
      itemId: itemId!,
      words: `${item.title}, ${item.from ? 'email' : 'document'}, ${day.slice(0, 4) === today(board.now).slice(0, 4) ? ofMonth(day) : onDayYear(day)}`,
    };
  }
  const n = paidOf(c, board).length;
  return {
    itemId: null,
    words:
      n > 1
        ? `Looks like a regular payment, ${n} bank payments`
        : 'Seen in the bank',
  };
}

export function foundOf(
  c: Commitment,
): { at: number; line: string; sources: Source[] } | null {
  const { asked } = c;
  if (!asked) return null;
  const rise = c.happened.find((h) => h.type === 'rise')?.finding;
  const { price, at } = asked.first;
  const stated =
    price &&
    c.record.charges
      .flatMap((x) => x.stated)
      .findLast(
        (s) =>
          s.at <= at &&
          s.money.cents === price.cents &&
          s.money.currency === price.currency,
      );
  if (!stated) {
    const f =
      c.happened.find((h) => h.finding && asked.seen.includes(h.key))
        ?.finding ?? c.findings[0];
    return f
      ? { at: asked.at, line: finding(f, asked.at), sources: f.sources }
      : null;
  }
  const paid = rise?.sources.filter((s) => 'paymentId' in s) ?? [];
  const from = rise ? of(rise, 'from', c) : null;
  return {
    at: stated.at,
    line: upTo(from && { ...price, cents: price.cents - from.cents }, price),
    sources: [{ itemId: stated.itemId, quote: stated.quote }, ...paid],
  };
}
