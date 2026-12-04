import {
  addDays,
  addSpan,
  dayOf,
  daysBetween,
  startOfDay,
  ZONE,
} from '../dates.ts';
import type { Money } from '../money.ts';
import type { Payment } from '../types.ts';
import { amountNow, type Charge, chargesOf, first } from './charges.ts';
import { squash } from './facts.ts';
import { type Group, siteOf, tidy } from './group.ts';
import { nextAfter, type Rhythm, rhythmOf } from './rhythm.ts';
import type { Evidence, Fact, FactKind } from './types.ts';

export type Source = { itemId: string; quote: string } | { paymentId: string };
export type Sourced<T> = { value: T; from: Source[] };
export type State =
  | 'expected'
  | 'confirmed'
  | 'expecting_nothing'
  | 'overdue'
  | 'closed';
export type Next = {
  date: string;
  zone: string;
  amount: Money | null;
  from: Source[];
};
export type LastDay = {
  safeUntil: number;
  maybeUntil: number;
  now: 'open' | 'maybe_late' | 'too_late';
};
export type Stopped = {
  at: number;
  endsOn: string;
  confirmed: boolean;
  charges: string[];
  after: string | null;
};
export type ByUser = { at: number; after: string | null };
export type Offer = { endsOn: string; from: Money; to: Money; source: Source };
export type Paid = { date: string; amount: Money; at: number; from: Source[] };
export type MarkedPaid = { date: string; items: string[]; at: number };
export type Detail = Sourced<string> & { label: string };
export type CommitmentRecord = {
  state: State;
  next: Next | null;
  charge: Charge | null;
  owed: Charge[];
  charges: Charge[];
  rhythm: Rhythm | null;
  paidBy: Sourced<'automatic' | 'by_hand'> | null;
  stop: Sourced<string> | null;
  warning: Sourced<string> | null;
  lastDay: LastDay | null;
  stopped: Stopped | null;
  offer: Offer | null;
  paid: Paid | null;
  marked: { date: string; at: number; disputed: boolean } | null;
  details: Detail[];
  unproven: string[];
  onTimeline: boolean;
};

export const AHEAD_DAYS = 31;
const GRACE_DAYS = 5;
const UNSEEN_DAYS = 31;
const FORGOTTEN_DAYS = 180;
const REACH_DAYS = 35;
const PAID_DAYS = 7;
const MARK_DAYS = 5;
const DAY = 24 * 3600_000;

