import { join } from 'node:path';
import { expect, test } from 'vitest';
import {
  ModelUnreachable,
  Queue,
  type Reader,
  type ReadResult,
  SourceUnreachable,
  Unreadable,
} from '../src/core/queue.ts';
import { type Item, Store } from '../src/core/store.ts';
import { later, tempDir } from './kit.ts';

const result = (over: Partial<ReadResult> = {}): ReadResult => ({
  kind: 'other',
  deadline: null,
  needsUser: false,
  fields: {},
  ...over,
});
function item(id: string, over: Partial<Item> = {}): Item {
  return {
    id,
    source: 'mail',
    externalId: id,
    contentHash: '',
    occurredAt: 1,
    receivedAt: 2,
    title: `Your bill ${id}`,
    from: 'a@b.example',
    state: 'headers',
    priority: 0,
    attempts: 0,
    processedAt: null,
    deadline: null,
    late: false,
    duplicateOf: null,
    meta: { headers: {}, hasAttachment: false, threadId: '' },
    ...over,
  };
}
const clock = {
  now: () => 1000,
  delay: (ms: number) =>
    new Promise<void>((r) => setTimeout(r, Math.min(ms, 5))),
} as never;

class Slow implements Reader {
  started: string[] = [];
  #open = new Map<
    string,
    { done(r: ReadResult): void; fail(e: Error): void }
  >();
  read(i: Item, signal: AbortSignal) {
    this.started.push(i.id);
    return new Promise<ReadResult>((done, fail) => {
      this.#open.set(i.id, { done, fail });
      signal.addEventListener('abort', () => fail(new Error('aborted')));
    });
  }
  finish(id: string, r = result()) {
    this.#open.get(id)!.done(r);
  }
  fail(id: string, e: Error) {
    this.#open.get(id)!.fail(e);
  }
}
const bulk = (id: string, over: Partial<Item> = {}): Item =>
  item(id, {
    meta: {
      headers: { 'List-Unsubscribe': '<x>' },
      hasAttachment: false,
      threadId: '',
    },
    ...over,
  });
function make(
  reader: Reader,
  ids: string[] = [],
  parallel = 2,
  path = join(tempDir(), 'q.db'),
  of = item,
) {
  const store = new Store(path);
  for (const id of ids) store.upsert(of(id));
  const queue = new Queue(store, reader, clock, { parallel });
  later(async () => {
    await queue.stop();
    store.close();
  });
  return { store, queue, path };
}
const tick = () => new Promise((r) => setTimeout(r, 5));

test('never more reads at once than allowed, and all get done', async () => {
  const slow = new Slow();
  const { store, queue } = make(slow, ['a', 'b', 'c']);
  queue.run();
  await tick();
  expect(slow.started).toEqual(['a', 'b']);
  slow.finish('a');
  await tick();
  expect(slow.started).toEqual(['a', 'b', 'c']);
  slow.finish('b');
  slow.finish('c');
  await tick();
  expect([
    queue.idle(),
    store.byState('read').length,
    queue.progress(),
  ]).toEqual([true, 3, { read: 3, total: 3 }]);
});

test('sooner items are read before later ones, and newer before older', async () => {
  const slow = new Slow();
  const { store, queue } = make(slow, [], 1);
  store.upsert(
    item('news', {
      meta: {
        headers: { 'List-Unsubscribe': 'x' },
        hasAttachment: false,
        threadId: '',
      },
      occurredAt: 99,
    }),
  );
  store.upsert(item('old-bill', { title: 'Your bill', occurredAt: 1 }));
  store.upsert(item('new-bill', { title: 'Your bill', occurredAt: 5 }));
  queue.run();
  for (const id of ['new-bill', 'old-bill', 'news']) {
    await tick();
    expect(slow.started.at(-1)).toBe(id);
    slow.finish(id);
  }
});

