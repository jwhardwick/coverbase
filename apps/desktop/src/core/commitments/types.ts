import type { Span } from '../dates.ts';
import type { Money } from '../money.ts';

export const FACT_KINDS = [
  'company',
  'reference',
  'payment_details',
  'amount_due',
  'due_date',
  'price',
  'every',
  'price_from',
  'full_price',
  'discount',
  'joining_offer',
  'later_offer',
  'trial_end',
  'notice',
  'time_zone',
  'paid_by',
  'payment_failed',
  'fix_by',
  'stop',
  'warning',
  'no_replies',
  'period_end',
  'cancelled',
  'ends_on',
  'paused',
  'resumed',
  'refund',
] as const;
export type FactKind = (typeof FACT_KINDS)[number];

export type Fact = {
  kind: FactKind;
  text: string;
  label: string | null;
  quote: string;
  part: string;
  fromImage: boolean;
  money?: Money;
  printedIn?: string[];
  date?: string;
  span?: Span;
};

export type Evidence = {
  itemId: string;
  at: number;
  from: string | null;
  title: string;
  kind: string;
  facts: Fact[];
  doubtful: boolean;
};
