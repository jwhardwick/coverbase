import type { PdfSpec } from './files.ts';

export const KINDS = [
  'bill',
  'renewal',
  'trial',
  'subscription',
  'price_change',
  'receipt',
  'refund',
  'payment_problem',
  'cancellation',
  'statement',
  'other',
] as const;
export type Kind = (typeof KINDS)[number];

export const FINDINGS = [
  'price_rise',
  'discount_ending',
  'trial_ending',
  'unpaid_bill',
  'overdue_bill',
  'charge_after_cancel',
  'conflict',
] as const;
export type Finding = (typeof FINDINGS)[number];

export type Money = { amount: string; currency: string; as: string };
export type Day = { date: string; as: string };

export type FileIn = { name: string; mimeType?: string } & (
  | { pdf: PdfSpec }
  | { png: PdfSpec }
  | { raw: string }
);
export type MailIn = {
  ref: string;
  at?: string;
  from: string;
  subject: string;
  text?: string | null;
  html?: string | null;
  headers?: Record<string, string>;
  files?: FileIn[];
  sent?: boolean;
  thread?: string;
};
export type PaymentIn = {
  ref: string;
  on: string;
  merchant: string;
  aud: string;
  held?: boolean;
  foreign?: { amount: string; currency: string };
  card?: string | null;
  heldAud?: string;
};

export type ItemExpect = {
  kind?: Kind[];
  money?: Money | null;
  due?: Day | Day[] | null;
  company?: string;
  reference?: string;
  needsLook?: boolean;
  needsUser?: boolean;
  late?: boolean;
  duplicateOf?: string;
  reach?: string[];
};
export type FindingExpect = {
  type: Finding;
  about: string;
  values?: Record<string, number | string>;
};
export type WatchExpect = {
  about: string;
  expect: 'charge' | 'no_charge';
  merchant: string;
  from: string;
  until: string;
  cents?: number;
};
export type DraftExpect = {
  about: string;
  to: string;
  include: (string | string[])[];
  exclude?: string[];
  amounts?: string[];
};
export type MatchExpect = { bill: string; payment: string | null };

export type Expect = {
  items?: Record<string, ItemExpect>;
  matches?: MatchExpect[];
  findings?: FindingExpect[];
  noFindings?: Finding[] | 'any';
  owed?: { about: string; amount: string }[];
  watches?: WatchExpect[];
  noWatches?: boolean;
  drafts?: DraftExpect[];
  noDrafts?: boolean;
  questions?: { about: string; include: string[] }[];
  notifications?: number;
  nowhere?: string[];
};

export type EvalCase = {
  id: string;
  group: string;
  title: string;
  why: string;
  tags: string[];
  critical?: boolean;
  now: string;
  mails: MailIn[];
  documents?: (FileIn & { ref: string })[];
  payments: PaymentIn[];
  ask?: { about: string; want: string };
  expect: Expect;
  known?: string;
};

export type ItemOut = {
  kept: boolean;
  kind?: Kind | null;
  amount?: string | null;
  currency?: string | null;
  due?: string | null;
  company?: string | null;
  reference?: string | null;
  needsLook?: boolean;
  needsUser?: boolean;
  late?: boolean;
  duplicateOf?: string | null;
};
export type Outcome = {
  items: Record<string, ItemOut>;
  matches: { bill: string; payment: string | null }[];
  findings: {
    type: Finding;
    about: string;
    values?: Record<string, number | string>;
  }[];
  owed: { about: string; amount: string }[];
  watches: WatchExpect[];
  drafts: { about: string; to: string; subject: string; text: string }[];
  questions: { about: string; text: string }[];
  notifications: string[];
};

export const CAPABILITIES = [
  'triage',
  'kind',
  'amount',
  'currency',
  'due',
  'company',
  'reference',
  'needsLook',
  'needsUser',
  'late',
  'duplicates',
  'match',
  'find',
  'owed',
  'watch',
  'draft',
  'ask',
  'notify',
] as const;
export type Capability = (typeof CAPABILITIES)[number];

export type CheckResult = {
  name: string;
  status: 'pass' | 'fail' | 'not run';
  detail?: string;
  critical?: boolean;
  always?: boolean;
};
