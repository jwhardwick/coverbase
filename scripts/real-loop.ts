import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { parseArgs, parseEnv } from 'node:util';
import { assemble } from '../apps/desktop/src/core/commitments/build.ts';
import {
  type Chat,
  investigate,
  type Verdict,
} from '../apps/desktop/src/core/loop/agent.ts';
import {
  candidatesFrom,
  dayOf,
} from '../apps/desktop/src/core/loop/candidates.ts';
import { groupsFrom, holds } from '../apps/desktop/src/core/loop/groups.ts';
import { gmail } from './loop/mail.ts';
import { alreadyRead, readAll } from './loop/read.ts';
import { paymentsIn } from './loop/saved.ts';

const HOME = process.env.REAL_DIR ?? join(homedir(), '.basecompute-real');
const OPENROUTER = 'https://openrouter.ai/api/v1/chat/completions';
const TRIES = 4;

const { values } = parseArgs({
  options: {
    model: { type: 'string', default: 'qwen/qwen3.6-35b-a3b' },
    data: { type: 'string', default: join(HOME, 'app') },
    only: { type: 'string' },
    'at-once': { type: 'string', default: '4' },
    effort: { type: 'string', default: 'low' },
    resume: { type: 'string' },
    commitments: { type: 'boolean', default: false },
  },
});
const folder = values.data;
const settings = parseEnv(readFileSync(join(HOME, 'real.env'), 'utf8'));
for (const name of [
  'GMAIL_ADDRESS',
  'GMAIL_APP_PASSWORD',
  'OPENROUTER_API_KEY',
])
  if (!settings[name]) {
    console.error(`${name} is not set in ${join(HOME, 'real.env')}`);
    process.exit(1);
  }

const used = { calls: 0, in: 0, out: 0, cost: 0 };
const chat: Chat = async (request) => {
  for (let attempt = 1; ; attempt++) {
    const answer = await fetch(OPENROUTER, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${settings.OPENROUTER_API_KEY}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model: values.model,
        temperature: 0,
        max_tokens: 2000,
        reasoning: { effort: values.effort },
        usage: { include: true },
        provider: {
          zdr: true,
          data_collection: 'deny',
          require_parameters: true,
        },
        ...request,
      }),
    }).catch(() => null);
    const body = answer?.ok
      ? ((await answer.json().catch(() => null)) as {
          choices?: { message?: Awaited<ReturnType<Chat>> }[];
          usage?: {
            prompt_tokens?: number;
            completion_tokens?: number;
            cost?: number;
          };
        } | null)
      : null;
    const message = body?.choices?.[0]?.message;
    if (message) {
      used.calls++;
      used.in += body.usage?.prompt_tokens ?? 0;
      used.out += body.usage?.completion_tokens ?? 0;
      used.cost += body.usage?.cost ?? 0;
      return message;
    }
    if (attempt === TRIES)
      throw new Error(
        `the model did not answer: ${answer?.status ?? 'no connection'} ${answer && !answer.ok ? (await answer.text().catch(() => '')).slice(0, 200) : ''}`,
      );
    await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
  }
};

const payments = paymentsIn(join(folder, 'items.db'));
const today = dayOf(payments.at(-1)?.createdAt ?? Date.now());
const candidates = candidatesFrom(
  payments,
  payments.at(-1)?.createdAt ?? 0,
).filter(
  (c) =>
    !values.only || c.key.toLowerCase().includes(values.only.toLowerCase()),
);
const atOnce = Math.max(1, Number(values['at-once']) || 1);
const mail = gmail(
  {
    user: settings.GMAIL_ADDRESS!,
    pass: settings.GMAIL_APP_PASSWORD!.replace(/\s+/g, ''),
  },
  atOnce,
);
const clock = () => new Date().toTimeString().slice(0, 8);
console.log(
  `${clock()} ${candidates.length} candidates from ${payments.length} payments, as of ${today}. Model ${values.model}, ${atOnce} at once.`,
);

const started = Date.now();
const runs = join(folder, 'runs');
mkdirSync(runs, { recursive: true });
const file =
  values.resume ??
  join(
    runs,
    `${values.model.replaceAll('/', '_')}-${new Date().toISOString().slice(0, 19).replaceAll(':', '')}.json`,
  );
const results: Record<string, Verdict | { error: string }> =
  values.resume && existsSync(values.resume)
    ? Object.fromEntries(
        Object.entries(
          (JSON.parse(readFileSync(values.resume, 'utf8')).results ??
            {}) as Record<string, Verdict | { error: string }>,
        ).filter(([, v]) => !('error' in v)),
      )
    : {};
const save = () =>
  writeFileSync(
    file,
    JSON.stringify(
      {
        model: values.model,
        today,
        took: Math.round((Date.now() - started) / 1000),
        used,
        mailCalls: mail.calls(),
        results,
      },
      null,
      1,
    ),
  );
