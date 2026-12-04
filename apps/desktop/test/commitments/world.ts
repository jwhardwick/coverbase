import { readFileSync } from 'node:fs';
import type { Choice } from '../../src/core/commitments/actions.ts';
import type { Post } from '../../src/core/commitments/asked.ts';
import type { Commitment } from '../../src/core/commitments/build.ts';
import type { Kind } from '../../src/core/commitments/kinds.ts';
import type { Subject } from '../../src/core/commitments/logos.ts';
import type { Evidence } from '../../src/core/commitments/types.ts';
import type { Payment } from '../../src/core/store.ts';
import { type Board, boardOf } from '../../src/core/view.ts';
import { build } from './grouping.ts';
import { at } from './kit.ts';
import { KIND } from './seedKinds.ts';

type World = {
  evidence: Evidence[];
  payments: Payment[];
  pairs: { company: string; merchant: string; same: number }[];
};
export const world = JSON.parse(
  readFileSync(new URL('../../playground/world.json', import.meta.url), 'utf8'),
) as World;

const namesOf = (s: Subject): string[] => [
  ...world.payments
    .filter((p) => s.payments.includes(p.id))
    .map((p) => p.description),
  ...world.evidence
    .filter((e) => s.items.includes(e.itemId))
    .flatMap((e) =>
      e.facts.flatMap((f) => (f.kind === 'company' ? [f.text] : [])),
    ),
];
export const kindOf = (s: Subject): Kind | null =>
  namesOf(s)
    .map((n) => KIND[n])
    .find((k) => k !== undefined) ?? null;

export function boardOn(
  when: string,
  choices: Choice[] = [],
  posts: Post[] = [],
): Board {
  const now = at(when);
  const payments = world.payments.filter((p) => p.createdAt <= now);
  const built = build({
    evidence: world.evidence.filter((e) => e.at <= now),
    payments,
    choices: choices.filter((c) => c.at <= now),
    kind: kindOf,
    conversation: () => posts,
    now,
    bankSeenTo: now,
    same: (company, merchant) => {
      const pair = world.pairs.find(
        (p) => p.company === company && p.merchant === merchant,
      );
      return pair ? pair.same === 1 : null;
    },
  });
  const items = new Map(
    world.evidence.map((e) => [
      e.itemId,
      { title: e.title, from: e.from, at: e.at },
    ]),
  );
  return boardOf(built, now, (id) => items.get(id) ?? null, payments, {});
}

export const find = (b: Board, company: string): Commitment =>
  b.commitments.find((c) => c.company === company)!;
