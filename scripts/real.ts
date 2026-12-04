import { type ChildProcess, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { parseEnv } from 'node:util';

const HOME = process.env.REAL_DIR ?? join(homedir(), '.basecompute-real');
const SETTINGS = join(HOME, 'real.env');
const PORT = '4820';
const SECRETS = [
  'UP_TOKEN',
  'GMAIL_ADDRESS',
  'GMAIL_APP_PASSWORD',
  'OPENROUTER_API_KEY',
];
const OPTIONAL = ['OPENROUTER_MODEL'];
const PROGRESS_EVERY_MS = 30_000;
const RECENT_MS = 5 * 60_000;
const TEMPLATE = `UP_TOKEN=
GMAIL_ADDRESS=
GMAIL_APP_PASSWORD=
OPENROUTER_API_KEY=
`;

const read = (path: string): Record<string, string> =>
  existsSync(path)
    ? Object.fromEntries(
        Object.entries(parseEnv(readFileSync(path, 'utf8'))).filter(
          (e): e is [string, string] => Boolean(e[1]),
        ),
      )
    : {};

mkdirSync(join(HOME, 'app'), { recursive: true });
mkdirSync(join(HOME, 'documents'), { recursive: true });
if (!existsSync(SETTINGS)) writeFileSync(SETTINGS, TEMPLATE, { mode: 0o600 });

const settings = read(SETTINGS);
const missing = SECRETS.filter((name) => !settings[name]);
if (missing.length) {
  console.error(`Fill in ${missing.join(', ')} in ${SETTINGS}:
  UP_TOKEN            https://api.up.com.au/getting_started
  GMAIL_ADDRESS       your Gmail address
  GMAIL_APP_PASSWORD  https://myaccount.google.com/apppasswords (needs 2-Step Verification)
  OPENROUTER_API_KEY  https://openrouter.ai/settings/keys`);
  process.exit(1);
}

const {
  CLOCK_URL: _clock,
  LINK_MAP_URL: _links,
  BASECOMPUTE_API_KEY: _key,
  MODEL_URL: _model,
  ...inherited
} = process.env;
const bridgeEnv = {
  ...inherited,
  ...Object.fromEntries(
    [...SECRETS, ...OPTIONAL]
      .filter((name) => settings[name])
      .map((name) => [name, settings[name]!]),
  ),
  BRIDGE_PORT: PORT,
};
const appEnv = {
  ...inherited,
  MAIL_URL: `http://127.0.0.1:${PORT}/mail`,
  BANK_URL: `http://127.0.0.1:${PORT}/bank`,
  MODEL_URL: `http://127.0.0.1:${PORT}/model`,
  BASECOMPUTE_API_KEY: 'held by the bridge',
  DOCUMENTS_DIR: join(HOME, 'documents'),
  DATA_DIR: join(HOME, 'app'),
};

const children: ChildProcess[] = [];
const stopAll = (code: number | null) => {
  for (const c of children) if (c.exitCode === null) c.kill();
  process.exit(code ?? 0);
};
const run = (
  command: string,
  args: string[],
  opts: { cwd?: string; env: NodeJS.ProcessEnv },
) => {
  const child = spawn(command, args, { ...opts, stdio: 'inherit' });
  children.push(child);
  return child;
};

run(process.execPath, ['--import', 'tsx', 'apps/bridge/src/main.ts'], {
  env: bridgeEnv,
}).on('exit', stopAll);
const build = run('npm', ['run', '-s', 'build', '-w', '@app/desktop'], {
  env: appEnv,
});
build.on('exit', (code) => {
  if (code !== 0) return stopAll(code);
  run(process.execPath, ['../../node_modules/electron/cli.js', '.'], {
    cwd: 'apps/desktop',
    env: appEnv,
  }).on('exit', stopAll);
});
const n = (value: unknown): string => Number(value ?? 0).toLocaleString();

function progress(): string | null {
  const path = join(HOME, 'app', 'items.db');
  if (!existsSync(path)) return null;
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    const count: Record<string, number> = {};
    for (const row of db
      .prepare(
        "SELECT state, count(*) AS n FROM items WHERE source = 'mail' GROUP BY state",
      )
      .all())
      count[String(row.state)] = Number(row.n);
    const of = (...states: string[]) =>
      states.reduce((sum, s) => sum + (count[s] ?? 0), 0);
    const total = of(...Object.keys(count));
    const recent = db
      .prepare(
        "SELECT count(*) AS n FROM items WHERE source = 'mail' AND processedAt > ?",
      )
      .get(Date.now() - RECENT_MS)?.n;
    const payments = db.prepare('SELECT count(*) AS n FROM payments').get()?.n;
    const looked = db.prepare('SELECT count(*) AS n FROM verdicts').get()?.n;
    const parts = [
      `${n(of('read', 'skipped', 'waiting_user', 'needs_look'))} of ${n(total)} emails done`,
      `${n(recent)} in the last 5 minutes`,
      of('headers') &&
        `${n(of('headers'))} downloaded, waiting for the first download to finish`,
      of('unskimmed', 'skimming') &&
        `${n(of('unskimmed', 'skimming'))} waiting to be skimmed`,
      of('queued', 'reading') &&
        `${n(of('queued', 'reading'))} waiting to be read in full`,
      `${n(payments)} payments from Up`,
      `${n(looked)} payees looked into`,
    ].filter(Boolean);
    return `── ${new Date().toTimeString().slice(0, 8)} ${parts.join(' · ')}`;
  } catch {
    return null;
  } finally {
    db.close();
  }
}

setInterval(() => {
  const line = progress();
  if (line) console.log(line);
}, PROGRESS_EVERY_MS).unref();

process.on('SIGINT', () => stopAll(0));
process.on('SIGTERM', () => stopAll(0));
