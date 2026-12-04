import { afterEach, expect, test } from 'vitest';
import { Clock } from '../src/clock.ts';
import { buildServer } from '../src/server.ts';
import { sydney } from '../src/time.ts';
import { World } from '../src/world.ts';
import { later, mail, START, seed } from './helpers.ts';

const HOUR = 3600_000;

class Host {
  t = 0;
  #waiting: { at: number; go: () => void }[] = [];
  now() {
    return this.t;
  }
  delay(ms: number) {
    return new Promise<void>((go) =>
      this.#waiting.push({ at: this.t + ms, go }),
    );
  }
  async pass(ms: number) {
    const end = this.t + ms;
    await settle();
    for (;;) {
      const next = this.#waiting
        .filter((w) => w.at <= end)
        .sort((a, b) => a.at - b.at)[0];
      if (!next) break;
      this.#waiting.splice(this.#waiting.indexOf(next), 1);
      this.t = next.at;
      next.go();
      await settle();
    }
    this.t = end;
  }
}
async function settle() {
  for (let i = 0; i < 20; i++) await Promise.resolve();
}
function at(...hours: number[]) {
  return hours.map((h, i) =>
    later(`e${i}`, START + h * HOUR, {
      kind: 'mail',
      mail: mail(`m${i}`, START + h * HOUR),
    }),
  );
}
function make(scheduled = at()) {
  const host = new Host();
  const world = new World(seed({ scheduled }));
  const clock = new Clock(world, host);
  return { host, world, clock };
}
const open: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  for (const close of open.splice(0)) await close();
});

test('live adds one second per host second', async () => {
  const { host, clock } = make();
  clock.live();
  await host.pass(5_000);
  expect(clock.now()).toBe(START + 5_000);
});

test('paused stands still', async () => {
  const { host, clock } = make();
  clock.live();
  await host.pass(2_000);
  clock.pause();
  await host.pass(60_000);
  expect(clock.now()).toBe(START + 2_000);
});

test('play steps to the next event or midnight, whichever is first', async () => {
  const { host, clock } = make(at(2, 30));
  const seen: number[] = [];
  clock.on((s) => seen.push((s.now - START) / HOUR));
  clock.play();
  await host.pass(10_000);
  expect([...new Set(seen)].slice(0, 5)).toEqual([0, 2, 24, 30, 48]);
});

test('a quiet day in play takes one and a half seconds', async () => {
  const { host, clock } = make();
  clock.play();
  await host.pass(1_400);
  expect(clock.now()).toBe(START + 24 * HOUR);
  await host.pass(200);
  expect(clock.now()).toBe(START + 48 * HOUR);
});

test('play waits until the client has caught up', async () => {
  const { host, clock } = make(at(1, 2));
  clock.attach('app');
  clock.play();
  await host.pass(30_000);
  expect(clock.now()).toBe(START + HOUR);
  clock.caughtUp(START + HOUR - 1, 0);
  await host.pass(5_000);
  expect(clock.now()).toBe(START + HOUR);
  clock.caughtUp(START + HOUR, 0);
  await host.pass(5_000);
  expect(clock.now()).toBe(START + 2 * HOUR);
});

test('a client that leaves stops holding play back', async () => {
  const { host, clock } = make(at(1, 2));
  const leave = clock.attach('app');
  clock.play();
  await host.pass(5_000);
  leave();
  await host.pass(300);
  expect(clock.now()).toBeGreaterThanOrEqual(START + 2 * HOUR);
});

test('after 60 seconds without an answer play pauses and says why', async () => {
  const { host, clock } = make(at(1, 2));
  clock.attach('app');
  clock.play();
  await host.pass(59_000);
  expect(clock.mode).toBe('play');
  await host.pass(3_000);
  expect([clock.mode, clock.state().note, clock.now()]).toEqual([
    'paused',
    'The app is still working',
    START + HOUR,
  ]);
});

