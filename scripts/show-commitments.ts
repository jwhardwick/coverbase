import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { assemble } from '../apps/desktop/src/core/commitments/build.ts';
import { dayOf, endOfDay, ZONE } from '../apps/desktop/src/core/dates.ts';
import { candidatesFrom } from '../apps/desktop/src/core/loop/candidates.ts';
import { groupsFrom } from '../apps/desktop/src/core/loop/groups.ts';
import { Store } from '../apps/desktop/src/core/store.ts';

const folder = resolve(process.argv[2] ?? '.data/app');
const copy = mkdtempSync(join(tmpdir(), 'commitments-'));
let store: Store | null = null;
try {
  cpSync(folder, copy, { recursive: true });
  const db = new Store(join(copy, 'items.db'));
  store = db;
  const checked =
    (JSON.parse(db.cursor('bank') ?? '{}') as { checked?: number }).checked ??
    0;
  const now = process.argv[3] ? endOfDay(process.argv[3]) : checked;
  if (now === null) throw new Error(`invalid date: ${process.argv[3]}`);
  const [evidence, payments, saved] = [
    db.evidence(),
    db.payments(),
    db.verdicts(),
  ];
  const found = candidatesFrom(payments, now).flatMap((candidate) => {
    const before = saved.get(candidate.key);
    return before ? [{ candidate, ...before }] : [];
  });
  const { from: _, ...grouped } = groupsFrom(found, evidence, payments, now);
  const { commitments, needsLook } = assemble(grouped, evidence, {
    payments,
    choices: db.choices(),
    now,
    bankSeenTo: Math.min(now, checked || now),
  });
  console.log(`${dayOf(now, ZONE)}`);
  for (const c of commitments) {
    const { record: r } = c;
    const amount = r.next?.amount
      ? `${(r.next.amount.cents / 100).toFixed(2)} ${r.next.amount.currency}`
      : '';
    console.log(
      `${r.onTimeline ? '*' : ' '} ${c.company.padEnd(26)} ${r.state.padEnd(18)} ${(r.next?.date ?? '').padEnd(11)} ${amount.padEnd(12)} ${r.paidBy?.value ?? 'unknown'}${c.snoozed ? ' (snoozed)' : ''}`,
    );
    for (const f of c.findings)
      console.log(`      ${f.type} ${JSON.stringify(f.values)}`);
    if (r.onTimeline)
      console.log(
        `      can: ${c.actions.map((a) => a.kind).join(', ') || 'nothing'}${r.lastDay ? `; last day ${dayOf(r.lastDay.safeUntil - 1, ZONE)}` : ''}`,
      );
  }
  for (const n of needsLook)
    console.log(
      `needs a look: ${db.get(n.itemId)?.title ?? n.itemId} (${n.why})`,
    );
} finally {
  store?.close();
  rmSync(copy, { recursive: true, force: true });
}
