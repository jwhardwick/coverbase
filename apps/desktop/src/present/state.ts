import type { Action, ChoiceInput } from '../core/commitments/actions.ts';
import type { Commitment } from '../core/commitments/build.ts';
import type { HappenedType } from '../core/commitments/happened.ts';
import { dayOf, ZONE } from '../core/dates.ts';
import type { Board } from '../core/view.ts';

export type Look = 'late' | 'needs' | 'review' | 'fine' | 'quiet';
export type Aside = 'snooze' | 'paid' | 'stopped';

export const watchedOf = (b: Board): number =>
  b.commitments.filter((c) => c.record.state !== 'closed').length;
export const settled = ({ record: r }: Commitment): boolean =>
  r.paid !== null && !r.onTimeline;

const LATE: HappenedType[] = ['charged_anyway', 'failed', 'late', 'overdue'];
export const isLate = ({ happened }: Commitment): boolean =>
  happened.some((h) => LATE.includes(h.type));
export const markedPaid = ({ record: { marked } }: Commitment): boolean =>
  marked !== null && !marked.disputed;

export function look(c: Commitment): Look {
  if (c.happened.length > 0 && !c.snoozed && !c.waiting)
    return isLate(c) ? 'late' : 'needs';
  if (c.waiting || c.record.stopped || markedPaid(c)) return 'quiet';
  return c.review ? 'review' : 'fine';
}

export const needsYou = (c: Commitment): boolean =>
  ['late', 'needs'].includes(look(c));
export const isNew = (c: Commitment): boolean => look(c) === 'review';

export const firstToOpen = (
  rows: { key: string; c: Commitment }[],
): string | null => rows.find((r) => needsYou(r.c))?.key ?? null;

export function looksRight(c: Commitment): ChoiceInput | null {
  const snooze = isNew(c)
    ? c.actions.find(
        (a): a is Extract<Action, { kind: 'snooze' }> => a.kind === 'snooze',
      )
    : undefined;
  return snooze
    ? { kind: 'snooze', until: null, seen: snooze.seen, deal: snooze.deal }
    : null;
}

export function asideOf(c: Commitment): Aside | null {
  if (c.record.stopped) return c.record.stopped.confirmed ? null : 'stopped';
  if (markedPaid(c)) return 'paid';
  return c.snoozed ? 'snooze' : null;
}

export const dayFor = (c: Commitment, now: number): string =>
  c.findings.find((f) => f.type === 'charge_after_cancel')?.values.date ??
  c.record.next?.date ??
  dayOf(now, ZONE);
