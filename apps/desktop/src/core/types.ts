import type { Fact } from './commitments/types.ts';
import type { Money } from './money.ts';

export type ItemState =
  | 'headers'
  | 'unskimmed'
  | 'skimming'
  | 'queued'
  | 'reading'
  | 'read'
  | 'skipped'
  | 'waiting_user'
  | 'needs_look';

export const OUTSTANDING: ItemState[] = [
  'headers',
  'unskimmed',
  'skimming',
  'queued',
  'reading',
];

export type Item = {
  id: string;
  source: 'mail' | 'bank' | 'document';
  externalId: string;
  contentHash: string;
  occurredAt: number;
  receivedAt: number;
  title: string;
  from: string | null;
  state: ItemState;
  priority: number;
  attempts: number;
  processedAt: number | null;
  deadline: number | null;
  late: boolean;
  duplicateOf: string | null;
  meta: {
    headers: Record<string, string>;
    hasAttachment: boolean;
    threadId: string;
    snippet?: string;
  };
};

export type Reading = {
  kind: string;
  deadline: number | null;
  needsUser: boolean;
  fields: Record<string, string | number | null>;
  facts?: Fact[];
  doubtful?: boolean;
};

export type Body = { text: string; files: { id: string; filename: string }[] };

export type Payment = {
  id: string;
  status: 'held' | 'settled' | 'withdrawn';
  cents: number;
  heldCents: number | null;
  description: string;
  createdAt: number;
  settledAt: number | null;
  replacedBy: string | null;
  cardSuffix: string | null;
  foreign: Money | null;
};

export type Missing = 'unreachable' | 'gone';
export type Letter = Body & { missing: Missing | null };
export type NotOpened = Missing | 'not_pdf' | 'no_viewer';
export type Opened = { path: string } | { failed: Missing | 'not_pdf' };
