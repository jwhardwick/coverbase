import { createServer } from 'node:http';
import { afterEach, expect, test } from 'vitest';
import type { Mailbox } from '../src/gmail.ts';
import { buildBridge } from '../src/server.ts';
import { headOf } from '../src/translate.ts';

const closing: (() => unknown)[] = [];
afterEach(async () => {
  for (const c of closing.splice(0)) await c();
});

const mailbox: Mailbox = {
  profile: async () => ({
    emailAddress: 'sam@home.example',
    historyId: '9-40',
  }),
  search: async () => ({
    messages: [{ id: '40', threadId: '77' }],
    nextPageToken: '40',
  }),
  history: async (marker) =>
    marker === '9-40' ? { added: [], historyId: '9-40' } : null,
  message: async () => null,
  head: async (id) =>
    id === '40'
      ? headOf(
          40,
          '77',
          1,
          {
            subject: 'Your bill',
            from: [{ name: 'Kettle', address: 'b@kettle.example' }],
          },
          'List-Unsubscribe: <https://kettle.example/u>,\r\n <mailto:u@kettle.example>\r\n\r\n',
        )
      : null,
};

async function bridge() {
  const seen: { url?: string; authorization?: string; body: string }[] = [];
  const up = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => {
      body += c;
    });
    req.on('end', () => {
      seen.push({
        url: req.url,
        authorization: req.headers.authorization,
        body,
      });
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        req.url?.endsWith('/chat/completions')
          ? JSON.stringify({
              choices: [{ message: { content: '{"keep":[1]}' } }],
            })
          : JSON.stringify({
              data: [],
              links: {
                prev: null,
                next: `http://127.0.0.1:${port}/api/v1/transactions?page%5Bafter%5D=z`,
              },
            }),
      );
    });
  });
  await new Promise<void>((r) => up.listen(0, '127.0.0.1', r));
  const port = (up.address() as { port: number }).port;
  closing.push(() => new Promise((r) => up.close(r)));
  const app = buildBridge({
    mail: mailbox,
    upToken: 'up:yeah:invented',
    up: `http://127.0.0.1:${port}/api/v1`,
    model: {
      key: 'sk-or-invented',
      upstream: `http://127.0.0.1:${port}/router`,
    },
  });
  closing.push(() => app.close());
  return { base: await app.listen({ port: 0, host: '127.0.0.1' }), seen };
}

test('bank requests reach Up with the token, and the next page comes back through the bridge', async () => {
  const { base, seen } = await bridge();
  const body = (await (
    await fetch(`${base}/bank/transactions?page%5Bsize%5D=100`)
  ).json()) as { links: { next: string } };
  expect(seen).toEqual([
    {
      url: '/api/v1/transactions?page%5Bsize%5D=100',
      authorization: 'Bearer up:yeah:invented',
      body: '',
    },
  ]);
  expect(body.links.next).toBe(`${base}/bank/transactions?page%5Bafter%5D=z`);
  expect(
    (await fetch(`${base}/bank/transactions`, { method: 'POST' })).status,
  ).toBe(405);
});

test('sending is refused', async () => {
  const { base } = await bridge();
  const r = await fetch(`${base}/mail/messages/send`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      clientId: 'c',
      to: 'x@y.example',
      subject: 's',
      text: 't',
    }),
  });
  expect(r.status).toBe(403);
});

test('mail routes answer like the simulated inbox', async () => {
  const { base } = await bridge();
  expect(await (await fetch(`${base}/mail/profile`)).json()).toEqual({
    emailAddress: 'sam@home.example',
    historyId: '9-40',
  });
  expect(
    await (
      await fetch(`${base}/mail/messages?q=after%3A2026%2F09%2F01`)
    ).json(),
  ).toEqual({ messages: [{ id: '40', threadId: '77' }], nextPageToken: '40' });
  expect((await fetch(`${base}/mail/messages/40`)).status).toBe(404);
  const head = await fetch(`${base}/mail/messages/40?format=metadata`);
  expect(await head.json()).toMatchObject({
    id: '40',
    threadId: '77',
    payload: {
      headers: {
        From: 'Kettle <b@kettle.example>',
        Subject: 'Your bill',
        'List-Unsubscribe':
          '<https://kettle.example/u>, <mailto:u@kettle.example>',
      },
      text: null,
    },
  });
  expect((await fetch(`${base}/mail/messages/41?format=metadata`)).status).toBe(
    404,
  );
  expect((await fetch(`${base}/mail/history?startHistoryId=8-12`)).status).toBe(
    404,
  );
  expect((await fetch(`${base}/mail/history?startHistoryId=9-40`)).status).toBe(
    200,
  );
});

test('model calls go to the same model on OpenRouter, with the bridge key and no data kept', async () => {
  const { base, seen } = await bridge();
  const r = await fetch(`${base}/model/chat/completions`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: 'Bearer held by the bridge',
    },
    body: JSON.stringify({
      model: 'basecompute/qwen3.5-9b',
      messages: [{ role: 'user', content: 'hi' }],
      temperature: 0,
      reasoning_effort: 'none',
    }),
  });
  expect(await r.json()).toEqual({
    choices: [{ message: { content: '{"keep":[1]}' } }],
  });
  expect(seen[0]).toMatchObject({
    url: '/router/chat/completions',
    authorization: 'Bearer sk-or-invented',
  });
  expect(JSON.parse(seen[0]!.body)).toEqual({
    model: 'qwen/qwen3.5-9b',
    messages: [{ role: 'user', content: 'hi' }],
    temperature: 0,
    reasoning: { effort: 'none' },
    provider: { zdr: true, data_collection: 'deny', require_parameters: true },
  });
});
