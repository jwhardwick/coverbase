import type { Built, Commitment, NeedsLook } from './commitments/build.ts';
import type { ShownLogo } from './commitments/logos.ts';
import { moneyOf } from './commitments/record.ts';
import type { Money } from './money.ts';
import type { Payment } from './types.ts';

export type View = {
  time: number | null;
  connected: boolean;
  lastChecked: number | null;
  modelReachable: boolean;
  progress: { read: number; total: number } | null;
  mail: {
    address: string | null;
    messages: number;
    lastChecked: number | null;
    failing: boolean;
  };
  bank: { payments: number; lastChecked: number | null; failing: boolean };
  signer: string | null;
  firstRead: {
    done: boolean;
    mail: number;
    money: number;
    commitments: number;
    reading: string | null;
  };
};

export type BoardItem = { title: string; from: string | null; at: number };
export type BoardPayment = {
  at: number;
  description: string;
  money: Money;
  aud: number;
  card: string | null;
};
export type Board = {
  now: number;
  commitments: Commitment[];
  needsLook: (NeedsLook & { title: string })[];
  items: Record<string, BoardItem>;
  payments: Record<string, BoardPayment>;
  logos: Record<string, ShownLogo>;
};

export function boardOf(
  built: Built,
  now: number,
  item: (id: string) => BoardItem | null,
  payments: Payment[],
  logos: Record<string, ShownLogo>,
): Board {
  const wanted = new Set(
    built.commitments.flatMap((c) => [
      ...c.items,
      ...c.letters.map((l) => l.itemId),
      ...c.findings.flatMap((f) =>
        f.sources.flatMap((s) => ('itemId' in s ? [s.itemId] : [])),
      ),
    ]),
  );
  const mine = new Set(built.commitments.flatMap((c) => c.payments));
  return {
    now,
    commitments: built.commitments,
    logos,
    needsLook: built.needsLook.map((n) => ({
      ...n,
      title: item(n.itemId)?.title ?? n.itemId,
    })),
    items: Object.fromEntries(
      [...wanted].flatMap((id) => {
        const i = item(id);
        return i ? [[id, i]] : [];
      }),
    ),
    payments: Object.fromEntries(
      payments
        .filter((p) => mine.has(p.id))
        .map((p) => [
          p.id,
          {
            at: p.createdAt,
            description: p.description,
            money: moneyOf(p),
            aud: p.cents,
            card: p.cardSuffix,
          },
        ]),
    ),
  };
}
