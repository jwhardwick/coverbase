import { describe, expect, test } from 'vitest';
import { createEngine, intentOf } from '../src/stories/engine.ts';
import type { Story } from '../src/stories/types.ts';
import { sydney } from '../src/time.ts';
import { type Action, World } from '../src/world.ts';
import { mail, seed } from './helpers.ts';

describe('intent', () => {
  test.each([
    ['Please cancel my policy.', 'cancel'],
    ["I'd like to cancel, could you match $440 otherwise?", 'cancel'],
    ['Please do not renew this policy.', 'cancel'],
    ['Could you match $440?', 'challenge'],
    ['My premium has increased. Is there a discount?', 'challenge'],
    ["I don't want to cancel but I need a better price.", 'challenge'],
    [
      'Can you reduce it? Otherwise I will have to cancel my policy.',
      'challenge',
    ],
    ["If you can't match it, I'll cancel my policy.", 'challenge'],
    [
      'Thanks.\n\nOn Mon, 2 Mar 2026, Tallowwood wrote:\n> please cancel my policy',
      'other',
    ],
    ['When is this due?', 'question'],
    ['Is there a cancellation fee?', 'question'],
    ['How do I cancel?', 'question'],
    ['Could you please cancel my plan?', 'cancel'],
    ['I am writing to request cancellation of my policy.', 'cancel'],
    ["Actually, please don't cancel. My name is Robin Ellery", 'keep'],
    ['thanks', 'other'],
  ] as const)('%s → %s', (text, want) => expect(intentOf(text)).toBe(want));
});

const MON = sydney('2026-02-02', '10:00');
function story(over: Partial<Story> = {}): Story {
  return {
    id: 'acme',
    company: 'Acme',
    slug: 'acme',
    addresses: ['help@acme.example'],
    noReply: false,
    initial: { done: '' },
    history: () => [],
    setup() {},
    onStep() {},
    page: () => null,
    onPage: () => ({ message: '' }),
    onMail: (_ctx, _mail, intent) =>
      intent === 'challenge'
        ? {
            rule: 'challenge',
            options: [
              { id: 'no', label: 'refuse' },
              { id: 'yes', label: 'agree' },
            ],
            chosen: 'no',
            businessDays: 3,
          }
        : null,
    onReply(ctx, option, m) {
      ctx.state.done = option;
      ctx.reply(m, `decision ${option}`);
    },
    ...over,
  };
}
function make(s = story()) {
  const engine = createEngine([s]);
  const world = new World(seed({ start: MON, stories: [s] }), engine);
  let n = 0;
  const send = (text: string, to = 'help@acme.example') => {
    world.apply({
      type: 'sendMail',
      at: world.now,
      clientId: `c${n++}`,
      mail: mail('new', world.now, {
        from: 'robin.ellery@mailbox.example',
        to: [to],
        text,
      }),
    });
    return world.mails().at(-1)!;
  };
  const go = (to: number) =>
    world.apply({ type: 'advance', at: world.now, to });
  const received = () =>
    world
      .mails()
      .filter((m) => m.to.includes('robin.ellery@mailbox.example'))
      .map((m) => [m.at, m.from, m.text]);
  return { world, send, go, received, engine };
}

test('a matched mail is answered after its delay, in the same conversation', () => {
  const { world, send, go, received } = make();
  const sent = send('could you match $1?');
  go(sydney('2026-02-05', '09:59'));
  expect(received()).toEqual([]);
  go(sydney('2026-02-05', '10:00'));
  expect(received().map(([at, , text]) => [at, text])).toEqual([
    [sydney('2026-02-05', '10:00'), 'decision no'],
  ]);
  expect(world.mails().at(-1)).toMatchObject({
    threadId: sent.threadId,
    from: expect.stringContaining('help@acme.example'),
  });
});

test('replies land in business hours', () => {
  const { send, go, received } = make();
  go(sydney('2026-02-06', '22:00'));
  send('could you match $1?');
  go(sydney('2026-02-20'));
  expect(received()[0]![0]).toBe(sydney('2026-02-12', '09:00'));
});

test('unmatched mail is acknowledged', () => {
  const { send, go, received } = make();
  send('thanks');
  go(sydney('2026-02-03'));
  expect(received().map(([, , t]) => t)).toEqual([
    expect.stringContaining('We have received your message'),
  ]);
});

test('a no-reply address says it is unmonitored, and the story is not told', () => {
  const s = story({ noReply: true });
  const { world, send, received } = make(s);
  send('please cancel my policy');
  expect(received().map(([, , t]) => t)).toEqual([
    expect.stringContaining('not monitored'),
  ]);
  expect(world.scheduled()).toEqual([]);
});

test('an address nobody has bounces', () => {
  const { send, received } = make();
  send('hello', 'who@nowhere.example');
  expect(received()[0]![2]).toContain('could not be delivered');
});

test('the chosen reply can be changed until it is sent, then no more', () => {
  const { world, send, go } = make();
  send('could you match $1?');
  const id = world.scheduled()[0]!.id;
  const choose = (replyId: string): Action => ({
    type: 'chooseReply',
    at: world.now,
    scheduledId: id,
    replyId,
  });
  expect(() => world.apply(choose('maybe'))).toThrow('no such reply');
  world.apply(choose('yes'));
  go(sydney('2026-02-10'));
  expect(world.state.acme!.done).toBe('yes');
  expect(() => world.apply(choose('no'))).toThrow('already sent');
});

test('a replayed world chooses and sends the same replies', () => {
  const { world, send, go, engine } = make();
  send('could you match $1?');
  world.apply({
    type: 'chooseReply',
    at: world.now,
    scheduledId: world.scheduled()[0]!.id,
    replyId: 'yes',
  });
  go(sydney('2026-02-10'));
  const again = World.replay(world.seed, world.actions, engine);
  expect(JSON.stringify([again.mails(), again.state])).toBe(
    JSON.stringify([world.mails(), world.state]),
  );
});