export function recordOf(
  g: Group,
  stoppedByUser: number | ByUser | null,
  now: number,
  bankSeenTo: number,
  since = 0,
  marks: MarkedPaid[] = [],
): CommitmentRecord {
  const t = Math.min(now, bankSeenTo);
  const today = dayOf(now, ZONE);
  const paidBy = howPaid(g);
  const automatic = paidBy?.value === 'automatic';
  const charges = chargesOf(g, automatic);
  const rhythm = rhythmOf(
    g.payments,
    g.every ?? latest(g, 'every')?.fact.span ?? null,
  );
  const byUser =
    typeof stoppedByUser === 'number'
      ? { at: stoppedByUser, after: null }
      : stoppedByUser;
  const stopped = stopOf(g, charges, byUser, automatic);
  const offer = offerOf(g, charges, rhythm, since);

  const open = charges.filter(
    (c) =>
      c.date !== null &&
      c.paidBy === null &&
      !forgotten(c, paidBy, since, today),
  );
  const asked = stopped
    ? open.filter(
        (c) =>
          ordinary(c, g, stopped, automatic) &&
          !(tooLate(c, stopped) && daysBetween(c.date!, today) > GRACE_DAYS),
      )
    : open;
  const marked = new Map(
    asked.flatMap((c) => {
      const m = markOf(c, marks);
      return m ? [[c, m] as const] : [];
    }),
  );
  const owed = asked.filter(
    (c) => !marked.has(c) || disputed(c, marked.get(c)!, g),
  );
  const charge = owed[0] ?? null;
  const quiet = asked.findLast(
    (c) => !owed.includes(c) && inView(marked.get(c)!, now),
  );
  let next: Next | null = charge ? fromCharge(charge, g, offer, charges) : null;
  let state: State = charge
    ? next!.amount && charge.stated.length
      ? 'confirmed'
      : 'expected'
    : 'expected';
  if (charge) {
    if (charge.failed || t >= dueBy(charge, automatic)) state = 'overdue';
  } else if (stopped) {
    const wait = waitFor(stopped, open, g, rhythm);
    next = wait && { date: wait.date, zone: wait.zone, amount: null, from: [] };
    const recent = g.payments.some(
      (p) =>
        stopped.charges.includes(p.id) && now - p.createdAt < AHEAD_DAYS * DAY,
    );
    const over =
      !wait || t >= startOfDay(addDays(wait.date, GRACE_DAYS + 1), wait.zone);
    state = over && !recent ? 'closed' : 'expecting_nothing';
  } else if (rhythm && g.payments.length > 0) {
    next = expected(
      g,
      rhythm,
      offer,
      charges,
      marks.filter((m) => !inView(m, now)),
    );
    if (
      t >=
      startOfDay(
        addDays(addSpan(next.date, rhythm.every), GRACE_DAYS + 1),
        ZONE,
      )
    )
      state = 'closed';
    else if (t >= startOfDay(addDays(next.date, GRACE_DAYS), ZONE))
      state = 'overdue';
  } else if (charges.length > 0 || g.payments.length > 0) {
    state = 'closed';
  }

  let mark: MarkedPaid | undefined = charge ? marked.get(charge) : undefined;
  if (quiet && (!charge || daysBetween(today, charge.date!) > AHEAD_DAYS)) {
    mark = marked.get(quiet)!;
    next = fromCharge(quiet, g, offer, charges);
    state = 'confirmed';
  } else if (
    !charge &&
    !stopped &&
    next &&
    charges.every((c) => c.paidBy !== null || c.date === null || marked.has(c))
  ) {
    mark = marks.findLast(
      (m) => m.items.length === 0 && inView(m, now) && near(m.date, next!.date),
    );
    if (mark) state = 'confirmed';
  }

  const unproven = unprovenIn(g);
  const lastDay =
    next && paidBy?.value !== 'by_hand' && !stopped
      ? lastDayOf(g, next, now)
      : null;
  const way = latest(g, 'stop');
  const soonest =
    next && lastDay
      ? earlier(next.date, dayOf(lastDay.safeUntil - 1, ZONE))
      : next?.date;
  const landed =
    stopped !== null &&
    g.payments.some(
      (p) =>
        stopped.charges.includes(p.id) && now - p.createdAt < AHEAD_DAYS * DAY,
    );
  return {
    state,
    next,
    charge,
    owed,
    charges,
    rhythm,
    paidBy,
    lastDay,
    stopped,
    offer,
    paid: stopped ? null : paidOf(g, charges, today),
    marked: mark
      ? {
          date: mark.date,
          at: mark.at,
          disputed: charge !== null && mark === marked.get(charge),
        }
      : null,
    stop: way ? sourced(way) : null,
    warning: warningOf(g, way?.item ?? null),
    details: detailsOf(g, unproven),
    unproven,
    onTimeline:
      state !== 'closed' &&
      (state === 'overdue' ||
        landed ||
        (mark !== undefined && state === 'confirmed') ||
        (soonest !== undefined && daysBetween(today, soonest) <= AHEAD_DAYS)),
  };
}

const near = (a: string, b: string): boolean =>
  Math.abs(daysBetween(a, b)) <= MARK_DAYS;
const inView = (m: MarkedPaid, now: number): boolean =>
  now < m.at + PAID_DAYS * DAY;

function markOf(c: Charge, marks: MarkedPaid[]): MarkedPaid | undefined {
  return marks.findLast((m) =>
    m.items.length > 0
      ? c.items.some((id) => m.items.includes(id))
      : near(c.date!, m.date),
  );
}

function disputed(c: Charge, m: MarkedPaid, g: Group): boolean {
  return g.items.some(
    (i) => i.at > m.at && i.from !== null && c.items.includes(i.itemId),
  );
}

function paidOf(g: Group, charges: Charge[], today: string): Paid | null {
  for (const c of [...charges].reverse()) {
    const p = g.payments.find((x) => x.id === c.paidBy);
    if (
      !p ||
      c.date === null ||
      c.stated.length === 0 ||
      c.knownAt > p.createdAt
    )
      continue;
    const until = addDays(dayOf(p.createdAt, ZONE), PAID_DAYS);
    if (today <= (until > c.date ? until : c.date))
      return {
        date: c.date,
        amount: moneyOf(p),
        at: p.createdAt,
        from: [{ paymentId: p.id }, ...sourcesOf(c)],
      };
  }
  return null;
}

