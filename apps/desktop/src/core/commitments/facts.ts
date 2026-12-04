import {
  addDays,
  dayOf,
  daysBetween,
  isDay,
  type Span,
  span,
  ZONE,
  zoneOf,
} from '../dates.ts';
import { money } from '../money.ts';
import { FACT_KINDS, type Fact, type FactKind } from './types.ts';

const MOST = 40;
const MONEY = new Set<FactKind>([
  'amount_due',
  'price',
  'full_price',
  'discount',
]);
const DATES = new Set<FactKind>([
  'due_date',
  'price_from',
  'trial_end',
  'fix_by',
  'period_end',
  'ends_on',
]);
const SPANS = new Set<FactKind>([
  'every',
  'joining_offer',
  'later_offer',
  'notice',
]);
const REFERENCES = [
  'policy',
  'account',
  'device',
  'order',
  'invoice',
  'payment',
];
const MONTHS = [
  'jan',
  'feb',
  'mar',
  'apr',
  'may',
  'jun',
  'jul',
  'aug',
  'sep',
  'oct',
  'nov',
  'dec',
];
const MONTH =
  /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)(?:uary|ruary|ch|il|e|y|ust|t|tember|ober|ember)?\b/i;
const MONTH_ALL = new RegExp(MONTH.source, 'gi');
const SHORTEST_QUOTE = 3;
const CLOSE = 120;

export const FACTS_SCHEMA = {
  type: 'array',
  maxItems: MOST,
  items: {
    type: 'object',
    additionalProperties: false,
    required: ['quote', 'kind', 'value', 'label'],
    properties: {
      quote: { type: 'string' },
      kind: { type: 'string', enum: FACT_KINDS },
      value: { type: 'string' },
      label: { type: ['string', 'null'] },
    },
  },
};

export type Part = { name: string; text: string };
type Raw = { kind: string; value: string; label: string | null; quote: string };

const MATTERS: FactKind[][] = [
  ['amount_due'],
  ['due_date', 'trial_end', 'fix_by'],
  ['payment_details'],
];
const OFTEN =
  /\b(?:every|each|per|paid|an?)\s+(?:\d+\s+)?(?:year|quarter|month|fortnight|week)|\/\s*(?:\d+\s*)?(?:year|quarter|month|week)|\b(?:annually|yearly|quarterly|monthly|fortnightly|weekly)\b/i;
const AFTER_AMOUNT = new RegExp(
  `^\\s*((?:paid )?(?:${OFTEN.source})\\w*)`,
  'i',
);
const NOT_OFTEN = new Set<FactKind>([
  'warning',
  'notice',
  'no_replies',
  'joining_offer',
  'later_offer',
  'period_end',
]);
const OFF = /(\S*\d[\d.,]*)\s*off\b/i;
const PERIOD =
  /\b\d{1,2}\s+[A-Z][a-z]+(?:\s+\d{4})?\s+(?:to|until|[-\u2013])\s+(\d{1,2}\s+[A-Z][a-z]+\s+\d{4})\b/;
const TAKEN = /\bautomatically\b|\bwe will charge\b|\bwill be charged\b/i;
const NOT_TAKEN =
  /\b(?:not|never|won't|will not|does not|do not|cannot|can't)\b/i;
const CARD = /\b(card|visa|mastercard|amex|payment method)\b/i;
const BY_HAND = /\b(BPAY|biller|BSB|PayID|IBAN|payment reference)\b/i;