test('an answer from before a reset is ignored', async () => {
  const { host, world, clock } = make(at(1, 2));
  world.epoch = 3;
  clock.attach('app');
  clock.play();
  await host.pass(1_000);
  clock.caughtUp(START + HOUR, 2);
  await host.pass(5_000);
  expect(clock.now()).toBe(START + HOUR);
});

const momentAt = (h: number) => [
  later(
    'big',
    START + h * HOUR,
    { kind: 'mail', mail: mail('big', START + h * HOUR) },
    true,
  ),
  ...at(h + 1),
];

test('play stops at a moment once the client has caught up', async () => {
  const { host, clock } = make(momentAt(1));
  clock.attach('app');
  clock.play();
  await host.pass(1_000);
  expect(clock.mode).toBe('play');
  clock.caughtUp(START + HOUR, 0);
  await host.pass(1_000);
  expect([clock.mode, clock.state().note]).toEqual(['paused', 'big']);
});

test('play carries on past moments when asked', async () => {
  const { host, clock } = make(momentAt(1));
  clock.stopAtMoments = false;
  clock.play();
  await host.pass(1_000);
  expect(clock.now()).toBeGreaterThan(START + HOUR);
});

test('skip releases everything up to the target in one go', () => {
  const { world, clock } = make(at(1, 2, 3));
  let changes = 0;
  clock.on(() => changes++);
  clock.skip(START + 2 * HOUR);
  expect([changes, world.mails().length]).toEqual([1, 2]);
});

test('skipping to the past is refused and nothing changes', () => {
  const { clock } = make(at(1));
  clock.skip(START + HOUR);
  expect(() => clock.skip(START)).toThrow('time cannot run backwards');
  expect([clock.now(), clock.mode]).toEqual([START + HOUR, 'paused']);
});

test('next event jumps to it and pauses', () => {
  const { clock } = make(at(5, 6));
  clock.nextEvent();
  expect([clock.now(), clock.mode]).toEqual([START + 5 * HOUR, 'paused']);
});

test('next event passes over everyday mail and payments', () => {
  const { clock, world } = make([
    later('bg:1', START + HOUR, {
      kind: 'mail',
      mail: mail('noise', START + HOUR),
    }),
    ...at(5),
  ]);
  clock.nextEvent();
  expect([clock.now(), world.mails().length]).toEqual([START + 5 * HOUR, 2]);
});

test('over HTTP: read, command, stream and caught-up', async () => {
  const { world, clock } = make(at(1));
  const app = buildServer({ world: () => world, clock, stories: [] });
  open.push(() => app.close());
  const base = await app.listen({ port: 0, host: '127.0.0.1' });
  const stream = await fetch(`${base}/clock/stream`);
  const reader = stream.body!.getReader();
  const first = new TextDecoder().decode((await reader.read()).value);
  expect(JSON.parse(first.replace(/^data: /, ''))).toEqual({
    now: START,
    mode: 'paused',
    epoch: 0,
    note: null,
    folder: null,
  });
  expect(clock.attached).toBe(1);
  const post = (path: string, body: object) =>
    fetch(`${base}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  expect(
    (
      await post('/clock/command', {
        command: 'skip',
        to: sydney('2026-02-03'),
      })
    ).status,
  ).toBe(200);
  expect(
    (await post('/clock/command', { command: 'skip', to: START })).status,
  ).toBe(400);
  expect((await post('/clock/command', { command: 'explode' })).status).toBe(
    400,
  );
  expect(
    (await post('/clock/caught-up', { now: sydney('2026-02-03'), epoch: 0 }))
      .status,
  ).toBe(200);
  expect(await (await fetch(`${base}/clock`)).json()).toMatchObject({
    now: sydney('2026-02-03'),
  });
  expect(clock.lastCaughtUp).toBe(sydney('2026-02-03'));
  await reader.cancel();
  await expect.poll(() => clock.attached).toBe(0);
});
