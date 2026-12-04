import { createServer, type Server } from 'node:http';
import { afterEach, expect, test, vi } from 'vitest';
import { buildModelProxy } from '../src/modelProxy.ts';
import { World } from '../src/world.ts';
import { seed } from './helpers.ts';

const closing: (() => unknown)[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  for (const c of closing.splice(0)) await c();
});

async function up(slowMs = 60) {
  const got: {
    url?: string;
    authorization?: string;
    host?: string;
    body: string;
  }[] = [];
  const upstream: Server = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => {
      body += c;
    });
    req.on('end', () => {
      got.push({
        url: req.url,
        authorization: req.headers.authorization,
        host: req.headers.host,
        body,
      });
      res.writeHead(201, { 'content-type': 'text/event-stream' });
      res.write('data: one\n\n');
      setTimeout(() => res.end('data: two\n\n'), 20);
    });
  });
  await new Promise<void>((r) => upstream.listen(0, '127.0.0.1', r));
  closing.push(
    () =>
      new Promise((r) => {
        upstream.closeAllConnections();
        upstream.close(r);
      }),
  );
  const world = new World(seed());
  const proxy = buildModelProxy({
    world: () => world,
    upstream: `http://127.0.0.1:${(upstream.address() as { port: number }).port}/e/v1`,
    slowMs,
  });
  closing.push(() => proxy.close());
  const base = await proxy.listen({ port: 0, host: '127.0.0.1' });
  const call = () =>
    fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: {
        authorization: 'Bearer sekret',
        'content-type': 'application/json',
      },
      body: '{"a":1}',
    });
  const fault = (name: string, on: boolean) =>
    world.apply({ type: 'fault', at: world.now, name, on });
  return { got, call, fault, base };
}

test('requests and answers pass through, with the key, and streams stay streams', async () => {
  const { got, call } = await up();
  const r = await call();
  expect([r.status, await r.text()]).toEqual([
    201,
    'data: one\n\ndata: two\n\n',
  ]);
  expect(got).toEqual([
    expect.objectContaining({
      url: '/e/v1/chat/completions',
      authorization: 'Bearer sekret',
      body: '{"a":1}',
    }),
  ]);
  expect(got[0]!.host).not.toContain(':48');
});

test('modelDown answers 503 and reaches nothing', async () => {
  const { got, call, fault } = await up();
  fault('modelDown', true);
  expect([(await call()).status, got]).toEqual([503, []]);
  fault('modelDown', false);
  expect((await call()).status).toBe(201);
});

test('modelSlow waits first', async () => {
  const { call, fault } = await up(120);
  fault('modelSlow', true);
  const began = performance.now();
  await call();
  expect(performance.now() - began).toBeGreaterThan(110);
});

test('the key is never written out, even on failure', async () => {
  const said: unknown[] = [];
  for (const m of ['log', 'error', 'warn', 'info'] as const)
    vi.spyOn(console, m).mockImplementation((...a) => {
      said.push(a);
    });
  const out = vi.spyOn(process.stdout, 'write').mockImplementation((s) => {
    said.push(s);
    return true;
  });
  const err = vi.spyOn(process.stderr, 'write').mockImplementation((s) => {
    said.push(s);
    return true;
  });
  const { call, base } = await up();
  await call();
  const world = new World(seed());
  const broken = buildModelProxy({
    world: () => world,
    upstream: 'http://127.0.0.1:9',
    slowMs: 0,
  });
  closing.push(() => broken.close());
  const b = await broken.listen({ port: 0, host: '127.0.0.1' });
  const r = await fetch(`${b}/models`, {
    headers: { authorization: 'Bearer sekret' },
  });
  out.mockRestore();
  err.mockRestore();
  expect([r.status, await r.text()]).toEqual([
    502,
    expect.not.stringContaining('sekret'),
  ]);
  expect(JSON.stringify(said)).not.toContain('sekret');
  expect(base).toBeTruthy();
});

test('a page on another site cannot use it', async () => {
  const { base, got } = await up();
  expect(
    (
      await fetch(`${base}/models`, {
        headers: { origin: 'https://evil.example' },
      })
    ).status,
  ).toBe(403);
  expect(got).toEqual([]);
});
