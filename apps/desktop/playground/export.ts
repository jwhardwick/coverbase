import {
  cpSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { addDays, dayOf, endOfDay, ZONE } from '../src/core/dates.ts';
import { Store } from '../src/core/store.ts';
import { build } from '../test/commitments/grouping.ts';

const copy = mkdtempSync(join(tmpdir(), 'world-'));
cpSync('.data/prepared/renewal-day', copy, { recursive: true });
const store = new Store(join(copy, 'items.db'));
const [evidence, payments] = [store.evidence(), store.payments()];
const pairs = store.db
  .prepare("SELECT name FROM sqlite_master WHERE name = 'pairs'")
  .get()
  ? (store.db.prepare('SELECT company, merchant, same FROM pairs').all() as {
      company: string;
      merchant: string;
      same: number;
    }[])
  : (
      JSON.parse(
        readFileSync('apps/desktop/playground/world.json', 'utf8'),
      ) as {
        pairs: { company: string; merchant: string; same: number }[];
      }
    ).pairs;
const last = (JSON.parse(store.cursor('bank')!) as { checked: number }).checked;
const to = dayOf(last, ZONE);
const from = '2026-02-02';
const used = new Set<string>();
for (let day = from; day <= to; day = addDays(day, 1)) {
  const now = Math.min(endOfDay(day)!, last);
  const built = build({
    evidence: evidence.filter((e) => e.at <= now),
    payments: payments.filter((p) => p.createdAt <= now),
    choices: [],
    same: (c, m) => {
      const pair = pairs.find((p) => p.company === c && p.merchant === m);
      return pair ? pair.same === 1 : null;
    },
    now,
    bankSeenTo: now,
  });
  for (const c of built.commitments) for (const p of c.payments) used.add(p);
}
const since = payments.reduce((a, p) => (p.createdAt < a.createdAt ? p : a));
const kept = payments.filter((p) => used.has(p.id) || p === since);
writeFileSync(
  'apps/desktop/playground/world.json',
  JSON.stringify({ from, to, evidence, payments: kept, pairs }),
);
console.log(
  `${from} to ${to}: ${evidence.length} items, ${kept.length} of ${payments.length} payments`,
);
store.close();
rmSync(copy, { recursive: true });