export const dueBy = (c: Charge, automatic: boolean): number =>
  startOfDay(addDays(c.date!, automatic ? GRACE_DAYS : 1), c.zone);

export function sourcesOf(c: Charge): Source[] {
  const said = c.stated.at(-1);
  return said ? [{ itemId: said.itemId, quote: said.quote }] : [];
}

type Found = { item: Evidence; fact: Fact };

function latest(g: Group, kind: FactKind): Found | null {
  for (const item of [...g.items].reverse()) {
    const fact = first(item, kind);
    if (fact) return { item, fact };
  }
  return null;
}

const quoted = ({ item, fact }: Found): Source => ({
  itemId: item.itemId,
  quote: fact.quote,
});
const sourced = (f: Found): Sourced<string> => ({
  value: f.fact.text,
  from: [quoted(f)],
});
const earlier = (a: string, b: string) => (a < b ? a : b);

function howPaid(g: Group): Sourced<'automatic' | 'by_hand'> | null {
  const said = latest(g, 'paid_by');
  if (said)
    return {
      value: said.fact.text as 'automatic' | 'by_hand',
      from: [quoted(said)],
    };
  const card = [...g.payments].reverse().find((p) => p.cardSuffix !== null);
  return card ? { value: 'automatic', from: [{ paymentId: card.id }] } : null;
}

function warningOf(
  g: Group,
  stopItem: Evidence | null,
): Sourced<string> | null {
  const with_ = stopItem && first(stopItem, 'warning');
  if (with_) return sourced({ item: stopItem, fact: with_ });
  const any = latest(g, 'warning');
  return any ? sourced(any) : null;
}

function detailsOf(g: Group, unproven: string[]): Detail[] {
  const details = new Map<string, Detail>();
  for (const item of g.items) {
    if (unproven.includes(item.itemId)) continue;
    for (const f of item.facts) {
      const key = detailKind(f.label);
      if (f.kind === 'payment_details' && !details.has(key))
        details.set(key, {
          label: f.label ?? '',
          value: f.text,
          from: [{ itemId: item.itemId, quote: f.quote }],
        });
    }
  }
  return [...details.values()];
}

export function detailKind(label: string | null): string {
  const l = (label ?? '').toLowerCase();
  if (/biller/.test(l)) return 'biller';
  if (/bsb/.test(l)) return 'bsb';
  if (/account/.test(l)) return 'account';
  if (/payid/.test(l)) return 'payid';
  if (/ref|crn/.test(l)) return 'reference';
  return squash(l);
}

function unprovenIn(g: Group): string[] {
  const paidFrom = g.payments[0]?.createdAt ?? Infinity;
  const name = tidy(g.payments[0]?.description ?? '');
  return g.items
    .filter((i) => {
      if (i.from === null || i.at < paidFrom || !first(i, 'payment_details'))
        return false;
      const label = siteOf(i.from)?.label ?? '';
      return (
        label.length < 3 ||
        !(
          name.includes(label) ||
          (tidy(first(i, 'company')?.text ?? '') !== name &&
            tidy(first(i, 'company')?.text ?? '').includes(label))
        )
      );
    })
    .map((i) => i.itemId);
}

function stopOf(
  g: Group,
  charges: Charge[],
  byUser: ByUser | null,
  automatic: boolean,
): Stopped | null {
  let said: Found | null = null;
  let pausedOrStopped = false;
  for (const item of g.items) {
    const cancelled = first(item, 'cancelled');
    if (cancelled) said = { item, fact: cancelled };
    else if (first(item, 'resumed') && pausedOrStopped) said = null;
    if (cancelled || first(item, 'paused')) pausedOrStopped = true;
  }
  if (said && again(g, said.item.at)) said = null;
  const mine = byUser !== null && again(g, byUser.at) ? null : byUser;
  const times = [said?.item.at, mine?.at].filter(
    (x) => x !== undefined && x !== null,
  );
  if (times.length === 0) return null;
  const at = Math.min(...times);
  const given = said && first(said.item, 'ends_on')?.date;
  const stop: Stopped = {
    at,
    endsOn: given ?? dayOf(said?.item.at ?? at, ZONE),
    confirmed: said !== null,
    charges: [],
    after: mine?.after ?? null,
  };
  const fair = new Set(
    charges.filter((c) => ordinary(c, g, stop, automatic)).map((c) => c.paidBy),
  );
  const usual = g.payments
    .filter((p) => p.cents < 0 && p.createdAt <= at)
    .at(-1);
  stop.charges = g.payments
    .filter(
      (p) =>
        p.cents < 0 &&
        p.createdAt > at &&
        !fair.has(p.id) &&
        !(given && dayOf(p.createdAt, ZONE) < given) &&
        !(
          stop.after &&
          dayOf(p.createdAt, ZONE) <= addDays(stop.after, GRACE_DAYS)
        ) &&
        like(p, usual),
    )
    .map((p) => p.id);
  return stop;
}

