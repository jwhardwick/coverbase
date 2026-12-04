export type Money = { cents: number; currency: string };

const MARKS: [RegExp, string][] = [
  [/AU\$|A\$/i, 'AUD'],
  [/US\$/i, 'USD'],
  [/NZ\$/i, 'NZD'],
  [/CA\$|C\$/i, 'CAD'],
  [/S\$/i, 'SGD'],
  [/HK\$/i, 'HKD'],
  [/R\$/i, 'BRL'],
  [/CN¥/i, 'CNY'],
  [/€|\beuros?\b/i, 'EUR'],
  [/£|\bpounds?\b/i, 'GBP'],
  [/¥|円/, 'JPY'],
  [/₩/, 'KRW'],
  [/₹/, 'INR'],
  [/\bRp\b/i, 'IDR'],
  [/\bkr\b/i, 'SEK'],
];
const CODES = new Set([
  'AUD',
  'USD',
  'EUR',
  'GBP',
  'JPY',
  'CNY',
  'KRW',
  'INR',
  'CHF',
  'SEK',
  'NOK',
  'DKK',
  'NZD',
  'SGD',
  'HKD',
  'CAD',
  'BHD',
  'KWD',
  'OMR',
  'IDR',
  'BRL',
  'ZAR',
]);
const THREE_DECIMALS = new Set(['BHD', 'KWD', 'OMR']);
const AFTER =
  /\s*(\/|\bper\b|\ban?\s+(year|quarter|month|fortnight|week)|\b(paid|each|every|monthly|annually|yearly|incl\w*|ex)\b).*$/i;

export function money(printed: string): Money | null {
  let s = printed
    .replace(/[\u00a0\u2009\u202f]/g, ' ')
    .replace(AFTER, '')
    .trim();
  const paren = /^\((.*)\)$/.exec(s);
  if (paren) s = paren[1]!.trim();
  if (/[()]/.test(s)) return null;
  const leadingMinus = /^[^\d]*[-−]/.test(s);
  if (paren && leadingMinus) return null;
  const negative = paren !== null || leadingMinus;
  if (leadingMinus) s = s.replace(/[-−]/, ' ');
  if (/[-−]/.test(s)) return null;

  let currency: string | null = null;
  s = s.replace(/\b[A-Z]{3}\b/, (code) => {
    if (!CODES.has(code)) return code;
    currency = code;
    return ' ';
  });
  for (const [mark, means] of MARKS) {
    if (!mark.test(s)) continue;
    currency ??= means;
    s = s.replace(mark, ' ');
  }
  s = s.replace('$', ' ');
  if (currency === 'ZAR') s = s.replace(/^\s*R(?=\s*\d)/, ' ');
  const n = s.trim().replace(/(?<=\d)[ '’](?=\d{3}(\D|$))/g, '');
  if (!/^\d[\d.,]*$/.test(n)) return null;
  currency ??= 'AUD';
  const parts = split(n, THREE_DECIMALS.has(currency));
  if (!parts) return null;
  const cents =
    Number(parts.whole) * 100 + Number(parts.fraction.padEnd(2, '0'));
  return Number.isSafeInteger(cents)
    ? { cents: cents === 0 ? 0 : negative ? -cents : cents, currency }
    : null;
}

function split(
  n: string,
  threeDecimals: boolean,
): { whole: string; fraction: string } | null {
  const last = Math.max(n.lastIndexOf('.'), n.lastIndexOf(','));
  if (last < 0) return { whole: n, fraction: '' };
  const mark = n[last] as '.' | ',';
  const after = n.slice(last + 1);
  const both = n.includes('.') && n.includes(',');
  const once = n.indexOf(mark) === last;
  if (both && !once) return null;
  const grouping =
    !both &&
    (!once || (after.length === 3 && !threeDecimals && !n.startsWith('0')));
  if (grouping)
    return isGrouped(n, mark)
      ? { whole: n.replaceAll(mark, ''), fraction: '' }
      : null;
  if (after.length === 0 || after.length > 2) return null;
  const before = n.slice(0, last);
  if (both) {
    const sep = mark === '.' ? ',' : '.';
    return isGrouped(before, sep)
      ? { whole: before.replaceAll(sep, ''), fraction: after }
      : null;
  }
  return { whole: before, fraction: after };
}

function isGrouped(s: string, sep: '.' | ','): boolean {
  const parts = s.split(sep);
  if (parts.length < 2 || parts[parts.length - 1]!.length !== 3) return false;
  const middle = parts.slice(1, -1);
  if (
    parts[0]!.length >= 1 &&
    parts[0]!.length <= 3 &&
    middle.every((p) => p.length === 3)
  )
    return true;
  return (
    sep === ',' &&
    parts[0]!.length >= 1 &&
    parts[0]!.length <= 2 &&
    middle.every((p) => p.length === 2)
  );
}
