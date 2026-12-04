import { afterEach, expect, test } from 'vitest';
import { Clock } from '../../simulator/src/clock.ts';
import { buildServer } from '../../simulator/src/server.ts';
import { World } from '../../simulator/src/world.ts';
import { START, seed } from '../../simulator/test/helpers.ts';
import { type AppClock, createClock } from '../src/core/clock.ts';
import type { Config } from '../src/core/config.ts';

const HOUR = 3600_000;
const closing: (() => unknown)[] = [];
afterEach(async () => {
  for (const c of closing.splice(0).reverse()) await c();
});

const config = (clockUrl: string | null): Config => ({
  mailUrl: '',
  bankUrl: '',
  clockUrl,
  linkMapUrl: null,
  documentsDir: '',
  modelUrl: '',
  apiKey: '',
  dataDir: '',
});
function clockFor(url: string | null): AppClock {
  const c = createClock(config(url), { retryMs: 20 });
  closing.push(() => c.close());
  return c;
}
async function server(port = 0) {
  const world = new World(seed());
  const clock = new Clock(world);
  const app = buildServer({ world: () => world, clock, stories: [] });
  await app.listen({ port, host: '127.0.0.1' });
  closing.push(() => app.close());
  return {
    world,
    clock,
    app,
    port: (app.server.address() as import('node:net').AddressInfo).port,
  };
}
const url = (port: number) => `http://127.0.0.1:${port}/clock`;

test('with no clock address it uses system time', async () => {
  const c = clockFor(null);
  await c.ready();
  expect(Math.abs(c.now() - Date.now())).toBeLessThan(1_000);
  expect(c.reachable()).toBe(true);
});

test('with a clock address and no server it waits, and never uses system time', async () => {
  const c = clockFor(url(9));
  let ready = false;
  void c.ready().then(() => {
    ready = true;
  });
  await new Promise((r) => setTimeout(r, 100));
  expect([ready, c.reachable()]).toEqual([false, false]);
  expect(() => c.now()).toThrow('no time yet');
});

test('it connects when the server appears later', async () => {
  const s = await server();
  const { port } = s;
  await s.app.close();
  const c = clockFor(url(port));
  await new Promise((r) => setTimeout(r, 60));
  expect(c.reachable()).toBe(false);
  await server(port);
  await c.ready();
  expect([c.now(), c.reachable()]).toEqual([START, true]);
});

test('after losing contact it holds the last known time, then recovers', async () => {
  const s = await server();
  const c = clockFor(url(s.port));
  await c.ready();
  s.clock.skip(START + HOUR);
  await expect.poll(() => c.now()).toBe(START + HOUR);
  await s.app.close();
  await expect.poll(() => c.reachable()).toBe(false);
  expect(c.now()).toBe(START + HOUR);
  const again = await server(s.port);
  again.clock.skip(START + 2 * HOUR);
  await expect.poll(() => c.now()).toBe(START + 2 * HOUR);
  expect(c.reachable()).toBe(true);
});

test('a change of more than a minute fires onJump once', async () => {
  const s = await server();
  const c = clockFor(url(s.port));
  await c.ready();
  const jumps: number[][] = [];
  c.onJump((from, to) => jumps.push([from, to]));
  s.clock.mode = 'live';
  s.clock.tick(START + 60_000);
  s.clock.tick(START + 60_000 + 61_000);
  await expect.poll(() => jumps).toEqual([[START + 60_000, START + 121_000]]);
});

test('every() runs in app time, and once after a jump', async () => {
  const s = await server();
  const c = clockFor(url(s.port));
  await c.ready();
  let runs = 0;
  c.every(120_000, () => runs++);
  s.clock.mode = 'live';
  for (const sec of [50, 100, 119]) s.clock.tick(START + sec * 1000);
  await expect.poll(() => c.now()).toBe(START + 119_000);
  expect(runs).toBe(0);
  s.clock.tick(START + 121_000);
  await expect.poll(() => runs).toBe(1);
  s.clock.skip(START + 24 * HOUR);
  await expect.poll(() => c.now()).toBe(START + 24 * HOUR);
  expect(runs).toBe(2);
});

test('a small step while time is being stepped is a wake-up too', async () => {
  const s = await server();
  const c = clockFor(url(s.port));
  await c.ready();
  let jumps = 0;
  c.onJump(() => jumps++);
  s.clock.skip(START + 5_000);
  await expect.poll(() => jumps).toBe(1);
});

test('a new epoch moves generation on', async () => {
  const s = await server();
  const c = clockFor(url(s.port));
  await c.ready();
  const before = c.generation();
  s.world.epoch = 1;
  s.clock.skip(START + 1);
  await expect.poll(() => c.generation()).toBe(before + 1);
});

test('reportCaughtUp reaches the server with the epoch it belongs to', async () => {
  const s = await server();
  const c = clockFor(url(s.port));
  await c.ready();
  await c.reportCaughtUp(START);
  expect(s.clock.lastCaughtUp).toBe(START);
});

test('reportCaughtUp does not fail when the server is gone', async () => {
  const s = await server();
  const c = clockFor(url(s.port));
  await c.ready();
  await s.app.close();
  await expect(c.reportCaughtUp(START)).resolves.toBeUndefined();
});