function again(g: Group, since: number): boolean {
  return g.items.some(
    (i) =>
      i.at > since &&
      first(i, 'price', 'amount_due') !== undefined &&
      (i.kind === 'trial' ||
        i.kind === 'subscription' ||
        (i.kind === 'renewal' && first(i, 'due_date') !== undefined)),
  );
}

function like(p: Payment, usual: Payment | undefined): boolean {
  if (!usual) return true;
  const [a, b] = [moneyOf(p), moneyOf(usual)];
  return (
    a.currency !== b.currency ||
    (a.cents >= b.cents / 2 && a.cents <= b.cents * 1.5)
  );
}

const tooLate = (c: Charge, s: Stopped): boolean =>
  c.date !== null && s.after !== null && c.date <= s.after;

function ordinary(
  c: Charge,
  g: Group,
  s: Stopped,
  automatic: boolean,
): boolean {
  if (tooLate(c, s)) return true;
  if (c.periodEnd !== null) return c.periodEnd <= s.endsOn;
  const billed = g.items.some(
    (i) => c.items.includes(i.itemId) && i.kind === 'bill',
  );
  if (c.date !== null && c.date < dayOf(s.at, ZONE))
    return billed || !automatic;
  return billed && !automatic && !trialOf(c, g);
}

export function trialOf(c: Charge, g: Group): boolean {
  return g.items.some(
    (i) =>
      c.items.includes(i.itemId) &&
      (i.kind === 'trial' || first(i, 'trial_end') !== undefined),
  );
}

function waitFor(
  s: Stopped,
  open: Charge[],
  g: Group,
  rhythm: Rhythm | null,
): { date: string; zone: string } | null {
  const day = dayOf(s.at, ZONE);
  const charge = open.find((c) => c.date! >= day && !tooLate(c, s));
  if (charge) return { date: charge.date!, zone: charge.zone };
  if (!rhythm || g.payments.length === 0) return null;
  let date = nextAfter(g.payments, rhythm);
  while (date < day || (s.after !== null && date <= s.after))
    date = addSpan(date, rhythm.every);
  return { date, zone: ZONE };
}

function forgotten(
  c: Charge,
  paidBy: CommitmentRecord['paidBy'],
  since: number,
  today: string,
): boolean {
  const late = daysBetween(c.date!, today);
  if (c.failed || late <= UNSEEN_DAYS) return false;
  if (paidBy?.value === 'automatic' || c.date! < dayOf(since, ZONE))
    return true;
  return paidBy === null && late > FORGOTTEN_DAYS;
}

function fromCharge(
  c: Charge,
  g: Group,
  offer: Offer | null,
  charges: Charge[],
): Next {
  const amount = amountNow(c);
  if (amount) {
    const said = c.stated.at(-1)!;
    return {
      date: c.date!,
      zone: c.zone,
      amount,
      from: [{ itemId: said.itemId, quote: said.quote }],
    };
  }
  const guess =
    g.payments.length > 0 ? amountOn(c.date!, g, offer, charges) : null;
  const dated = g.items.find((i) => i.itemId === c.items[0])!;
  const said = first(dated, 'due_date', 'trial_end', 'price_from');
  return {
    date: c.date!,
    zone: c.zone,
    amount: guess?.value ?? null,
    from: [
      ...(said ? [quoted({ item: dated, fact: said })] : []),
      ...(guess?.from ?? []),
    ],
  };
}

function expected(
  g: Group,
  rhythm: Rhythm,
  offer: Offer | null,
  charges: Charge[],
  marks: MarkedPaid[],
): Next {
  const last = g.payments.at(-1)!;
  const also = marks
    .filter((m) => daysBetween(dayOf(last.createdAt, ZONE), m.date) > MARK_DAYS)
    .map((m) => ({
      ...last,
      id: `marked ${m.date}`,
      createdAt: startOfDay(m.date, ZONE),
    }));
  const date = nextAfter([...g.payments, ...also], rhythm);
  const amount = amountOn(date, g, offer, charges);
  return { date, zone: ZONE, amount: amount.value, from: amount.from };
}

