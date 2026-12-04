import { dayOf, ZONE } from '../dates.ts';
import type { Payment } from '../types.ts';
import { type About, aboutOf } from './about.ts';
import {
  type Action,
  actionsOf,
  type Choice,
  choicesFor,
  type Deal,
} from './actions.ts';
import {
  type Asked,
  askedOf,
  type Letter,
  lettersOf,
  type Post,
} from './asked.ts';
import { type Finding, findingsOf } from './findings.ts';
import type { Grouped } from './group.ts';
import { type Happened, happenedOf } from './happened.ts';
import type { Kind } from './kinds.ts';
import type { Subject } from './logos.ts';
import { type CommitmentRecord, recordOf, type Sourced } from './record.ts';
import { asleep } from './snooze.ts';
import type { Evidence } from './types.ts';

export type Commitment = {
  id: string;
  company: string;
  reference: Sourced<string> | null;
  record: CommitmentRecord;
  findings: Finding[];
  happened: Happened[];
  about: About;
  kind: Kind | null;
  actions: Action[];
  snoozed: { until: string | null; deal: Deal | null } | null;
  asked: Asked | null;
  waiting: boolean;
  letters: Letter[];
  review: boolean;
  items: string[];
  payments: string[];
};
export type NeedsLook = {
  itemId: string;
  why: 'unreadable' | 'doubtful' | 'no_date' | 'other_sender' | 'which_account';
};
export type Archived = {
  id: string;
  company: string;
  items: string[];
  payments: string[];
};
export type Built = {
  commitments: Commitment[];
  archived: Archived[];
  needsLook: NeedsLook[];
};

type Rest = {
  payments: Payment[];
  choices: Choice[];
  kind?: (s: Subject) => Kind | null;
  conversation?: (id: string) => Post[];
  nowIs?: (id: string) => string;
  now: number;
  bankSeenTo: number;
};

export function assemble(
  { groups, outsiders }: Grouped,
  evidence: Evidence[],
  {
    payments,
    choices,
    kind: kindOf = () => null,
    conversation = () => [],
    nowIs,
    now,
    bankSeenTo,
  }: Rest,
): Built {
  const since = payments.reduce(
    (least, p) => Math.min(least, p.createdAt),
    Infinity,
  );
  const begins = since === Infinity ? 0 : since;
  const needsLook: NeedsLook[] = [
    ...outsiders,
    ...evidence
      .filter((e) => e.doubtful)
      .map((e) => ({ itemId: e.itemId, why: 'doubtful' as const })),
  ];
  const archived: Archived[] = [];
  const commitments = groups.flatMap((g): Commitment[] => {
    const chosen = choicesFor(g, choices, nowIs);
    if (chosen.archived) {
      archived.push({
        id: g.id,
        company: g.company,
        items: g.items.map((i) => i.itemId),
        payments: g.payments.map((p) => p.id),
      });
      return [];
    }
    const record = recordOf(
      g,
      chosen.stopped === null
        ? g.ended
          ? { at: g.ended, after: null }
          : null
        : { at: chosen.stopped, after: chosen.stoppedAfter },
      now,
      bankSeenTo,
      begins,
      chosen.paid,
    );
    const findings = findingsOf(g, record, now, bankSeenTo);
    needsLook.push(
      ...record.unproven.map((itemId) => ({
        itemId,
        why: 'other_sender' as const,
      })),
    );
    if (
      record.paidBy?.value !== 'automatic' &&
      !record.rhythm &&
      !record.stopped
    ) {
      for (const c of record.charges)
        if (c.date === null && c.paidBy === null)
          needsLook.push({ itemId: c.items[0]!, why: 'no_date' });
    }
    const subject = {
      items: g.items.map((i) => i.itemId),
      payments: g.payments.map((p) => p.id),
    };
    const kind = kindOf(subject);
    const letters = lettersOf(chosen.asked, conversation);
    const asked = askedOf(g, record, chosen, letters, now);
    const happened = happenedOf(g, record, findings, now, asked);
    const waiting =
      asked?.outcome === 'waiting' &&
      asleep(
        { until: null, at: asked.at, seen: asked.seen, deal: null },
        record,
        happened,
        now,
      );
    const snoozed =
      chosen.snooze && asleep(chosen.snooze, record, happened, now)
        ? { until: chosen.snooze.until, deal: chosen.snooze.deal }
        : null;
    const answered =
      waiting ||
      snoozed ||
      record.stopped ||
      (record.marked && !record.marked.disputed);
    const from =
      g.reference && g.items.find((i) => i.facts.includes(g.reference!));
    return [
      {
        id: g.id,
        company: g.company,
        record,
        findings,
        happened,
        kind,
        about: aboutOf(g, record, begins, now),
        actions: actionsOf(g, record, kind, happened, now, asked),
        reference: from
          ? {
              value: g.reference!.text,
              from: [{ itemId: from.itemId, quote: g.reference!.quote }],
            }
          : null,
        snoozed,
        asked,
        waiting,
        letters,
        review: record.onTimeline && happened.length === 0 && !answered,
        ...subject,
      },
    ];
  });
  commitments.sort(
    (a, b) => order(soonest(a), soonest(b)) || order(a.id, b.id),
  );
  needsLook.sort((a, b) => order(a.itemId, b.itemId) || order(a.why, b.why));
  return { commitments, archived, needsLook };
}

function soonest(c: Commitment): string {
  const { next, lastDay } = c.record;
  if (!next) return '9';
  const act = lastDay ? dayOf(lastDay.safeUntil - 1, ZONE) : next.date;
  return act < next.date ? act : next.date;
}

const order = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
