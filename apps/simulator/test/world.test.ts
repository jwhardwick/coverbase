import { expect, test } from 'vitest';
import { type Engine, World } from '../src/world.ts';
import { later, mail, START, seed, txn } from './helpers.ts';

const HOUR = 3600_000;
const view = (w: World) => JSON.stringify([w.mails(), w.txns()]);

test('advance releases events in time order, ties broken by id', () => {
  const w = new World(
    seed({
      scheduled: [
        later('b', START + HOUR, {
          kind: 'mail',
          mail: mail('m-b', START + HOUR),
        }),
        later('c', START + 1, { kind: 'mail', mail: mail('m-c', START + 1) }),
        later('a', START + HOUR, {
          kind: 'mail',
          mail: mail('m-a', START + HOUR),
        }),
      ],
    }),
  );
  w.apply({ type: 'advance', at: START, to: START + HOUR });
  expect(w.mails().map((m) => m.id)).toEqual(['m-c', 'm-a', 'm-b']);
});

test('nothing after now is visible', () => {
  const w = new World(
    seed({
      scheduled: [
        later('a', START + HOUR, {
          kind: 'mail',
          mail: mail('m', START + HOUR),
        }),
        later('b', START + HOUR, { kind: 'txn', txn: txn('t', START + HOUR) }),
      ],
    }),
  );
  w.apply({ type: 'advance', at: START, to: START + HOUR - 1 });
  expect([w.mails(), w.txns()]).toEqual([[], []]);
});

test('advancing backwards is refused', () => {
  const w = new World(seed());
  w.apply({ type: 'advance', at: START, to: START + HOUR });
  expect(() =>
    w.apply({ type: 'advance', at: START + HOUR, to: START }),
  ).toThrow('time cannot run backwards');
  expect(w.now).toBe(START + HOUR);
});

const chain: Engine = {
  setup() {},
  step(w, _story, step) {
    if (step === 'first')
      w.schedule(
        later('second', START + 2 * HOUR, {
          kind: 'mail',
          mail: mail('follow', START + 2 * HOUR),
        }),
      );
  },
};

test('an event scheduled by another event inside the same advance also fires', () => {
  const w = new World(
    seed({
      scheduled: [
        later('first', START + HOUR, {
          kind: 'story',
          story: 's',
          step: 'first',
        }),
      ],
    }),
    chain,
  );
  w.apply({ type: 'advance', at: START, to: START + 3 * HOUR });
  expect(w.mails().map((m) => m.id)).toEqual(['follow']);
});

test('a story event sees the time it happened, not the end of the jump', () => {
  let seen = 0;
  const w = new World(
    seed({
      scheduled: [
        later('x', START + HOUR, { kind: 'story', story: 's', step: 'x' }),
      ],
    }),
    {
      setup() {},
      step(world) {
        seen = world.now;
      },
    },
  );
  w.apply({ type: 'advance', at: START, to: START + 9 * HOUR });
  expect(seen).toBe(START + HOUR);
});

test('replaying the same actions gives the same world', () => {
  const s = () =>
    seed({
      history: [{ kind: 'txn', txn: txn('old', START - HOUR) }],
      scheduled: [
        later('h', START + 1, {
          kind: 'txn',
          txn: txn('t', START + 1, { status: 'HELD', settledAt: null }),
        }),
        later('s', START + HOUR, { kind: 'settle', txnId: 't', cents: -1250 }),
      ],
    });
  const a = new World(s());
  a.apply({ type: 'advance', at: START, to: START + 10 });
  a.apply({
    type: 'sendMail',
    at: START + 10,
    clientId: 'c1',
    mail: mail('ignored', START + 10, { from: 'robin@mailbox.example' }),
  });
  a.apply({ type: 'advance', at: START + 10, to: START + 2 * HOUR });
  expect(view(World.replay(s(), a.actions))).toBe(view(a));
});

test('second-by-second advances are kept as one action', () => {
  const w = new World(seed());
  for (let i = 0; i < 100; i++)
    w.apply({ type: 'advance', at: START + i, to: START + i + 1 });
  expect(w.actions).toEqual([{ type: 'advance', at: START, to: START + 100 }]);
});

test('the same clientId sent twice stores one mail', () => {
  const w = new World(seed());
  const send = {
    type: 'sendMail',
    at: START,
    clientId: 'c1',
    mail: mail('x', START),
  } as const;
  w.apply(send);
  w.apply(send);
  expect(w.mails()).toHaveLength(1);
});

test('settling keeps the id, sets settledAt and remembers the held amount', () => {
  const w = new World(
    seed({
      history: [
        {
          kind: 'txn',
          txn: txn('t', START - 1, {
            status: 'HELD',
            settledAt: null,
            cents: -3000,
          }),
        },
      ],
      scheduled: [
        later('s', START + HOUR, { kind: 'settle', txnId: 't', cents: -3110 }),
      ],
    }),
  );
  w.apply({ type: 'advance', at: START, to: START + HOUR });
  expect(w.txns()).toEqual([
    txn('t', START - 1, {
      settledAt: START + HOUR,
      cents: -3110,
      hold: { cents: -3000 },
    }),
  ]);
});

test('settling under a new id removes the old one', () => {
  const w = new World(
    seed({
      history: [
        {
          kind: 'txn',
          txn: txn('t', START - 1, { status: 'HELD', settledAt: null }),
        },
      ],
      scheduled: [
        later('s', START + HOUR, {
          kind: 'settle',
          txnId: 't',
          cents: -1200,
          newId: 't2',
        }),
      ],
    }),
  );
  w.apply({ type: 'advance', at: START, to: START + HOUR });
  expect(w.txns().map((t) => [t.id, t.status])).toEqual([['t2', 'SETTLED']]);
});

test.each([
  [
    'a reply to a missing thread',
    {
      scheduled: [
        later('bad-one', START + 1, {
          kind: 'mail',
          mail: mail('m', START + 1, { threadId: 'nope' }),
        }),
      ],
    },
  ],
  [
    'a fraction of a cent',
    {
      scheduled: [
        later('bad-one', START + 1, {
          kind: 'txn',
          txn: txn('t', START + 1, { cents: 10.5 }),
        }),
      ],
    },
  ],
  [
    'an event before the start',
    {
      scheduled: [
        later('bad-one', START - 1, {
          kind: 'mail',
          mail: mail('m', START - 1),
        }),
      ],
    },
  ],
  [
    'a settle for an unknown payment',
    {
      scheduled: [
        later('bad-one', START + 1, {
          kind: 'settle',
          txnId: 'nope',
          cents: 1,
        }),
      ],
    },
  ],
  [
    'a repeated event id',
    {
      scheduled: [
        later('bad-one', START + 1, {
          kind: 'mail',
          mail: mail('m', START + 1),
        }),
        later('bad-one', START + 2, {
          kind: 'mail',
          mail: mail('n', START + 2),
        }),
      ],
    },
  ],
] as const)('bad seed data is refused by name: %s', (_name, over) => {
  expect(() => new World(seed(over as never))).toThrow('bad-one');
});