test('a company that sent a bill before goes ahead of strangers', async () => {
  const slow = new Slow();
  const { store, queue } = make(slow, [], 1);
  store.upsert(item('first', { from: 'Grid <hi@grid.example>' }));
  queue.run();
  await tick();
  slow.finish('first', result({ kind: 'bill' }));
  await tick();
  store.upsert(item('stranger', { from: 'x@y.example', occurredAt: 50 }));
  store.upsert(item('again', { from: 'Grid <hi@grid.example>' }));
  queue.run();
  await tick();
  expect(slow.started.at(-1)).toBe('again');
});

test('the person is served before queued reads', async () => {
  const slow = new Slow();
  const { queue } = make(slow, ['a', 'b'], 1);
  queue.run();
  await tick();
  let served = false;
  const job = queue.urgent(async () => {
    served = true;
    return 7;
  });
  expect(served).toBe(false);
  slow.finish('a');
  expect(await job).toBe(7);
  await tick();
  expect([served, slow.started]).toEqual([true, ['a', 'b']]);
});

test('a failed request for the person is theirs to see, and work carries on', async () => {
  const slow = new Slow();
  const { queue } = make(slow, ['a'], 1);
  await expect(
    queue.urgent(async () => {
      throw new Error('no');
    }),
  ).rejects.toThrow('no');
  queue.run();
  await tick();
  expect(slow.started).toEqual(['a']);
});

test('quitting mid-read puts the item back, and a restart reads it', async () => {
  const slow = new Slow();
  const path = join(tempDir(), 'q.db');
  const first = make(slow, ['a', 'b'], 1, path);
  first.queue.run();
  await tick();
  await first.queue.stop();
  expect(first.store.get('a')).toMatchObject({ state: 'queued', attempts: 0 });
  first.store.close();
  const again = make(slow, [], 1, path);
  again.queue.run();
  await tick();
  expect(slow.started).toEqual(['a', 'a']);
});

test('an item left mid-read by a crash is read on restart', async () => {
  const slow = new Slow();
  const path = join(tempDir(), 'q.db');
  const s = new Store(path);
  s.upsert(item('a', { state: 'reading' }));
  s.close();
  const { queue } = make(slow, [], 1, path);
  expect(queue.idle()).toBe(false);
  queue.run();
  await tick();
  expect(slow.started).toEqual(['a']);
});

test('three failures make it need a look, and later items still get read', async () => {
  let tries = 0;
  const reader: Reader = {
    read: async (i) => {
      if (i.id !== 'bad') return result();
      tries++;
      throw new Error('bad answer');
    },
  };
  const { store, queue } = make(reader, ['bad', 'good'], 1);
  queue.run();
  await expect.poll(() => queue.idle()).toBe(true);
  expect([tries, store.get('bad')!.state, store.get('good')!.state]).toEqual([
    3,
    'needs_look',
    'read',
  ]);
});

test('an item with nothing to read needs a look straight away', async () => {
  const reader: Reader = {
    read: async () => {
      throw new Unreadable('empty');
    },
  };
  const { store, queue } = make(reader, ['a']);
  queue.run();
  await expect.poll(() => queue.idle()).toBe(true);
  expect(store.get('a')).toMatchObject({
    state: 'needs_look',
    processedAt: 1000,
  });
});

test('an unreachable model keeps items waiting and uses no attempts', async () => {
  let down = true;
  let tries = 0;
  const reader: Reader = {
    read: async () => {
      tries++;
      if (down) throw new ModelUnreachable('down');
      return result();
    },
  };
  const { store, queue } = make(reader, ['a', 'b']);
  queue.run();
  await expect.poll(() => tries).toBeGreaterThan(4);
  expect([
    queue.idle(),
    queue.reachable(),
    store.byState('needs_look'),
  ]).toEqual([false, false, []]);
  expect(store.byState('queued', 'reading').map((i) => i.attempts)).toEqual([
    0, 0,
  ]);
  down = false;
  await expect.poll(() => queue.idle()).toBe(true);
  expect([queue.reachable(), store.byState('read').length]).toEqual([true, 2]);
});