function amountOn(
  date: string,
  g: Group,
  offer: Offer | null,
  charges: Charge[],
): Sourced<Money> {
  const last = g.payments.at(-1)!;
  const past: Source = { paymentId: last.id };
  const undated = charges.find(
    (c) => c.date === null && c.paidBy === null && c.stated.length > 0,
  );
  if (undated) {
    const said = undated.stated.at(-1)!;
    return {
      value: said.money,
      from: [{ itemId: said.itemId, quote: said.quote }, past],
    };
  }
  if (offer && offer.endsOn <= date)
    return { value: offer.to, from: [offer.source, past] };
  for (const item of [...g.items].reverse()) {
    const [price, from] = [
      first(item, 'price', 'amount_due'),
      first(item, 'price_from'),
    ];
    const starts =
      from?.date ??
      (item.kind === 'price_change' ? dayOf(item.at, ZONE) : null);
    if (
      price &&
      starts &&
      starts <= date &&
      starts > dayOf(last.createdAt, ZONE)
    )
      return {
        value: price.money!,
        from: [quoted({ item, fact: price }), past],
      };
  }
  return { value: moneyOf(last), from: [past] };
}

export function moneyOf(p: Payment): Money {
  return p.foreign
    ? { cents: Math.abs(p.foreign.cents), currency: p.foreign.currency }
    : { cents: Math.abs(p.cents), currency: 'AUD' };
}

function lastDayOf(g: Group, next: Next, now: number): LastDay {
  const notice = latest(g, 'notice')?.fact.span;
  const days = !notice
    ? 0
    : notice.unit === 'day'
      ? notice.n
      : notice.unit === 'week'
        ? notice.n * 7
        : daysBetween(
            addSpan(next.date, { ...notice, n: -notice.n }),
            next.date,
          );
  const day = addDays(next.date, -days);
  const safeUntil = startOfDay(day, next.zone);
  const maybeUntil = startOfDay(addDays(day, 1), next.zone);
  return {
    safeUntil,
    maybeUntil,
    now:
      now < safeUntil ? 'open' : now < maybeUntil ? 'maybe_late' : 'too_late',
  };
}

function offerOf(
  g: Group,
  charges: Charge[],
  rhythm: Rhythm | null,
  since: number,
): Offer | null {
  if (g.payments.length === 0) return null;
  const lastPaid = dayOf(g.payments.at(-1)!.createdAt, ZONE);
  const kinds: ('later_offer' | 'joining_offer')[] = [
    'later_offer',
    'joining_offer',
  ];
  for (const kind of kinds) {
    const found = latest(g, kind);
    const start =
      found &&
      (kind === 'joining_offer'
        ? joined(g, since)
        : startAfter(found.item, g, charges, rhythm));
    if (!found || !start) continue;
    const endsOn = addSpan(start, found.fact.span!);
    if (endsOn <= lastPaid) continue;
    const last = moneyOf(g.payments.at(-1)!);
    const from =
      kind === 'later_offer'
        ? (first(found.item, 'amount_due', 'price')?.money ?? last)
        : last;
    const full =
      first(found.item, 'full_price')?.money ??
      latest(g, 'full_price')?.fact.money;
    const off = first(found.item, 'discount')?.money;
    const to =
      full && full.currency === from.currency && full.cents > from.cents
        ? full
        : off && off.currency === from.currency
          ? { cents: from.cents + off.cents, currency: from.currency }
          : null;
    if (to) return { endsOn, from, to, source: quoted(found) };
  }
  return null;
}

function joined(g: Group, since: number): string | null {
  const firstPaid = g.payments[0]!.createdAt;
  return firstPaid - since > REACH_DAYS * DAY ? dayOf(firstPaid, ZONE) : null;
}

function startAfter(
  item: Evidence,
  g: Group,
  charges: Charge[],
  rhythm: Rhythm | null,
): string | null {
  const paid = g.payments.find((p) => p.createdAt > item.at);
  if (paid) return dayOf(paid.createdAt, ZONE);
  const day = dayOf(item.at, ZONE);
  return (
    charges.find((c) => c.date !== null && c.date >= day)?.date ??
    (rhythm ? nextAfter(g.payments, rhythm) : null)
  );
}
