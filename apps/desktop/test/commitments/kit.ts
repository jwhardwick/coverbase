import { sydney } from '../../../simulator/src/time.ts';
import type {
  Evidence,
  Fact,
  FactKind,
} from '../../src/core/commitments/types.ts';
import { span } from '../../src/core/dates.ts';
import { money } from '../../src/core/money.ts';
import type { Payment } from '../../src/core/store.ts';

export const at = (when: string) =>
  sydney(when.slice(0, 10), when.slice(11) || '09:00');

export function pay(
  merchant: string,
  when: string,
  aud: string,
  over: Partial<Payment> = {},
): Payment {
  const createdAt = at(when);
  return {
    id: `pay:${merchant}:${when}`,
    status: 'settled',
    cents: -Math.round(Number(aud) * 100),
    heldCents: null,
    description: merchant,
    createdAt,
    settledAt: createdAt,
    replacedBy: null,
    cardSuffix: '8820',
    foreign: null,
    ...over,
  };
}
export const monthly = (
  merchant: string,
  months: string[],
  day: string,
  aud: string,
  over: Partial<Payment> = {},
): Payment[] => months.map((m) => pay(merchant, `${m}-${day}`, aud, over));
export const usd = (amount: string) => ({
  foreign: { cents: -Math.round(Number(amount) * 100), currency: 'USD' },
});

const MONEY = new Set(['amount_due', 'price', 'full_price', 'discount']);
const DATES = new Set([
  'due_date',
  'price_from',
  'trial_end',
  'fix_by',
  'period_end',
  'ends_on',
]);
const SPANS = new Set(['every', 'joining_offer', 'later_offer', 'notice']);

export function fact(
  kind: FactKind,
  text = 'yes',
  over: Partial<Fact> = {},
): Fact {
  const f: Fact = {
    kind,
    text,
    label: kind === 'reference' ? 'other' : null,
    quote: `${kind} ${text}`,
    part: '',
    fromImage: false,
  };
  if (MONEY.has(kind)) f.money = money(text)!;
  if (DATES.has(kind)) f.date = text;
  if (SPANS.has(kind)) f.span = span(text)!;
  return { ...f, ...over };
}

export function item(
  id: string,
  when: string,
  from: string | null,
  kind: string,
  facts: Fact[],
  over: Partial<Evidence> = {},
): Evidence {
  return {
    itemId: id,
    at: at(when),
    from,
    title: id,
    kind,
    facts,
    doubtful: false,
    ...over,
  };
}

export function shuffled<T>(list: T[], seed: number): T[] {
  const out = [...list];
  let a = seed + 1;
  for (let i = out.length - 1; i > 0; i--) {
    a = (a * 1103515245 + 12345) & 0x7fffffff;
    const j = a % (i + 1);
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}