test('a deadline already past is found too late; one to come is not', async () => {
  const reader: Reader = {
    read: async (i) => result({ deadline: i.id === 'past' ? 999 : 1001 }),
  };
  const { store, queue } = make(reader, ['past', 'next']);
  queue.run();
  await expect.poll(() => queue.idle()).toBe(true);
  expect(
    [store.get('past'), store.get('next')].map((i) => [i!.deadline, i!.late]),
  ).toEqual([
    [999, true],
    [1001, false],
  ]);
});

test('what waits for the person or needs a look does not stop it being idle', async () => {
  const reader: Reader = {
    read: async () =>
      result({ kind: 'bill', needsUser: true, fields: { amount: 12 } }),
  };
  const { store, queue } = make(reader, ['a']);
  store.upsert(item('b', { state: 'needs_look' }));
  let idles = 0;
  queue.onIdle(() => idles++);
  queue.run();
  await expect.poll(() => queue.idle()).toBe(true);
  expect([store.get('a')!.state, idles, store.reading('a')]).toEqual([
    'waiting_user',
    1,
    { kind: 'bill', deadline: null, needsUser: true, fields: { amount: 12 } },
  ]);
});

test('when mail cannot be reached, items wait and use no attempts', async () => {
  let down = true;
  const reader: Reader = {
    read: async () => {
      if (down) throw new SourceUnreachable('mail is down');
      return result();
    },
  };
  const { store, queue } = make(reader, ['a', 'b', 'c']);
  queue.run();
  await new Promise((r) => setTimeout(r, 60));
  expect([
    store.byState('needs_look'),
    queue.reachable(),
    queue.idle(),
  ]).toEqual([[], true, false]);
  down = false;
  await expect.poll(() => queue.idle()).toBe(true);
  expect(store.byState('read')).toHaveLength(3);
});

test('items that make the model fail do not hold up the rest, and end needing a look', async () => {
  const reader: Reader = {
    read: async (i) => {
      if (i.id.startsWith('bad')) throw new ModelUnreachable('500');
      return result();
    },
  };
  const { store, queue } = make(reader, [
    'bad1',
    'bad2',
    ...Array.from({ length: 20 }, (_, i) => `good${i}`),
  ]);
  for (const id of ['bad1', 'bad2'])
    store.upsert(item(id, { title: 'Your bill' }));
  queue.run();
  await expect
    .poll(() => store.byState('read').length, { timeout: 4000 })
    .toBe(20);
  await expect.poll(() => queue.idle(), { timeout: 4000 }).toBe(true);
  expect(
    store
      .byState('needs_look')
      .map((i) => i.id)
      .sort(),
  ).toEqual(['bad1', 'bad2']);
});

test('one item that fails while the model answers a simple question ends needing a look', async () => {
  const reader: Reader = {
    read: async () => {
      throw new ModelUnreachable('500');
    },
    alive: async () => true,
  };
  const { store, queue } = make(reader, ['bad']);
  queue.run();
  await expect.poll(() => queue.idle(), { timeout: 4000 }).toBe(true);
  expect(store.get('bad')!.state).toBe('needs_look');
});

test('progress is about this backlog, not everything ever read', async () => {
  const slow = new Slow();
  const { store, queue } = make(slow, ['a', 'b', 'c'], 1);
  for (let i = 0; i < 50; i++) store.upsert(item(`old${i}`, { state: 'read' }));
  queue.run();
  await tick();
  expect(queue.progress()).toEqual({ read: 0, total: 3 });
  slow.finish('a');
  await tick();
  expect(queue.progress()).toEqual({ read: 1, total: 3 });
});

test('a deadline that passed before the app was ever connected is history, not missed', async () => {
  const reader: Reader = {
    read: async (i) => result({ deadline: i.id === 'old' ? 400 : 700 }),
  };
  const { store, queue } = make(reader, ['old', 'missed']);
  store.savePage([], 'since', '500');
  queue.run();
  await expect.poll(() => queue.idle()).toBe(true);
  expect([store.get('old')!.late, store.get('missed')!.late]).toEqual([
    false,
    true,
  ]);
});

