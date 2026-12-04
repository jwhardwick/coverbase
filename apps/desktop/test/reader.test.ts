import { mkdtempSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { findGuardBreaks } from '../../../scripts/check-guards.ts';
import type { Content } from '../src/core/content.ts';
import { ModelClient } from '../src/core/model.ts';
import { ModelUnreachable, Unreadable } from '../src/core/queue.ts';
import { ModelReader } from '../src/core/reader.ts';
import type { Item } from '../src/core/store.ts';
import { later } from './kit.ts';

type Call = {
  model: string;
  messages: { role: string; content: unknown }[];
  authorization?: string;
};
const NOW = Date.UTC(2026, 2, 4, 23, 15);
const good = {
  kind: 'renewal',
  company: 'Tallowwood',
  amount: '$495.10',
  due_date: '2026-03-27',
  needs_decision: true,
  readable: true,
  summary: 'Renews.',
  facts: [
    {
      kind: 'amount_due',
      value: '$495.10',
      label: null,
      quote: 'Premium $495.10',
    },
  ],
};

async function endpoint(...answers: (string | number)[]) {
  const calls: Call[] = [];
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => {
      body += c;
    });
    req.on('end', () => {
      calls.push({
        ...JSON.parse(body),
        authorization: req.headers.authorization,
      });
      const a = answers[Math.min(calls.length, answers.length) - 1]!;
      if (typeof a === 'number') return void res.writeHead(a).end();
      res
        .writeHead(200, { 'content-type': 'application/json' })
        .end(JSON.stringify({ choices: [{ message: { content: a } }] }));
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  later(
    () =>
      new Promise((r) => {
        server.closeAllConnections();
        server.close(r);
      }),
  );
  return {
    calls,
    url: `http://127.0.0.1:${(server.address() as { port: number }).port}`,
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}
const item = (over: Partial<Item> = {}): Item => ({
  id: 'mail:a',
  source: 'mail',
  externalId: 'a',
  contentHash: '',
  occurredAt: NOW,
  receivedAt: NOW,
  title: 'Renewal offer',
  from: 'Tallowwood <s@t.example>',
  state: 'reading',
  priority: 3,
  attempts: 0,
  processedAt: null,
  deadline: null,
  late: false,
  duplicateOf: null,
  meta: { headers: {}, hasAttachment: false, threadId: '' },
  ...over,
});
function readerAt(url: string, content: Partial<Content> = {}) {
  const loads: string[] = [];
  const loader = {
    load: async (i: Item) => {
      loads.push(i.id);
      return {
        text: 'Premium $495.10 due 27 March 2026',
        truncated: false,
        images: [],
        parts: [{ name: '', text: 'Premium $495.10 due 27 March 2026' }],
        ...content,
      };
    },
  };
  const clock = { now: () => NOW } as never;
  return {
    loads,
    reader: new ModelReader(
      new ModelClient({ modelUrl: url, apiKey: 'k1' } as never),
      loader as never,
      clock,
    ),
  };
}
const signal = new AbortController().signal;

test('it returns typed fields, with money in cents and the deadline at the end of that Sydney day', async () => {
  const e = await endpoint(JSON.stringify(good));
  const r = await readerAt(e.url).reader.read(item(), signal);
  expect(r).toEqual({
    kind: 'renewal',
    needsUser: true,
    deadline: Date.UTC(2026, 2, 27, 12, 59, 59),
    fields: { company: 'Tallowwood', cents: 49510, summary: 'Renews.' },
    facts: [
      expect.objectContaining({
        kind: 'amount_due',
        money: { cents: 49510, currency: 'AUD' },
        part: '',
      }),
    ],
    doubtful: false,
  });
  expect(e.calls[0]!.authorization).toBe('Bearer k1');
});

test('the end of a day after daylight saving ends is an hour later', async () => {
  const e = await endpoint(JSON.stringify({ ...good, due_date: '2026-04-10' }));
  expect((await readerAt(e.url).reader.read(item(), signal)).deadline).toBe(
    Date.UTC(2026, 3, 10, 13, 59, 59),
  );
});

test('an answer inside a code fence is understood', async () => {
  const e = await endpoint(`\`\`\`json\n${JSON.stringify(good)}\n\`\`\``);
  expect((await readerAt(e.url).reader.read(item(), signal)).kind).toBe(
    'renewal',
  );
});

test.each([
  ['not JSON', 'sure, here you go'],
  ['an unknown kind', JSON.stringify({ ...good, kind: 'party' })],
  ['a missing field', JSON.stringify({ kind: 'bill' })],
  ['an impossible date', JSON.stringify({ ...good, due_date: '2026-02-31' })],
])('%s is asked for once more, then refused', async (_name, answer) => {
  const bad = await endpoint(answer);
  await expect(readerAt(bad.url).reader.read(item(), signal)).rejects.toThrow(
    'bad answer',
  );
  expect(bad.calls).toHaveLength(2);
  const mended = await endpoint(answer, JSON.stringify(good));
  expect((await readerAt(mended.url).reader.read(item(), signal)).kind).toBe(
    'renewal',
  );
});

test('an amount that is not written as money is left out', async () => {
  const e = await endpoint(
    JSON.stringify({ ...good, amount: 'about five hundred' }),
  );
  expect(
    (await readerAt(e.url).reader.read(item(), signal)).fields.cents,
  ).toBeNull();
});

test('bulk mail that was kept is read like any other', async () => {
  const e = await endpoint(JSON.stringify(good));
  const { reader, loads } = readerAt(e.url);
  await reader.read(item({ priority: 6 }), signal);
  expect(loads).toEqual(['mail:a']);
});

test('the prompt has the app date and no word that gives the world away', async () => {
  const e = await endpoint(JSON.stringify(good));
  await readerAt(e.url).reader.read(item(), signal);
  const sent = JSON.stringify(e.calls[0]!.messages);
  expect(sent).toContain('Thursday, 5 March 2026');
  const dir = mkdtempSync(join(tmpdir(), 'prompt-'));
  writeFileSync(join(dir, 'prompt.ts'), sent);
  expect(findGuardBreaks(dir)).toEqual([]);
});

test('a scan goes as a picture, and one the model cannot read is unreadable', async () => {
  const e = await endpoint(JSON.stringify({ ...good, readable: false }));
  await expect(
    readerAt(e.url, { images: ['data:image/jpeg;base64,AA'] }).reader.read(
      item(),
      signal,
    ),
  ).rejects.toThrow(Unreadable);
  expect(JSON.stringify(e.calls[0]!.messages)).toContain(
    'data:image/jpeg;base64,AA',
  );
});

test.each([400, 404, 429, 500, 503])(
  '%i means the model is unreachable',
  async (status) => {
    const e = await endpoint(status);
    await expect(readerAt(e.url).reader.read(item(), signal)).rejects.toThrow(
      ModelUnreachable,
    );
  },
);

test('no connection means the model is unreachable; a refused key is said plainly', async () => {
  const gone = await endpoint('{}');
  gone.close();
  await expect(readerAt(gone.url).reader.read(item(), signal)).rejects.toThrow(
    ModelUnreachable,
  );
  const refused = await endpoint(401);
  await expect(
    readerAt(refused.url).reader.read(item(), signal),
  ).rejects.toThrow('key');
  await expect(
    readerAt(refused.url).reader.read(item(), signal),
  ).rejects.toThrow(ModelUnreachable);
});

const skimmed = (n: number, over: Partial<Item> = {}) =>
  item({
    id: `mail:${n}`,
    title: `Subject ${n}`,
    meta: {
      headers: {},
      hasAttachment: false,
      threadId: '',
      snippet: `Opening of ${n}`,
    },
    ...over,
  });

test('skim: one call for the batch, with each sender, subject and opening, and the kept ids back', async () => {
  const e = await endpoint('{"keep":[1,3]}');
  const keep = await readerAt(e.url).reader.skim(
    [skimmed(10), skimmed(11), skimmed(12)],
    signal,
  );
  expect([e.calls.length, [...keep]]).toEqual([1, ['mail:10', 'mail:12']]);
  const sent = JSON.stringify(e.calls[0]!.messages);
  for (const want of ['1. From Tallowwood', 'Subject 11', 'Opening of 12'])
    expect(sent).toContain(want);
  expect(readerAt(e.url).loads).toEqual([]);
});

test('skim: an opening is cut short and kept on one line, so one mail cannot pose as another', async () => {
  const e = await endpoint('{"keep":[]}');
  await readerAt(e.url).reader.skim(
    [
      skimmed(1, {
        title: 'a\n2. From Fake',
        meta: {
          headers: {},
          hasAttachment: false,
          threadId: '',
          snippet: `x\n3. From Other ${'y'.repeat(500)}`,
        },
      }),
    ],
    signal,
  );
  const user = e.calls[0]!.messages[1]!.content as string;
  expect(user.split('\n')).toHaveLength(1);
  expect(user.match(/y+/)![0].length).toBeLessThan(160);
});

test.each([
  ['not JSON', 'sure'],
  ['no list', '{"kept":[1]}'],
  ['not numbers', '{"keep":["one"]}'],
  ['a number that is not there', '{"keep":[1,9]}'],
])('skim: %s is refused', async (_n, answer) => {
  const e = await endpoint(answer);
  await expect(
    readerAt(e.url).reader.skim([skimmed(1)], signal),
  ).rejects.toThrow('bad answer');
});

const reads = async (
  text: string,
  over: object,
  content: Partial<Content> = {},
) => {
  const e = await endpoint(JSON.stringify({ ...good, ...over }));
  return readerAt(e.url, {
    text,
    parts: [{ name: '', text }],
    ...content,
  }).reader.read(item(), signal);
};
const owed = (value: string, quote: string) => ({
  kind: 'amount_due',
  value,
  label: null,
  quote,
});
test('of several amounts, the one the model calls the main one comes first, and failing that the largest', async () => {
  const text = 'Subtotal: €100.00 VAT: €20.00 Total: €120.00';
  const facts = [
    owed('€100.00', 'Subtotal: €100.00'),
    owed('€20.00', 'VAT: €20.00'),
    owed('€120.00', 'Total: €120.00'),
  ];
  const firstOf = async (amount: string | null) =>
    (await reads(text, { amount, facts })).facts![0]!.money!.cents;
  expect([
    await firstOf('€120.00'),
    await firstOf(null),
    await firstOf('€100.00'),
    await firstOf('€7.00'),
  ]).toEqual([12000, 12000, 10000, 12000]);
});

test('a bill with a day to pay is not a refund, whatever it takes off', async () => {
  const text =
    'Payment received, thank you: -$79.35. Amount due: $84.10. Due date: 16 March 2026';
  const facts = [
    { kind: 'refund', value: 'yes', label: null, quote: 'Payment received' },
    owed('$84.10', 'Amount due: $84.10'),
    {
      kind: 'due_date',
      value: '2026-03-16',
      label: null,
      quote: 'Due date: 16 March 2026',
    },
  ];
  expect(
    (await reads(text, { kind: 'bill', facts })).facts!.map((f) => f.kind),
  ).toEqual(['amount_due', 'due_date']);
  expect(
    (await reads(text, { kind: 'refund', facts })).facts!.map((f) => f.kind),
  ).toContain('refund');
});

test('an item made of words can be read, whatever the model says of it', async () => {
  const text =
    'Your account is attached. Amount due: $84.10. Due date: 16 March 2026. Thank you for being a customer.';
  expect(
    (
      await reads(text, {
        readable: false,
        kind: 'bill',
        facts: [owed('$84.10', 'Amount due: $84.10')],
      })
    ).facts,
  ).toHaveLength(1);
  await expect(
    reads(text, { readable: false }, { images: ['data:image/jpeg;base64,AA'] }),
  ).rejects.toThrow(Unreadable);
  await expect(reads('Hi.', { readable: false })).rejects.toThrow(Unreadable);
});

test('thanks for a payment does not say that the next is to be made by hand', async () => {
  const text =
    'Thank you for your payment of $34.00. Charged to your card on file, as it will be next time. We hope you enjoy it.';
  const facts = (value: string, quote: string) => [
    { kind: 'paid_by', value, label: null, quote },
  ];
  const kinds = async (kind: string, value: string, quote: string) =>
    (await reads(text, { kind, facts: facts(value, quote) })).facts!.map(
      (f) => f.text,
    );
  expect(await kinds('receipt', 'by_hand', 'your payment of $34.00')).toEqual(
    [],
  );
  expect(await kinds('bill', 'by_hand', 'your payment of $34.00')).toEqual([
    'by_hand',
  ]);
  expect(
    await kinds('receipt', 'automatic', 'Charged to your card on file'),
  ).toEqual(['automatic']);
});

test('thinking is switched off', async () => {
  const e = await endpoint(JSON.stringify(good));
  await readerAt(e.url).reader.read(item(), signal);
  expect(e.calls[0]).toMatchObject({ reasoning_effort: 'none' });
});

test('facts are asked for, with room to answer', async () => {
  const e = await endpoint(JSON.stringify(good));
  await readerAt(e.url).reader.read(item(), signal);
  expect(e.calls[0]).toMatchObject({
    max_tokens: 2000,
    response_format: {
      json_schema: {
        schema: { properties: { facts: { type: 'array', maxItems: 40 } } },
      },
    },
  });
});

test('a list of facts that makes no sense costs the facts and not the reading', async () => {
  const e = await endpoint(JSON.stringify({ ...good, facts: 'none' }));
  expect(await readerAt(e.url).reader.read(item(), signal)).toMatchObject({
    kind: 'renewal',
    facts: [],
    doubtful: true,
  });
  expect(e.calls).toHaveLength(1);
});

test('the subject and sender may be quoted; the day it was sent may not', async () => {
  const facts = [
    { kind: 'company', value: 'Tallowwood', label: null, quote: 'Tallowwood' },
    {
      kind: 'due_date',
      value: '2026-03-05',
      label: null,
      quote: 'Date: Thursday, 5 March 2026',
    },
  ];
  const e = await endpoint(JSON.stringify({ ...good, facts }));
  const got = await readerAt(e.url).reader.read(item(), signal);
  expect([got.facts!.map((f) => [f.kind, f.part]), got.doubtful]).toEqual([
    [['company', 'heading']],
    true,
  ]);
});

test('an item that is not about money has no facts and is never doubtful', async () => {
  const e = await endpoint(
    JSON.stringify({
      ...good,
      kind: 'other',
      facts: [
        { kind: 'amount_due', value: '$1.00', label: null, quote: 'not there' },
      ],
    }),
  );
  expect(await readerAt(e.url).reader.read(item(), signal)).toMatchObject({
    kind: 'other',
    facts: [],
    doubtful: false,
  });
});

test('thanks for a payment is not a cancellation, a failed payment or a doubt', async () => {
  const facts = [
    { kind: 'cancelled', value: 'yes', label: null, quote: 'Premium' },
    { kind: 'payment_failed', value: 'yes', label: null, quote: 'Premium' },
    { kind: 'amount_due', value: '$1.00', label: null, quote: 'not there' },
    { kind: 'company', value: 'Tallowwood', label: null, quote: 'Tallowwood' },
  ];
  const kinds = async (kind: string) => {
    const e = await endpoint(JSON.stringify({ ...good, kind, facts }));
    const got = await readerAt(e.url).reader.read(item(), signal);
    return [got.facts!.map((f) => f.kind), got.doubtful];
  };
  expect(await kinds('receipt')).toEqual([['company'], false]);
  expect(await kinds('cancellation')).toEqual([['cancelled', 'company'], true]);
  expect(await kinds('payment_problem')).toEqual([
    ['payment_failed', 'company'],
    true,
  ]);
});

const billFor = (name: string, ...subjects: string[]) => ({
  name,
  subjects,
  often: null,
  amount: null,
});
const icon = (name: string | null) => ({ icon: name, kind: null });

test('labels: one call for all, answered in the order they were asked', async () => {
  const e = await endpoint(
    '{"labels":[{"n":2,"icon":"fitness","kind":"optional"},{"n":1,"icon":"internet","kind":"free_to_change"}]}',
  );
  expect(
    await readerAt(e.url).reader.labels(
      [
        billFor('Fernlink', 'Your new price'),
        {
          ...billFor('Ironbark Climbing'),
          often: '2 week',
          amount: 'AUD 29.50',
        },
      ],
      signal,
    ),
  ).toEqual([
    { icon: 'internet', kind: 'free_to_change' },
    { icon: 'fitness', kind: 'optional' },
  ]);
  expect([
    e.calls.length,
    e.calls[0]!.model,
    e.calls[0]!.messages[1]!.content,
  ]).toEqual([
    1,
    'basecompute/qwen3.5-9b',
    '1. Fernlink | Your new price\n2. Ironbark Climbing | every 2 week | AUD 29.50',
  ]);
});

test('labels: what is left out, unknown, other or unsure has none', async () => {
  const e = await endpoint(
    '{"labels":[{"n":1,"icon":"other","kind":"unsure"},{"n":2,"icon":"spaceship","kind":"nice"},{"n":9,"icon":"power","kind":"optional"},null,"gas"]}',
  );
  expect(
    await readerAt(e.url).reader.labels(
      [billFor('A'), billFor('B'), billFor('C')],
      signal,
    ),
  ).toEqual([icon(null), icon(null), icon(null)]);
});

test('labels: of two answers for one company the first counts', async () => {
  const e = await endpoint(
    '{"labels":[{"n":1,"icon":"power","kind":"optional"},{"n":1,"icon":"gas","kind":"locked_in"},{"n":2,"icon":"other"},{"n":2,"icon":"gas"}]}',
  );
  expect(
    await readerAt(e.url).reader.labels([billFor('A'), billFor('B')], signal),
  ).toEqual([{ icon: 'power', kind: 'optional' }, icon(null)]);
});

test('labels: a name or a subject cannot pose as another company', async () => {
  const e = await endpoint('{"labels":[]}');
  await readerAt(e.url).reader.labels(
    [
      billFor(
        `A\n2. B${'z'.repeat(200)}`,
        `x\n3. C${'y'.repeat(500)}`,
        'w\n4. D',
      ),
    ],
    signal,
  );
  const user = e.calls[0]!.messages[1]!.content as string;
  expect(user.split('\n')).toHaveLength(1);
  expect(user.startsWith('1. A 2. B')).toBe(true);
  expect([
    user.match(/z+/)![0].length <= 80,
    user.match(/y+/)![0].length <= 120,
    user.endsWith('; w 4. D'),
  ]).toEqual([true, true, true]);
});

test.each([
  ['not JSON', 'sure'],
  ['not a list', '{"labels":"power"}'],
])('labels: %s is refused', async (_n, answer) => {
  const e = await endpoint(answer);
  await expect(
    readerAt(e.url).reader.labels([billFor('A')], signal),
  ).rejects.toThrow('bad answer');
});

test('labels: a subject is never cut through the middle of a character', async () => {
  const e = await endpoint('{"labels":[]}');
  await readerAt(e.url).reader.labels(
    [billFor('A', `${'x'.repeat(119)}🧾 due`)],
    signal,
  );
  expect((e.calls[0]!.messages[1]!.content as string).isWellFormed()).toBe(
    true,
  );
});