const queue = candidates.filter((c) => !(c.key in results));
let done = candidates.length - queue.length;
if (done) console.log(`${clock()} ${done} already done in ${file}`);
await Promise.all(
  Array.from({ length: atOnce }, async () => {
    for (let c = queue.shift(); c; c = queue.shift()) {
      const name = c.key;
      try {
        const v = await investigate(c, today, chat, mail, (line) =>
          console.log(`${clock()}   ${name}: ${line}`),
        );
        results[name] = v;
        save();
        const quotes = v.evidence.filter((e) => e.found);
        console.log(
          `${clock()} [${++done}/${candidates.length}] ${name}: ${
            v.recurring
              ? `RECURRING${v.grounded ? '' : ' (not proven)'}, ${v.what}, every ${v.every ?? '?'}, ${v.amount ?? '?'}, ${v.status}`
              : `no, ${v.what}`
          }${quotes.length ? ` | "${(v.status === 'cancelled' ? quotes.at(-1) : quotes[0])!.quote}"` : ''}${v.forced ? ' | ran out of turns' : ''}`,
        );
      } catch (e) {
        results[name] = { error: e instanceof Error ? e.message : String(e) };
        console.log(
          `${clock()} [${++done}/${candidates.length}] ${name}: failed, ${e instanceof Error ? e.message : e}`,
        );
      }
    }
  }),
);

const took = Math.round((Date.now() - started) / 1000);
save();
console.log(
  `\n${took}s, ${used.calls} model calls (${used.in} tokens in, ${used.out} out, $${used.cost.toFixed(4)}), ${mail.calls()} mail lookups. Saved to ${file}`,
);

const labelled = join(folder, 'labels.json');
if (existsSync(labelled)) {
  const labels = JSON.parse(readFileSync(labelled, 'utf8')) as Record<
    string,
    boolean | null
  >;
  const said = (key: string): boolean => {
    const v = results[key];
    return v !== undefined && !('error' in v) && v.recurring && v.grounded;
  };
  const known = candidates.filter((c) => typeof labels[c.key] === 'boolean');
  const real = known.filter((c) => labels[c.key]);
  const found = real.filter((c) => said(c.key));
  const wrong = known.filter((c) => !labels[c.key] && said(c.key));
  console.log(
    `\nAgainst ${known.length} labels: found ${found.length} of ${real.length} real ones, and ${wrong.length} that are not real.`,
  );
  for (const c of real.filter((r) => !found.includes(r)))
    console.log(`  missed: ${c.key}`);
  for (const c of wrong) console.log(`  wrongly found: ${c.key}`);
  const unlabelled = candidates.filter(
    (c) => typeof labels[c.key] !== 'boolean',
  );
  if (unlabelled.length)
    console.log(
      `  not labelled: ${unlabelled.map((c) => `${c.key} (${said(c.key) ? 'said yes' : 'said no'})`).join(', ')}`,
    );
  const stated = join(folder, 'status.json');
  if (existsSync(stated)) {
    const status = JSON.parse(readFileSync(stated, 'utf8')) as Record<
      string,
      string
    >;
    const checked = candidates.filter((c) => {
      const v = results[c.key];
      return status[c.key] && v && !('error' in v) && said(c.key);
    });
    const off = checked.filter((c) => {
      const v = results[c.key] as Verdict;
      return (v.status === 'cancelled') !== (status[c.key] === 'cancelled');
    });
    console.log(
      `Still going or cancelled: right on ${checked.length - off.length} of ${checked.length}.`,
    );
    for (const c of off)
      console.log(
        `  wrong: ${c.key} is ${status[c.key]}, said ${(results[c.key] as Verdict).status}`,
      );
  }
} else {
  console.log(`\nNo labels at ${labelled}, so nothing is scored.`);
}

if (values.commitments) {
  const found = candidates.flatMap((candidate) => {
    const verdict = results[candidate.key];
    return verdict && !('error' in verdict) ? [{ candidate, verdict }] : [];
  });
  const ids = found.filter(holds).flatMap((f) => f.verdict.mails);
  console.log(
    `\n${clock()} Reading ${new Set(ids).size} mails for ${found.filter(holds).length} recurring payments.`,
  );
  const read = await readAll(
    ids,
    mail,
    settings.OPENROUTER_API_KEY!,
    alreadyRead(join(folder, 'items.db')),
    atOnce,
    (line) => console.log(`${clock()}   ${line}`),
  );
  const evidence = Object.values(read).filter((e) => e !== null);
  const now = Date.parse(`${today}T12:59:59Z`);
  const { from, ...grouped } = groupsFrom(found, evidence, payments, now);
  const built = assemble(grouped, evidence, {
    payments,
    choices: [],
    now,
    bankSeenTo: payments.at(-1)?.createdAt ?? now,
  });
  console.log(`\nCommitments as of ${today}:`);
  for (const c of built.commitments) {
    const { record: r } = c;
    const f = from.get(c.id);
    const amount = r.next?.amount
      ? `${(r.next.amount.cents / 100).toFixed(2)} ${r.next.amount.currency}`
      : '';
    console.log(
      `${r.onTimeline ? '*' : ' '} ${c.company.padEnd(30)} ${r.state.padEnd(18)} ${(r.next?.date ?? '').padEnd(11)} ${amount.padEnd(13)} ${(r.paidBy?.value ?? '').padEnd(10)} ${f ? `${f.verdict.what} (${f.verdict.status}), from ${f.verdict.sender ?? 'the bank alone'}` : 'from mail alone'}, ${c.items.length} mails`,
    );
    for (const finding of c.findings)
      console.log(`      ${finding.type} ${JSON.stringify(finding.values)}`);
  }
  for (const n of built.needsLook)
    console.log(`needs a look: ${n.itemId} (${n.why})`);
}
await Promise.race([
  mail.close(),
  new Promise((done) => setTimeout(done, 5000)),
]);
process.exit(0);