class Skimmer implements Reader {
  batches: string[][] = [];
  read_: string[] = [];
  fail: (ids: string[]) => Error | null = () => null;
  async skim(items: Item[]) {
    const ids = items.map((i) => i.id);
    this.batches.push(ids);
    const e = this.fail(ids);
    if (e) throw e;
    return new Set(
      items.filter((i) => i.title.includes('keep')).map((i) => i.id),
    );
  }
  async read(i: Item) {
    this.read_.push(i.id);
    return result();
  }
}

test('skim: batches of ten, what is kept is read, the rest stays in the store', async () => {
  const r = new Skimmer();
  const { store, queue } = make(r, [], 1);
  for (let i = 0; i < 25; i++)
    store.upsert(
      bulk(`i${i}`, { title: i % 5 === 0 ? 'keep this bill' : 'bill chat' }),
    );
  const done: string[] = [];
  queue.onDone((i) => done.push(i.id));
  queue.run();
  await expect.poll(() => queue.idle()).toBe(true);
  expect(r.batches.map((b) => b.length)).toEqual([10, 10, 5]);
  expect([
    r.read_.length,
    store.byState('read').length,
    store.byState('skipped').length,
    new Set(done).size,
  ]).toEqual([5, 5, 20, 25]);
  expect(store.byState('skipped')[0]).toMatchObject({
    processedAt: 1000,
    attempts: 0,
  });
});

test('skim: a bad answer keeps the whole batch', async () => {
  const r = new Skimmer();
  r.fail = () => new Error('bad answer');
  const { store, queue } = make(r, ['a', 'b', 'c'], 2, undefined, bulk);
  queue.run();
  await expect.poll(() => queue.idle()).toBe(true);
  expect([
    r.batches.length,
    store.byState('read').length,
    store.byState('skipped').length,
  ]).toEqual([1, 3, 0]);
});

test('skim: while the model is down everything waits, with no attempts used', async () => {
  const r = new Skimmer();
  let down = true;
  r.fail = () => (down ? new ModelUnreachable('down') : null);
  const { store, queue } = make(r, ['a', 'b'], 2, undefined, bulk);
  queue.run();
  await expect.poll(() => r.batches.length).toBeGreaterThan(2);
  expect([
    queue.idle(),
    queue.reachable(),
    store.byState('read', 'skipped', 'needs_look').length,
  ]).toEqual([false, false, 0]);
  down = false;
  await expect.poll(() => queue.idle()).toBe(true);
  expect(store.byState('skipped').map((i) => i.attempts)).toEqual([0, 0]);
});

test('skim: a batch the model always fails on is read instead, and holds up nothing', async () => {
  const r = new Skimmer();
  r.fail = (ids) =>
    ids.includes('poison') ? new ModelUnreachable('500') : null;
  const { store, queue } = make(r, [], 1);
  store.upsert(bulk('poison', { occurredAt: 99 }));
  for (let i = 0; i < 30; i++) store.upsert(bulk(`i${i}`));
  queue.run();
  await expect.poll(() => queue.idle(), { timeout: 4000 }).toBe(true);
  expect(store.get('poison')!.state).toBe('read');
  expect(store.byState('skipped').length + store.byState('read').length).toBe(
    31,
  );
});

test('skim: documents and companies already known are read without it', async () => {
  const r = new Skimmer();
  const { store, queue } = make(r, [], 1);
  store.upsert(item('doc', { source: 'document' }));
  store.upsert(
    item('old', { state: 'read', from: 'Grid <bills@grid.example>' }),
  );
  store.finish(store.get('old')!, result({ kind: 'bill' }));
  store.upsert(item('known', { from: 'Grid <bills@grid.example>' }));
  store.upsert(bulk('stranger'));
  queue.run();
  await expect.poll(() => queue.idle()).toBe(true);
  expect([r.batches, r.read_.sort()]).toEqual([
    [['stranger']],
    ['doc', 'known'],
  ]);
});

