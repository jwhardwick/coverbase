import { DatabaseSync } from 'node:sqlite';
import type { Payment } from '../../apps/desktop/src/core/store.ts';

type Row = {
  id: string;
  status: Payment['status'];
  cents: number;
  description: string;
  createdAt: number;
  foreignCents: number | null;
  foreignCurrency: string | null;
};

export function paymentsIn(path: string): Payment[] {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    return (
      db
        .prepare(
          'SELECT id, status, cents, description, createdAt, foreignCents, foreignCurrency FROM payments ORDER BY createdAt, id',
        )
        .all() as Row[]
    ).map((r) => ({
      id: r.id,
      status: r.status,
      cents: r.cents,
      heldCents: null,
      description: r.description,
      createdAt: r.createdAt,
      settledAt: null,
      replacedBy: null,
      cardSuffix: null,
      foreign:
        r.foreignCents !== null && r.foreignCurrency !== null
          ? { cents: r.foreignCents, currency: r.foreignCurrency }
          : null,
    }));
  } finally {
    db.close();
  }
}