export function check(
  raw: unknown,
  parts: Part[],
  hasImages: boolean,
  sentAt: number,
): { facts: Fact[]; doubtful: boolean } {
  if (!Array.isArray(raw)) return { facts: [], doubtful: true };
  const plain = parts.map(readied);
  const facts: Fact[] = [];
  const lost = new Set<FactKind>();
  const seen = new Set<string>();
  let malformed = false;
  const keep = (fact: Fact) => {
    const key = [fact.kind, fact.text, fact.label, fact.part].join('\n');
    if (!seen.has(key)) facts.push(fact);
    seen.add(key);
  };
  for (const r of raw.slice(0, MOST)) {
    if (!isRaw(r)) {
      malformed = true;
      continue;
    }
    if (!FACT_KINDS.includes(r.kind as FactKind)) continue;
    const kind = kindOf(r);
    const fact = one(kind, r, plain, hasImages, sentAt);
    if (fact) keep(fact);
    else if (
      /\d/.test(r.value) &&
      (!MONEY.has(kind) || (money(r.value)?.cents ?? 0) > 0) &&
      !CARD.test(r.value) &&
      !r.value.includes('%')
    )
      lost.add(kind);
  }
  for (const f of [...facts]) {
    const often =
      NOT_OFTEN.has(f.kind) || f.quote.includes('%')
        ? null
        : OFTEN.exec(f.quote);
    const every = often && span(often[0]);
    const behind = MONEY.has(f.kind) && !often ? after(f, parts) : null;
    if (behind && !facts.some((x) => x.kind === 'every'))
      keep({
        ...bare(f),
        kind: 'every',
        text: behind.words,
        quote: behind.words,
        span: behind.span,
      });
    if (every && !facts.some((x) => x.kind === 'every'))
      keep({ ...bare(f), kind: 'every', text: often[0], span: every });
    if (
      (f.kind === 'amount_due' || f.kind === 'price') &&
      TAKEN.test(f.quote) &&
      !NOT_TAKEN.test(f.quote) &&
      !facts.some((x) => x.kind === 'paid_by')
    )
      keep({ ...bare(f), kind: 'paid_by', text: 'automatic' });
    const off =
      f.kind === 'joining_offer' || f.kind === 'later_offer'
        ? OFF.exec(f.quote)
        : null;
    const discount = off && money(off[1]!);
    if (
      discount &&
      discount.cents !== 0 &&
      !facts.some((x) => x.kind === 'discount')
    ) {
      keep({
        ...bare(f),
        kind: 'discount',
        text: off[1]!,
        money: { ...discount, cents: Math.abs(discount.cents) },
      });
    }
  }
  if (
    facts.some((f) => f.kind === 'amount_due') &&
    !facts.some((f) => f.kind === 'period_end')
  ) {
    for (const p of parts) {
      const m = PERIOD.exec(p.text);
      const date = m && parseDay(m[1]!);
      if (date)
        keep({
          kind: 'period_end',
          text: date,
          label: null,
          quote: m[0].replace(/\s+/g, ' '),
          part: p.name,
          fromImage: false,
          date,
        });
    }
  }
  const doubtful = MATTERS.some(
    (kinds) =>
      kinds.some((k) => lost.has(k)) &&
      !facts.some((f) => kinds.includes(f.kind)),
  );
  return { facts, doubtful: malformed || doubtful };
}

function after(f: Fact, parts: Part[]): { words: string; span: Span } | null {
  const text = parts.find((p) => p.name === f.part)?.text ?? '';
  const at = text.indexOf(f.quote);
  if (at < 0) return null;
  const m = AFTER_AMOUNT.exec(
    text.slice(at + f.quote.length, at + f.quote.length + 30),
  );
  const s = m && span(m[1]!);
  return s ? { words: m[1]!, span: s } : null;
}

function bare(f: Fact): Fact {
  const { money: _m, date: _d, span: _s, printedIn: _p, ...rest } = f;
  return rest;
}

function kindOf(r: Raw): FactKind {
  if (
    r.kind === 'reference' &&
    (BY_HAND.test(r.quote) || BY_HAND.test(r.label ?? ''))
  )
    return 'payment_details';
  if (r.kind === 'price' && /\d\s*(%\s*)?off\b/i.test(r.quote))
    return 'discount';
  return r.kind as FactKind;
}

