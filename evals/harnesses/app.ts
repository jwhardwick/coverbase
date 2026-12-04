import { createApp } from '../../apps/desktop/src/core/app.ts';
import { written } from '../../apps/desktop/src/core/commitments/findings.ts';
import type { Source } from '../../apps/desktop/src/core/commitments/record.ts';
import type { Evidence } from '../../apps/desktop/src/core/commitments/types.ts';
import { dayOf, ZONE } from '../../apps/desktop/src/core/dates.ts';
import type { Item } from '../../apps/desktop/src/core/store.ts';
import type { Harness, Stage } from '../run.ts';
import type { ItemOut, Outcome } from '../types.ts';

export const app: Harness = {
  name: 'app',
  usesModel: true,
  can: new Set([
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
    'find',
    'owed',
  ]),

  async handle(stage: Stage): Promise<Outcome> {
    const notifications: string[] = [];
    const running = createApp(stage.config, {
      clock: stage.clock,
      notify: (n) => notifications.push(n.body),
    });
    try {
      await running.start();
      await stage.caughtUp();
      const built = running.commitments();
      const evidence = new Map(
        running.store.evidence().map((e) => [e.itemId, e]),
      );
      const items: Outcome['items'] = {};
      const refs = new Map<string, string>();
      for (const i of running.store.recent(1_000)) {
        const ref =
          i.source === 'document'
            ? stage.refOfDocument(i.title)
            : stage.refOfMail(i.externalId);
        if (ref) refs.set(i.id, ref);
      }
      for (const i of running.store.recent(1_000)) {
        const ref = refs.get(i.id);
        if (ref)
          items[ref] = about(
            i,
            running.store.reading(i.id)?.kind ?? null,
            running.store.reading(i.id)?.fields ?? {},
            evidence.get(i.id),
            refs,
            built.needsLook.some((n) => n.itemId === i.id),
          );
      }
      const refOf = (s: Source): string | null =>
        'itemId' in s
          ? (refs.get(s.itemId) ?? null)
          : stage.refOfPayment(s.paymentId);
      return {
        items,
        notifications,
        matches: [],
        watches: [],
        drafts: [],
        questions: [],
        findings: built.commitments.flatMap((c) =>
          c.findings.map((f) => ({
            type: f.type,
            about: f.sources.map(refOf).find((r) => r !== null) ?? '',
            values: f.values,
          })),
        ),
        owed: built.commitments.flatMap((c) =>
          c.record.owed.flatMap((o) => {
            const last = o.stated.at(-1);
            return last
              ? [
                  {
                    about: refs.get(last.itemId) ?? '',
                    amount: written(last.money),
                  },
                ]
              : [];
          }),
        ),
      };
    } finally {
      await running.stop();
    }
  },
};

function about(
  i: Item,
  kind: string | null,
  fields: Record<string, string | number | null>,
  e: Evidence | undefined,
  refs: Map<string, string>,
  listed: boolean,
): ItemOut {
  const fact = (...kinds: string[]) =>
    kinds
      .map((k) => e?.facts.find((f) => f.kind === k))
      .find((f) => f !== undefined);
  const amount = fact('amount_due', 'price');
  const cents =
    typeof fields.cents === 'number' ? (fields.cents / 100).toFixed(2) : null;
  const reference =
    e?.facts.find(
      (f) => f.kind === 'payment_details' && /reference/i.test(f.label ?? ''),
    ) ?? fact('reference');
  return {
    kept:
      i.state !== 'skipped' &&
      kind !== 'other' &&
      (kind !== null || i.state === 'needs_look'),
    kind: kind as ItemOut['kind'],
    amount: amount?.money ? written(amount.money) : cents,
    currency: amount?.money?.currency ?? (cents ? 'AUD' : null),
    due:
      fact('due_date', 'trial_end', 'price_from')?.date ??
      (i.deadline === null ? null : dayOf(i.deadline, ZONE)),
    company:
      fact('company')?.text ??
      (typeof fields.company === 'string' ? fields.company : null),
    reference: reference?.text ?? null,
    needsLook: i.state === 'needs_look' || listed,
    needsUser: i.state === 'waiting_user',
    late: i.late,
    duplicateOf: i.duplicateOf ? (refs.get(i.duplicateOf) ?? null) : null,
  };
}
