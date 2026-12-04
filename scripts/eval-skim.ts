import { readFileSync } from 'node:fs';
import { ModelClient } from '../apps/desktop/src/core/model.ts';
import { ModelReader } from '../apps/desktop/src/core/reader.ts';
import type { Item } from '../apps/desktop/src/core/store.ts';

const { BASECOMPUTE_API_KEY: apiKey, MODEL_URL: modelUrl } = process.env;
if (!apiKey || !modelUrl) {
  console.error('Put BASECOMPUTE_API_KEY and MODEL_URL in .env first.');
  process.exit(1);
}
type Row = { from: string; subject: string; text: string; keep: boolean };
const rows = JSON.parse(
  readFileSync(new URL('../seed/eval/skim.json', import.meta.url), 'utf8'),
) as Row[];
const items = rows.map(
  (r, i) =>
    ({
      id: String(i),
      title: r.subject,
      from: r.from,
      meta: {
        headers: {},
        hasAttachment: false,
        threadId: '',
        snippet: r.text,
      },
    }) as unknown as Item,
);
const reader = new ModelReader(
  new ModelClient({ modelUrl: modelUrl.replace(/\/+$/, ''), apiKey }),
  null as never,
  null as never,
);

const kept = new Set<string>();
let bad = 0;
for (let i = 0; i < items.length; i += 10) {
  const batch = items.slice(i, i + 10);
  try {
    for (const id of await reader.skim(batch, AbortSignal.timeout(60_000)))
      kept.add(id);
  } catch (e) {
    bad++;
    console.log(
      `a batch failed (${(e as Error).message}), so all of it is kept`,
    );
    for (const b of batch) kept.add(b.id);
  }
}
const missed = rows.filter((r, i) => r.keep && !kept.has(String(i)));
const extra = rows.filter((r, i) => !r.keep && kept.has(String(i)));
const matter = rows.filter((r) => r.keep).length;
console.log(
  `missed ${missed.length} of ${matter} that matter`,
  missed.map((r) => r.subject),
);
console.log(
  `kept ${extra.length} of ${rows.length - matter} that do not`,
  extra.map((r) => r.subject),
);
console.log(`bad answers: ${bad}`);
