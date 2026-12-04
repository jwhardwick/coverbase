export const ZONE = 'Australia/Sydney';
const longDay = new Intl.DateTimeFormat('en-AU', {
  timeZone: ZONE,
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});
const clocks = new Map<string, Intl.DateTimeFormat>();
function clockIn(zone: string): Intl.DateTimeFormat {
  let f = clocks.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-CA', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    clocks.set(zone, f);
  }
  return f;
}

export function dayName(t: number): string {
  return longDay.format(t).replace(/^(\w+),? /, '$1, ');
}

const QUARTER = 15 * 60_000;
const MOST_OFFSETS = 50_000;
const offsets = new Map<string, number>();

function offset(t: number, zone = ZONE): number {
  const key = `${zone} ${Math.floor(t / QUARTER)}`;
  const known = offsets.get(key);
  if (known !== undefined) return known;
  const p = Object.fromEntries(
    clockIn(zone)
      .formatToParts(t)
      .map((x) => [x.type, Number(x.value)]),
  );
  const ahead =
    Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!, p.second!) -
    Math.floor(t / 1000) * 1000;
  if (offsets.size >= MOST_OFFSETS) offsets.clear();
  offsets.set(key, ahead);
  return ahead;
}

export function endOfDay(date: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) return null;
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const utc = Date.UTC(year, month - 1, day, 23, 59, 59);
  if (
    new Date(utc).getUTCDate() !== day ||
    new Date(utc).getUTCMonth() !== month - 1
  )
    return null;
  return utc - offset(utc - 10 * 3600_000);
}

export function cents(amount: string | null): number | null {
  const m =
    /^-?\s*(?:AU?D?\s*)?\$?\s*(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{2}))?$/i.exec(
      amount?.trim() ?? '',
    );
  return m ? Number(m[1]!.replaceAll(',', '')) * 100 + Number(m[2] ?? 0) : null;
}

export type Span = { n: number; unit: 'day' | 'week' | 'month' | 'year' };

const DAY_MS = 24 * 3600_000;
const WORDS = [
  'zero',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
];
const OFTEN: [RegExp, Span][] = [
  [/\bfortnight/i, { n: 2, unit: 'week' }],
  [/\bquarter/i, { n: 3, unit: 'month' }],
  [/\bdaily\b/i, { n: 1, unit: 'day' }],
  [/\bweek/i, { n: 1, unit: 'week' }],
  [/\bmonth/i, { n: 1, unit: 'month' }],
  [/\b(year|annual)/i, { n: 1, unit: 'year' }],
];

export function span(text: string): Span | null {
  const m = new RegExp(
    `(?<![.$€£¥,\\d])\\b(\\d{1,3}|${WORDS.join('|')})[\\s-]*(hour|day|business day|week|fortnight|month|quarter|year)s?\\b`,
    'i',
  ).exec(text);
  if (!m) return OFTEN.find(([re]) => re.test(text))?.[1] ?? null;
  const n = /^\d/.test(m[1]!)
    ? Number(m[1])
    : WORDS.indexOf(m[1]!.toLowerCase());
  if (n === 0) return null;
  switch (m[2]!.toLowerCase()) {
    case 'hour':
      return { n: Math.ceil(n / 24), unit: 'day' };
    case 'week':
      return { n, unit: 'week' };
    case 'fortnight':
      return { n: n * 2, unit: 'week' };
    case 'month':
      return { n, unit: 'month' };
    case 'quarter':
      return { n: n * 3, unit: 'month' };
    case 'year':
      return { n, unit: 'year' };
    default:
      return { n, unit: 'day' };
  }
}

export function zoneOf(text: string): string | null {
  if (/\b(UTC|GMT)\b|Coordinated Universal/i.test(text)) return 'UTC';
  if (/\b(AE[SD]T|Sydney|Melbourne|Canberra|Hobart)\b/i.test(text)) return ZONE;
  const named = /\b[A-Z]\w+\/[A-Z]\w+\b/.exec(text)?.[0];
  if (!named) return null;
  try {
    return clockIn(named).resolvedOptions().timeZone;
  } catch {
    return null;
  }
}

export const isDay = (date: string): boolean => endOfDay(date) !== null;

export function startOfDay(date: string, zone: string): number {
  const utc = utcOf(date);
  return utc - offset(utc - offset(utc, zone), zone);
}

export function dayOf(t: number, zone: string): string {
  return dateOf(t + offset(t, zone));
}

export function addDays(date: string, n: number): string {
  return dateOf(utcOf(date) + n * DAY_MS);
}

export function daysBetween(a: string, b: string): number {
  return Math.round((utcOf(b) - utcOf(a)) / DAY_MS);
}

export function addSpan(date: string, s: Span, times = 1): string {
  const n = s.n * times;
  if (s.unit === 'day' || s.unit === 'week')
    return addDays(date, s.unit === 'day' ? n : n * 7);
  const [year, month, day] = date.split('-').map(Number) as [
    number,
    number,
    number,
  ];
  const first = month - 1 + (s.unit === 'year' ? n * 12 : n);
  const last = new Date(Date.UTC(year, first + 1, 0)).getUTCDate();
  return dateOf(Date.UTC(year, first, Math.min(day, last)));
}

const utcOf = (date: string) => Date.parse(`${date}T00:00:00Z`);
const dateOf = (t: number) => new Date(t).toISOString().slice(0, 10);