test('skim: mail that says it is about money is read, bulk mail that does is skimmed, and the rest is passed over', async () => {
  const r = new Skimmer();
  const { store, queue } = make(r, [], 1);
  store.upsert(item('invoice', { title: 'Your TrailPing invoice is ready' }));
  store.upsert(bulk('chat', { title: 'Bill chat' }));
  store.upsert(item('hello', { title: 'Hello' }));
  store.upsert(bulk('sale', { title: 'Sale' }));
  queue.run();
  await expect.poll(() => queue.idle()).toBe(true);
  expect([r.batches, r.read_, store.get('chat')!.state]).toEqual([
    [['chat']],
    ['invoice'],
    'skipped',
  ]);
  expect(
    store
      .byState('skipped')
      .map((i) => i.id)
      .sort(),
  ).toEqual(['chat', 'hello', 'sale']);
});

test('skim: a file from a person or company is always read, as a bill may be nowhere else', async () => {
  const r = new Skimmer();
  const { store, queue } = make(r, [], 1);
  const withFile = { headers: {}, hasAttachment: true, threadId: '' };
  store.upsert(item('levy', { title: 'Levy notice', meta: withFile }));
  store.upsert(
    item('brochure', {
      meta: { ...withFile, headers: { 'List-Unsubscribe': '<x>' } },
    }),
  );
  queue.run();
  await expect.poll(() => queue.idle()).toBe(true);
  expect([r.read_, r.batches]).toEqual([['levy'], [['brochure']]]);
});

test('skim: what was kept is read before bulk mail is skimmed', async () => {
  const order: string[] = [];
  const reader: Reader = {
    skim: async (items) => {
      order.push(`skim ${items[0]!.title}`);
      return new Set(items.map((i) => i.id));
    },
    read: async (i) => {
      order.push(`read ${i.title}`);
      return result();
    },
  };
  const { store, queue } = make(reader, [], 1);
  for (let i = 0; i < 10; i++)
    store.upsert(bulk(`bulk${i}`, { title: 'Sale on your bill' }));
  store.upsert(item('bill', { title: 'Your bill' }));
  queue.run();
  await expect.poll(() => queue.idle()).toBe(true);
  expect(order.filter((x, i) => x !== order[i - 1])).toEqual([
    'read Your bill',
    'skim Sale on your bill',
    'read Sale on your bill',
  ]);
});

test('skim: quitting in the middle puts the batch back', async () => {
  const path = join(tempDir(), 'q.db');
  const stuck: Reader = {
    skim: () => new Promise(() => {}),
    read: async () => result(),
  };
  const first = make(stuck, ['a', 'b'], 1, path, bulk);
  first.queue.run();
  await tick();
  expect([first.store.byState('skimming').length, first.queue.idle()]).toEqual([
    2,
    false,
  ]);
  await first.queue.stop();
  expect(first.store.byState('unskimmed').length).toBe(2);
  first.store.upsert(item('crashed', { state: 'skimming' }));
  first.store.close();
  const r = new Skimmer();
  const { store, queue } = make(r, [], 1, path);
  queue.run();
  await expect.poll(() => queue.idle()).toBe(true);
  expect(store.byState('skipped').length).toBe(3);
});

test('skim: progress counts what was skimmed out as done', async () => {
  const r = new Skimmer();
  const { queue } = make(r, ['a', 'b', 'c'], 2, undefined, bulk);
  queue.run();
  await expect.poll(() => queue.idle()).toBe(true);
  expect(queue.progress()).toEqual({ read: 3, total: 3 });
});

test('a doubtful reading needs a look and keeps its facts, unless it is already waiting for the person', async () => {
  const reader: Reader = {
    read: async (i) =>
      result({
        kind: 'bill',
        needsUser: i.id === 'b',
        doubtful: true,
        facts: [],
      }),
  };
  const { store, queue } = make(reader, ['a', 'b']);
  queue.run();
  await expect.poll(() => queue.idle()).toBe(true);
  expect([
    store.get('a')!.state,
    store.reading('a')?.facts,
    store.get('b')!.state,
  ]).toEqual(['needs_look', [], 'waiting_user']);
});

test('work started because it was idle is followed by being idle again', async () => {
  const { queue } = make({ read: async () => result() }, ['a']);
  let idles = 0;
  queue.onIdle(() => {
    if (++idles === 1) void queue.urgent(async () => {});
  });
  queue.run();
  await expect.poll(() => idles).toBe(2);
});
