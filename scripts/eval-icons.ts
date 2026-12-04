import { readFileSync } from 'node:fs';
import { written } from '../apps/desktop/src/core/commitments/findings.ts';
import type { Kind } from '../apps/desktop/src/core/commitments/kinds.ts';
import type { Icon } from '../apps/desktop/src/core/commitments/logos.ts';
import type { Evidence } from '../apps/desktop/src/core/commitments/types.ts';
import { ModelClient } from '../apps/desktop/src/core/model.ts';
import type { Bill } from '../apps/desktop/src/core/queue.ts';
import { ModelReader } from '../apps/desktop/src/core/reader.ts';
import type { Payment } from '../apps/desktop/src/core/store.ts';
import { build } from '../apps/desktop/test/commitments/grouping.ts';
import { KIND } from '../apps/desktop/test/commitments/seedKinds.ts';

const { BASECOMPUTE_API_KEY: apiKey, MODEL_URL: modelUrl } = process.env;
if (!apiKey || !modelUrl) {
  console.error('Put BASECOMPUTE_API_KEY and MODEL_URL in .env first.');
  process.exit(1);
}
const RIGHT: Record<string, (Icon | null)[]> = {
  'Waveform Music': ['music'],
  'Ironbark Climbing': ['fitness'],
  'Northbank Home Loan': ['bank', 'home'],
  TrailPing: ['tracker'],
  'Brightgrid Energy': ['power'],
  'Kelpie Energy': ['power'],
  Framewell: ['software', null],
  'Pebble Mobile': ['phone'],
  Fernlink: ['internet'],
  'Northbank City Council': ['council'],
  'Tallowwood Insurance': ['insurance'],
  'Alder Street Owners': ['home'],
  'Marlo Office': ['software'],
  'Quillon Plus': ['software'],
};
const ALSO: Record<string, (Kind | null)[]> = {
  'Alder Street Owners': ['one_off'],
  Framewell: [null],
};
const NEVER_CANCELLED = ['Northbank Home Loan', 'Northbank City Council'];
type World = {
  evidence: Evidence[];
  payments: Payment[];
  pairs: { company: string; merchant: string; same: number }[];
};
const { evidence, payments, pairs } = JSON.parse(
  readFileSync(
    new URL('../apps/desktop/playground/world.json', import.meta.url),
    'utf8',
  ),
) as World;
const same = (company: string, merchant: string) => {
  const pair = pairs.find(
    (p) => p.company === company && p.merchant === merchant,
  );
  return pair ? pair.same === 1 : null;
};
const now = Math.max(...evidence.map((e) => e.at));
const bills = build({
  evidence,
  payments,
  choices: [],
  same,
  now,
  bankSeenTo: now,
})
  .commitments.filter((c) => c.company in RIGHT)
  .map((c): Bill => {
    const { rhythm, next } = c.record;
    const mails = evidence
      .filter((e) => c.items.includes(e.itemId) && e.from !== null)
      .sort((a, b) => b.at - a.at);
    return {
      name: c.company,
      subjects: mails.slice(0, 3).map((e) => e.title),
      often: rhythm && `${rhythm.every.n} ${rhythm.every.unit}`,
      amount: next?.amount
        ? `${next.amount.currency} ${written(next.amount)}`
        : null,
    };
  });

let usage: { prompt_tokens?: number; completion_tokens?: number } = {};
const send = globalThis.fetch;
globalThis.fetch = async (...args) => {
  const r = await send(...args);
  usage =
    (
      (await r
        .clone()
        .json()
        .catch(() => ({}))) as { usage?: typeof usage }
    ).usage ?? {};
  return r;
};
const reader = new ModelReader(
  new ModelClient({ modelUrl: modelUrl.replace(/\/+$/, ''), apiKey }),
  null as never,
  null as never,
);
const began = performance.now();
const labels = await reader.labels(bills, AbortSignal.timeout(60_000));
const seconds = (performance.now() - began) / 1000;
let [icons, kinds] = [0, 0];
bills.forEach(({ name, subjects }, n) => {
  const { icon, kind } = labels[n]!;
  const [okIcon, okKind] = [
    RIGHT[name]!.includes(icon),
    kind === KIND[name] || (ALSO[name] ?? []).includes(kind),
  ];
  if (okIcon) icons++;
  if (okKind) kinds++;
  console.log(
    `${okIcon ? ' ' : 'x'} ${name.padEnd(24)} ${(icon ?? 'other').padEnd(12)} ${okKind ? ' ' : 'x'} ${(kind ?? 'unsure').padEnd(16)} ${subjects[0] ?? ''}`,
  );
});
console.log(
  `${icons} icons and ${kinds} kinds of ${bills.length} right, ${seconds.toFixed(2)} s, ${usage.prompt_tokens ?? '?'} tokens in, ${usage.completion_tokens ?? '?'} out`,
);
const wrong = NEVER_CANCELLED.filter(
  (name) =>
    labels[bills.findIndex((b) => b.name === name)]?.kind !== 'locked_in',
);
if (wrong.length > 0) {
  console.error(`must be locked in: ${wrong.join(', ')}`);
  process.exitCode = 1;
}
