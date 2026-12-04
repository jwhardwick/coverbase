import { mkdtempSync, rmSync } from 'node:fs';
import {
  createServer,
  type IncomingMessage,
  request,
  type ServerResponse,
} from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach } from 'vitest';
import { Clock } from '../../simulator/src/clock.ts';
import { buildServer } from '../../simulator/src/server.ts';
import type { Story } from '../../simulator/src/stories/types.ts';
import { type Engine, type Seed, World } from '../../simulator/src/world.ts';
import { seed } from '../../simulator/test/helpers.ts';
import type { AppOptions } from '../src/core/app.ts';
import { createClock } from '../src/core/clock.ts';
import type { Config } from '../src/core/config.ts';
import type { Turn } from '../src/core/loop/agent.ts';
import { Store } from '../src/core/store.ts';

const closing: (() => unknown)[] = [];
afterEach(async () => {
  for (const c of closing.splice(0).reverse()) await c();
});
export const later = (fn: () => unknown) => closing.push(fn);

export function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'bills-'));
  closing.push(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

export async function setup(
  over: Partial<Seed> = {},
  engine: Engine | null = null,
  stories: Story[] = [],
) {
  const world = new World(seed(over), engine);
  const clock = new Clock(world);
  const app = buildServer({ world: () => world, clock, stories, slowMs: 80 });
  await app.listen({ port: 0, host: '127.0.0.1' });
  closing.push(() => app.close());
  const inner = (app.server.address() as { port: number }).port;

  const door = {
    requests: [] as string[],
    handle: null as
      | null
      | ((req: IncomingMessage, res: ServerResponse) => boolean),
    dropAnswerTo: null as null | RegExp,
  };
  const front = createServer((req, res) => {
    door.requests.push(`${req.method} ${req.url}`);
    if (door.handle?.(req, res)) return;
    const onward = request(
      {
        port: inner,
        host: '127.0.0.1',
        path: req.url,
        method: req.method,
        headers: req.headers,
      },
      (answer) => {
        if (door.dropAnswerTo?.test(req.url!)) {
          door.dropAnswerTo = null;
          answer.resume();
          answer.on('end', () => req.socket.destroy());
          return;
        }
        res.writeHead(answer.statusCode!, answer.headers);
        answer.pipe(res);
      },
    );
    onward.on('error', () => res.destroy());
    res.on('close', () => {
      if (!res.writableEnded) onward.destroy();
    });
    req.pipe(onward);
  });
  await new Promise<void>((r) => front.listen(0, '127.0.0.1', r));
  closing.push(
    () =>
      new Promise((r) => {
        front.closeAllConnections();
        front.close(r);
      }),
  );
  const base = `http://127.0.0.1:${(front.address() as { port: number }).port}`;

  const dataDir = tempDir();
  const config: Config = {
    mailUrl: `${base}/mail`,
    bankUrl: `${base}/bank`,
    clockUrl: `http://127.0.0.1:${inner}/clock`,
    linkMapUrl: `${base}/links`,
    documentsDir: join(dataDir, 'documents'),
    modelUrl: base,
    apiKey: 'key',
    dataDir,
  };
  const appClock = createClock(config, { retryMs: 20 });
  closing.push(() => appClock.close());
  await appClock.ready();
  const store = new Store(join(dataDir, 'items.db'));
  closing.push(() => store.close());
  const skip = (to: number) => seen(to, () => clock.skip(to));
  const pass = (to: number) =>
    seen(to, () => {
      clock.mode = 'live';
      clock.tick(to);
    });
  const seen = async (to: number, move: () => void) => {
    move();
    for (let i = 0; appClock.now() !== to; i++) {
      if (i > 200) throw new Error('the app never saw the time');
      await new Promise((r) => setTimeout(r, 5));
    }
  };
  return { world, clock, door, config, appClock, store, skip, pass, base };
}

type Asked = Parameters<NonNullable<AppOptions['chat']>>[0];
const calls = (name: string, args: unknown): Turn => ({
  role: 'assistant',
  content: null,
  tool_calls: [
    {
      id: `call-${name}`,
      function: { name, arguments: JSON.stringify(args) },
    },
  ],
});

export async function agent({ messages }: Asked): Promise<Turn> {
  const system = String(messages[0]?.content ?? '');
  if (system.includes('has been cancelled'))
    return calls('status', { cancelled: false, mail_id: null, quote: null });
  const last = messages.at(-1)!;
  const payee =
    /^Payee on the bank statement: (.*)$/m.exec(
      String(messages[1]?.content ?? ''),
    )?.[1] ?? '';
  const looked = messages.filter((m) => m.role === 'tool').length;
  if (looked === 0) return calls('search_mail', { query: payee });
  const [, id, from, subject] =
    /^id (\S+) \| \S+ \| (.*?) \| (.*)$/m.exec(String(last.content)) ?? [];
  const theirs =
    from !== undefined &&
    payee
      .toLowerCase()
      .split(' ')
      .every((word) => from.toLowerCase().includes(word));
  const regular = /^Why it was picked: paid about every/m.test(
    String(messages[1]?.content ?? ''),
  );
  if (!theirs && !regular)
    return calls('verdict', {
      recurring: false,
      what: 'shopping',
      every: null,
      amount: null,
      status: 'unknown',
      evidence: [],
      reason: '',
      company_mail: null,
    });
  return calls('verdict', {
    recurring: true,
    what: payee,
    every: /about a year/.test(String(messages[1]?.content ?? ''))
      ? 'year'
      : null,
    amount: null,
    status: 'active',
    evidence: theirs && id ? [{ mail_id: id, quote: subject }] : [],
    reason: '',
    company_mail: theirs ? from : null,
  });
}
