const NAMED: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};
const LIMIT = 300_000;
const BLOCK = new Set([
  'br',
  '/p',
  '/div',
  '/tr',
  '/li',
  '/table',
  '/h1',
  '/h2',
  '/h3',
  '/h4',
  '/h5',
  '/h6',
]);
const HIDDEN = new Set(['style', 'script', 'head', 'title']);

export function htmlToText(page: string): string {
  const html = page.slice(0, LIMIT);
  const low = html.toLowerCase();
  const missing = new Set<string>();
  const out: string[] = [];
  const text = (from: number, to: number) => {
    if (to > from) out.push(html.slice(from, to).replace(/\s+/g, ' '));
  };
  let quotes = true;
  let i = 0;
  while (i < html.length) {
    const open = html.indexOf('<', i);
    if (open < 0) {
      text(i, html.length);
      break;
    }
    text(i, open);
    if (low.startsWith('<!--', open)) {
      const end = html.indexOf('-->', open);
      if (end < 0) break;
      i = end + 3;
      continue;
    }
    if (!/[a-z/!?]/.test(low[open + 1] ?? '')) {
      out.push('<');
      i = open + 1;
      continue;
    }
    let close = quotes ? endOfTag(html, open) : html.indexOf('>', open);
    if (close < 0 && quotes) {
      quotes = false;
      close = html.indexOf('>', open);
    }
    if (close < 0) {
      text(open, html.length);
      break;
    }
    const name = /^\/?[a-z0-9]*/.exec(low.slice(open + 1, open + 20))![0];
    i = close + 1;
    if (BLOCK.has(name)) out.push('\n');
    if (HIDDEN.has(name) && !missing.has(name)) {
      const end = low.indexOf(`</${name}`, i);
      if (end >= 0) i = end;
      else if (name === 'style' || name === 'script') break;
      else missing.add(name);
    }
  }
  return decode(out.join(''))
    .split('\n')
    .map((l) => l.replace(/ +/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function endOfTag(html: string, open: number): number {
  let quote = '';
  for (let i = open + 1; i < html.length; i++) {
    const c = html[i]!;
    if (quote) {
      if (c === quote) quote = '';
    } else if (c === '>') return i;
    else if ((c === '"' || c === "'") && html[i - 1] === '=') quote = c;
  }
  return -1;
}

function decode(s: string): string {
  const point = (m: string, n: number) =>
    n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m;
  return s
    .replace(/&#(\d{1,7});/g, (m, n: string) => point(m, Number(n)))
    .replace(/&#x([0-9a-f]{1,6});/gi, (m, n: string) =>
      point(m, parseInt(n, 16)),
    )
    .replace(
      /&(\w{2,6});/g,
      (m, name: string) => NAMED[name.toLowerCase()] ?? m,
    );
}

const words = (s: string) => new Set(s.toLowerCase().match(/[a-z]{4,}/g) ?? []);

export function differs(a: string, b: string): boolean {
  const wa = words(a);
  if (wa.size === 0) return false;
  return wa.intersection(words(b)).size / wa.size < 0.3;
}