function one(
  kind: FactKind,
  r: Raw,
  parts: Readied[],
  hasImages: boolean,
  sentAt: number,
): Fact | null {
  const quote = squash(r.quote);
  if (quote.length < SHORTEST_QUOTE) return null;
  const found = locate(parts, quote);
  const home = found?.part;
  if (!home && !hasImages) return null;
  const fromImage = home === undefined;
  const text = r.value.trim();
  const fact: Fact = {
    kind,
    text,
    label: null,
    quote: r.quote.trim(),
    part: home?.name ?? '',
    fromImage,
  };

  if (MONEY.has(kind)) {
    const m = money(text);
    if (!m || m.cents === 0 || (m.cents < 0 && kind !== 'discount'))
      return null;
    const said =
      fromImage || hasAmount(r.quote, m.cents)
        ? fact.quote
        : carriedOn(found!, m.cents);
    if (said === null) return null;
    const printedIn = parts
      .filter((p) => hasAmount(p.text, m.cents))
      .map((p) => p.name);
    return {
      ...fact,
      quote: said,
      money: kind === 'discount' ? { ...m, cents: Math.abs(m.cents) } : m,
      printedIn,
    };
  }
  if (DATES.has(kind)) {
    const date = dateFrom(text, r.quote, fromImage, sentAt);
    return date === null ? null : { ...fact, text: date, date };
  }
  if (SPANS.has(kind)) {
    const s = span(text) ?? span(r.quote);
    return s === null ? null : { ...fact, span: s };
  }
  if (kind === 'stop') {
    if (!/^https?:\/\/|\S@\S|(\d[\s-]?){6,}/i.test(text)) return null;
    const value = squash(text);
    return value !== '' && (fromImage || home!.words.includes(value))
      ? fact
      : null;
  }
  if (kind === 'reference' || kind === 'payment_details')
    return numbered(fact, r, quote, found);
  if (kind === 'paid_by')
    return text === 'automatic' || text === 'by_hand' ? fact : null;
  if (kind === 'time_zone') {
    const zone = zoneOf(text) ?? zoneOf(r.quote);
    return zone === null ? null : { ...fact, text: zone };
  }
  if (kind === 'no_replies')
    return /repl(y|ies)|monitored/i.test(r.quote) ? fact : null;
  if (kind === 'company') return isName(text) ? fact : null;
  return { ...fact, text: text || r.quote.trim() };
}

function numbered(
  fact: Fact,
  r: Raw,
  quote: string,
  found: Found | null,
): Fact | null {
  const value = squash(fact.text);
  if (value === '' || (!fact.fromImage && !quote.includes(value))) return null;
  if (found && !isWhole(fact.text, found)) return null;
  if (
    CARD.test(fact.text) ||
    CARD.test(r.label ?? '') ||
    /[$€£¥%]/.test(fact.text) ||
    parseDay(fact.text) !== null
  )
    return null;
  if (MONTH.test(fact.text) && /\b\d{4}\b/.test(fact.text)) return null;
  const digits = value.replace(/\D/g, '').length;
  const label = (r.label ?? '').trim();
  if (fact.kind === 'payment_details') {
    const printed = BY_HAND.test(label)
      ? label
      : (/\b(?:BPAY |payment )?(?:biller code|reference|BSB|account number|PayID)\b/i.exec(
          r.quote,
        )?.[0] ?? label);
    const few = BY_HAND.test(r.quote) || BY_HAND.test(label);
    return digits >= (few ? 3 : 5) || fact.text.includes('@')
      ? { ...fact, label: printed || 'Reference' }
      : null;
  }
  return digits >= 2 && value.length >= 4
    ? {
        ...fact,
        label:
          REFERENCES.find((k) => label.toLowerCase().includes(k)) ?? 'other',
      }
    : null;
}

function isName(text: string): boolean {
  return (
    /\p{L}/u.test(text) &&
    !/^https?:|\/\//i.test(text) &&
    !/^\d/.test(text) &&
    money(text) === null &&
    text !== 'automatic' &&
    text !== 'by_hand'
  );
}

