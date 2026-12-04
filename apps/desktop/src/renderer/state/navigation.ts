import type { Commitment } from '../../core/commitments/build.ts';
import type { Board } from '../../core/view.ts';
import { dueRows, newlyPaid, type Row } from '../../present/rows.ts';
import { needsYou } from '../../present/state.ts';

export type Page = 'timeline' | 'commitment' | 'connections';
export type Shows = 'needs' | 'upcoming' | 'everything';
export type Place = {
  open: string | null;
  shows: Shows;
  held: string | null;
};

export type TimelineSnapshot = {
  asking: string[];
  shown: string[];
  shows: Shows;
  paid: Map<string, string | null>;
};

export const SHOWN_BY: Partial<Record<string, Shows>> = {
  n: 'needs',
  u: 'upcoming',
  e: 'everything',
};

export const isComing = (c: Commitment): boolean =>
  c.record.next !== null &&
  c.record.state !== 'closed' &&
  c.record.stopped === null;

export const stillShown = (was: Shows, c: Commitment): Shows =>
  (was === 'needs' ? needsYou(c) : was !== 'upcoming' || isComing(c))
    ? was
    : 'everything';

export const nearest = (
  order: string[],
  gone: string,
  left: string[],
): string | null => {
  const at = order.indexOf(gone);
  return (
    order.slice(at + 1).find((id) => left.includes(id)) ??
    order.slice(0, Math.max(at, 0)).findLast((id) => left.includes(id)) ??
    null
  );
};

export const paidKeys = (all: Commitment[]): Map<string, string | null> =>
  new Map(all.map((c) => [c.id, newlyPaid(c)]));

export const staysHeld = (
  row: Row,
  open: string | null,
  held: string | null,
  previousAsking: string[],
): boolean =>
  row.key === open &&
  row.c.waiting &&
  (held === row.key || previousAsking.includes(row.key));

export function reconcilePlace(
  place: Place,
  current: TimelineSnapshot,
  previous: TimelineSnapshot,
  rowPresent: boolean,
  heldKey: string | null,
): Place {
  let next = place.held === heldKey ? place : { ...place, held: heldKey };
  const { open, shows } = next;
  const { asking: ids, shown, paid } = current;
  if (open === null) {
    if (ids.length > 0) next = { ...next, open: ids[0]! };
    return next;
  }
  const justPaid = paid.get(open);
  if (justPaid && justPaid !== previous.paid.get(open))
    return { open: justPaid, shows: 'everything', held: null };
  if (ids.includes(open)) return next;
  if (previous.asking.includes(open))
    return {
      ...next,
      open: nearest(previous.asking, open, ids) ?? ids[0] ?? null,
    };
  if (!rowPresent)
    return {
      ...next,
      open:
        (previous.shows === shows
          ? nearest(previous.shown, open, shown)
          : null) ??
        ids[0] ??
        null,
    };
  return next;
}

export function openFromMenu(
  board: Board,
  id: string,
  currentPlace: Place | null,
): {
  page: Page;
  commitment?: string;
  showing?: string | null;
  place?: Place;
} | null {
  const asked = board.commitments.find((c) => c.id === id);
  if (!asked) return null;
  if (dueRows(board).some((r) => r.key === asked.id)) {
    return {
      page: 'timeline',
      place: {
        open: asked.id,
        shows: stillShown(currentPlace?.shows ?? 'needs', asked),
        held: null,
      },
    };
  }
  return {
    page: 'commitment',
    commitment: asked.id,
    showing: null,
  };
}
