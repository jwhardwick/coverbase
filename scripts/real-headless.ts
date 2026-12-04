import { mkdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { parseArgs, parseEnv } from 'node:util';
import { Gmail } from '../apps/bridge/src/gmail.ts';
import { stamped } from '../apps/bridge/src/narrate.ts';
import { buildBridge } from '../apps/bridge/src/server.ts';
import { createApp } from '../apps/desktop/src/core/app.ts';
import { createClock } from '../apps/desktop/src/core/clock.ts';
import type { Config } from '../apps/desktop/src/core/config.ts';

const HOME = process.env.REAL_DIR ?? join(homedir(), '.basecompute-real');
const { values } = parseArgs({
  options: {
    data: { type: 'string', default: join(HOME, 'app-loop') },
    port: { type: 'string', default: '4821' },
    minutes: { type: 'string', default: '40' },
  },
});
const settings = parseEnv(readFileSync(join(HOME, 'real.env'), 'utf8'));
const say = stamped((line) => console.log(line));
const bridge = buildBridge({
  mail: new Gmail(
    {
      user: settings.GMAIL_ADDRESS!,
      pass: settings.GMAIL_APP_PASSWORD!.replace(/\s+/g, ''),
    },
    say,
  ),
  upToken: settings.UP_TOKEN!,
  model: { key: settings.OPENROUTER_API_KEY!, name: settings.OPENROUTER_MODEL },
  log: say,
});
const base = await bridge.listen({
  host: '127.0.0.1',
  port: Number(values.port),
});
mkdirSync(values.data, { recursive: true });
const config: Config = {
  mailUrl: `${base}/mail`,
  bankUrl: `${base}/bank`,
  clockUrl: null,
  linkMapUrl: null,
  documentsDir: join(HOME, 'documents'),
  modelUrl: `${base}/model`,
  apiKey: 'held by the bridge',
  dataDir: values.data,
};
const app = createApp(config, { clock: createClock(config), notify: () => {} });
await app.start();
const until = Date.now() + Number(values.minutes) * 60_000;
for (;;) {
  await new Promise((r) => setTimeout(r, 15_000));
  const v = app.view();
  say(
    `── ${v.bank.payments} payments, ${v.mail.messages} mails listed, ${v.firstRead.mail} checked, ${app.commitments().commitments.length} commitments, ${app.store.verdicts().size} payees looked into${v.firstRead.done ? ', first look done' : ''}`,
  );
  if ((v.firstRead.done && app.finder.settled()) || Date.now() > until) break;
}
const built = app.commitments();
console.log('\nCommitments:');
for (const c of built.commitments) {
  const { record: r } = c;
  const amount = r.next?.amount
    ? `${(r.next.amount.cents / 100).toFixed(2)} ${r.next.amount.currency}`
    : '';
  console.log(
    `${r.onTimeline ? '*' : ' '} ${c.company.padEnd(32)} ${r.state.padEnd(18)} ${(r.next?.date ?? '').padEnd(11)} ${amount.padEnd(13)} ${(r.paidBy?.value ?? '').padEnd(10)} ${c.payments.length} payments, ${c.items.length} mails`,
  );
  for (const f of c.findings)
    console.log(`      ${f.type} ${JSON.stringify(f.values)}`);
}
for (const n of built.needsLook)
  console.log(`needs a look: ${n.itemId} (${n.why})`);
app.hold();
process.exit(0);