export function squash(s: string): string {
  return s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
}

const AMOUNT = /\d(?:[\d.,]*\d)?/g;

function hasAmount(quote: string, cents: number): boolean {
  const want = Math.abs(cents);
  const joined = quote.replace(
    /(?<=\d)['\u2019 \u00a0\u2009\u202f](?=\d{3}(?!\d))/g,
    '',
  );
  for (const q of joined === quote ? [quote] : [quote, joined]) {
    for (const m of q.matchAll(AMOUNT)) {
      const parsed = money(m[0]);
      if (parsed && parsed.cents === want) return true;
    }
  }
  return false;
}

type Readied = Part & { words: string; at: number[] };
type Found = { part: Readied; from: number; to: number };

function readied(p: Part): Readied {
  let words = '';
  const at: number[] = [];
  for (let i = 0; i < p.text.length; i++) {
    const w = squash(p.text[i]!);
    if (w === '') continue;
    words += w;
    for (let n = 0; n < w.length; n++) at.push(i);
  }
  return { ...p, words, at };
}

function locate(parts: Readied[], quote: string): Found | null {
  for (const part of parts) {
    for (
      let k = part.words.indexOf(quote);
      k >= 0;
      k = part.words.indexOf(quote, k + 1)
    ) {
      const [from, to] = [part.at[k]!, part.at[k + quote.length - 1]!];
      const cutBefore =
        /\d/.test(part.text[from]!) &&
        /\d[.,]?$/.test(part.text.slice(Math.max(0, from - 2), from));
      const cutAfter =
        /\d/.test(part.text[to]!) &&
        /^[.,]?\d/.test(part.text.slice(to + 1, to + 3));
      if (!cutBefore && !cutAfter) return { part, from, to };
    }
  }
  return null;
}

const RUN = /\d(?:[ \u00a0\u2009\u202f\-\u2013]?\d)*/g;

function isWhole(value: string, { part, from, to }: Found): boolean {
  const start = Math.max(0, from - 24);
  const runs = [...part.text.slice(start, to + 25).matchAll(RUN)]
    .filter(
      (m) => start + m.index <= to && start + m.index + m[0].length > from,
    )
    .map((m) => squash(m[0]));
  return (value.match(RUN) ?? []).every((v) => runs.includes(squash(v)));
}

function carriedOn({ part, from, to }: Found, cents: number): string | null {
  for (const m of part.text
    .slice(to + 1, to + 1 + CLOSE)
    .matchAll(
      /\d(?:(?:['\u2019 \u00a0\u2009\u202f](?=\d{3}(?!\d))|[.,])\d+|\d)*/g,
    )) {
    if (hasAmount(m[0], cents))
      return part.text.slice(from, to + 1 + m.index + m[0].length);
  }
  return null;
}

const NUMERIC_DATES =
  /\b(\d{4})\s*([/.-])\s*(\d{1,2})\s*\2\s*(\d{1,2})\b|\b(\d{1,2})\s*([/.-])\s*(\d{1,2})\s*\6\s*(\d{2}|\d{4})\b/g;

function monthsIn(quote: string): Set<number> {
  const found = new Set<number>();
  for (const m of quote.matchAll(MONTH_ALL)) {
    if (m[0] === 'may') {
      const before = quote.slice(Math.max(0, m.index - 6), m.index);
      const after = quote.slice(m.index + 3, m.index + 9);
      if (
        !/\b\d{1,2}(?:st|nd|rd|th)?\s+$/.test(before) &&
        !/^\s+\d{1,2}\b/.test(after)
      )
        continue;
    }
    found.add(MONTHS.indexOf(m[1]!.toLowerCase()));
  }
  return found;
}

function numericDates(
  quote: string,
): { preferred: string; alt: string | null }[] {
  const two = (n: string) => n.padStart(2, '0');
  const out: { preferred: string; alt: string | null }[] = [];
  for (const m of quote.matchAll(NUMERIC_DATES)) {
    if (m[1]) {
      const iso = `${m[1]}-${two(m[3]!)}-${two(m[4]!)}`;
      if (isDay(iso)) out.push({ preferred: iso, alt: null });
    } else {
      const year = m[8]!.length === 2 ? `20${m[8]}` : m[8]!;
      const dmy = `${year}-${two(m[7]!)}-${two(m[5]!)}`;
      const mdy = `${year}-${two(m[5]!)}-${two(m[7]!)}`;
      const okDmy = isDay(dmy) ? dmy : null;
      const okMdy = isDay(mdy) ? mdy : null;
      const preferred = okDmy ?? okMdy;
      if (preferred)
        out.push({
          preferred,
          alt: okDmy && okMdy && okDmy !== okMdy ? okMdy : null,
        });
    }
  }
  return out;
}

function dateFrom(
  value: string,
  quote: string,
  fromImage: boolean,
  sentAt: number,
): string | null {
  const numbers = (quote.match(/\d+/g) ?? []).map(Number);
  const months = monthsIn(quote);
  const years = numbers.filter((n) => n >= 1900 && n < 2200);
  const numerics = fromImage ? [] : numericDates(quote);
  if (
    !fromImage &&
    months.size === 0 &&
    years.length === 0 &&
    numerics.length === 0 &&
    !/\d\s*[/.-]\s*\d/.test(quote)
  ) {
    const ahead = /\bin (\d{1,3}) days?\b/i.exec(quote);
    const days = ahead
      ? Number(ahead[1])
      : /\btomorrow\b/i.test(quote)
        ? 1
        : /\btoday\b/i.test(quote)
          ? 0
          : null;
    if (days !== null) return addDays(dayOf(sentAt, ZONE), days);
  }
  const date = parseDay(value);
  if (fromImage) return date;
  if (numerics.length > 0) {
    const exact = date && numerics.find((n) => n.preferred === date);
    if (exact) return exact.preferred;
    const swapped = date && numerics.find((n) => n.alt === date);
    if (swapped) return swapped.preferred;
    if (months.size === 0)
      return numerics.length === 1 ? numerics[0]!.preferred : null;
  }
  if (date === null) return null;
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  if (!numbers.includes(d) || (months.size > 0 && !months.has(m - 1)))
    return null;
  if (years.length > 0) {
    return years.includes(y) &&
      (months.size > 0 ||
        numbers.length < 3 ||
        numbers.filter((n) => n === m).length > (m === d ? 1 : 0))
      ? date
      : null;
  }
  const sent = dayOf(sentAt, ZONE);
  const near = [-1, 0, 1]
    .map((n) => `${Number(sent.slice(0, 4)) + n}${date.slice(4)}`)
    .filter(isDay);
  return (
    near.sort(
      (a, b) => Math.abs(daysBetween(sent, a)) - Math.abs(daysBetween(sent, b)),
    )[0] ?? null
  );
}

function parseDay(value: string): string | null {
  if (isDay(value)) return value;
  const m =
    /^(?:\w+,\s*)?(?:(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]+)|([a-z]+)\s+(\d{1,2})(?:st|nd|rd|th)?),?\s+(\d{4})$/i.exec(
      value.trim(),
    );
  const month =
    MONTHS.indexOf((m?.[2] ?? m?.[3] ?? '').slice(0, 3).toLowerCase()) + 1;
  if (!m || month === 0) return null;
  const date = `${m[5]}-${String(month).padStart(2, '0')}-${(m[1] ?? m[4])!.padStart(2, '0')}`;
  return isDay(date) ? date : null;
}

function isRaw(r: unknown): r is Raw {
  if (typeof r !== 'object' || r === null) return false;
  const { kind, value, label, quote } = r as Record<string, unknown>;
  return (
    typeof kind === 'string' &&
    typeof value === 'string' &&
    typeof quote === 'string' &&
    (label === null || label === undefined || typeof label === 'string')
  );
}
