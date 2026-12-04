import { writeFileSync } from 'node:fs';
import { commitments } from '../evals/cases/commitments.ts';
import { currency } from '../evals/cases/currency.ts';
import { formats } from '../evals/cases/formats.ts';
import { pdfs } from '../evals/cases/pdfs.ts';
import type { CaseResult } from '../evals/grade.ts';
import { app } from '../evals/harnesses/app.ts';
import { runCase } from '../evals/run.ts';

const { BASECOMPUTE_API_KEY: apiKey, MODEL_URL: modelUrl } = process.env;
if (!apiKey || !modelUrl) {
  console.error('Put BASECOMPUTE_API_KEY and MODEL_URL in .env first.');
  process.exit(1);
}
const part = process.argv[2] ?? '';
const cases = [...commitments, ...currency, ...formats, ...pdfs].filter((c) =>
  c.id.includes(part),
);
const AT_ONCE = 6;
const results: CaseResult[] = [];
const queue = [...cases];
await Promise.all(
  Array.from({ length: AT_ONCE }, async () => {
    for (let c = queue.shift(); c; c = queue.shift()) {
      results.push(
        await runCase(c, app, {
          modelUrl: modelUrl.replace(/\/+$/, ''),
          apiKey,
          timeoutMs: 90_000,
        }),
      );
      process.stdout.write(`\r${results.length} of ${cases.length}`);
    }
  }),
);
results.sort((a, b) => (a.id < b.id ? -1 : 1));
console.log();
let critical = 0;
for (const r of results) {
  if (r.status !== 'fail') continue;
  console.log(
    `${r.known ? 'known ' : ''}FAIL ${r.id}${r.known ? ` (${r.known})` : ''}`,
  );
  if (r.error) console.log(`   ${r.error}`);
  for (const c of r.checks.filter((x) => x.status === 'fail')) {
    console.log(
      `   ${c.critical ? 'CRITICAL ' : ''}${c.name}: ${c.detail ?? ''}`,
    );
    if (c.critical && !r.known) critical++;
  }
}
for (const g of new Set(results.map((r) => r.group))) {
  const of = results.filter((r) => r.group === g);
  console.log(
    `${g}: ${of.filter((r) => r.status === 'pass').length} of ${of.length}${of.some((r) => r.known) ? `, ${of.filter((r) => r.known && r.status === 'fail').length} known to fail` : ''}`,
  );
}
if (process.env.EVAL_OUT)
  writeFileSync(process.env.EVAL_OUT, JSON.stringify(results, null, 1));
process.exit(critical > 0 ? 1 : 0);
