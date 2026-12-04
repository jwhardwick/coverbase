import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { expect, test } from 'vitest';
import { type Item, Store } from '../src/core/store.ts';
import { later, tempDir } from './kit.ts';

function item(id: string, over: Partial<Item> = {}): Item {
  return {
    id,
    source: 'mail',
    externalId: id,
    contentHash: '',
    occurredAt: 1,
    receivedAt: 2,
    title: id,
    from: null,
    state: 'headers',
    priority: 5,
    attempts: 0,
    processedAt: null,
    deadline: null,
    late: false,
    duplicateOf: null,
    meta: { headers: {}, hasAttachment: false, threadId: '' },
    ...over,
  };
}
function store(path = join(tempDir(), 'a.db')) {
  const s = new Store(path);
  later(() => s.close());
  return s;
}

test('items survive closing and opening', () => {
  const path = join(tempDir(), 'a.db');
  const a = new Store(path);
  a.upsert(
    item('x', {
      late: true,
      deadline: 9,
      meta: { headers: { A: 'b' }, hasAttachment: true, threadId: 't' },
    }),
  );
  a.close();
  expect(store(path).get('x')).toEqual(
    item('x', {
      late: true,
      deadline: 9,
      meta: { headers: { A: 'b' }, hasAttachment: true, threadId: 't' },
    }),
  );
});

test('a page and its cursor are saved together or not at all', () => {
  const s = store();
  expect(() =>
    s.savePage(
      [item('x'), { ...item('y'), title: null as never }],
      'mail',
      'p2',
    ),
  ).toThrow();
  expect([s.get('x'), s.cursor('mail')]).toEqual([null, null]);
  s.savePage([item('x')], 'mail', 'p2');
  expect([s.get('x')?.id, s.cursor('mail')]).toEqual(['x', 'p2']);
});

test('saving a page again does not undo what was learned since', () => {
  const s = store();
  s.savePage([item('x')], 'mail', 'p1');
  s.upsert(item('x', { state: 'read' }));
  s.savePage([item('x')], 'mail', 'p2');
  expect(s.get('x')?.state).toBe('read');
});

test('byState gives the soonest priority first, then the newest', () => {
  const s = store();
  s.upsert(item('a', { state: 'queued', priority: 5, occurredAt: 1 }));
  s.upsert(item('b', { state: 'queued', priority: 1, occurredAt: 1 }));
  s.upsert(item('c', { state: 'queued', priority: 5, occurredAt: 2 }));
  s.upsert(item('d', { state: 'read', priority: 0 }));
  expect(s.byState('queued').map((i) => i.id)).toEqual(['b', 'c', 'a']);
});

test('counts what has been dealt with', () => {
  const s = store();
  for (const [id, state] of [
    ['a', 'queued'],
    ['b', 'read'],
    ['c', 'needs_look'],
    ['d', 'waiting_user'],
  ] as const)
    s.upsert(item(id, { state }));
  expect(s.counts()).toEqual({ read: 3, total: 4 });
});

test('of two items holding the same files, the later one is the copy', () => {
  const s = store();
  s.upsert(item('late', { occurredAt: 20 }));
  s.upsert(item('early', { occurredAt: 10 }));
  s.recordFiles('late', ['f1', 'f2']);
  s.recordFiles('early', ['f2', 'f1']);
  expect([s.get('late')?.duplicateOf, s.get('early')?.duplicateOf]).toEqual([
    'early',
    null,
  ]);
});

test('sharing only a booklet does not make a copy', () => {
  const s = store();
  s.upsert(item('y1', { occurredAt: 10 }));
  s.upsert(item('y2', { occurredAt: 20 }));
  s.recordFiles('y1', ['offer1', 'booklet']);
  s.recordFiles('y2', ['offer2', 'booklet']);
  expect(s.get('y2')?.duplicateOf).toBeNull();
});

test('a document that came attached to a mail is the copy, whichever was first', () => {
  const s = store();
  s.upsert(item('doc', { source: 'document', occurredAt: 1 }));
  s.upsert(item('mail', { occurredAt: 5 }));
  s.recordFiles('doc', ['offer']);
  s.recordFiles('mail', ['offer', 'booklet']);
  expect([s.get('doc')?.duplicateOf, s.get('mail')?.duplicateOf]).toEqual([
    'mail',
    null,
  ]);
});

test('an item with no files is never a copy', () => {
  const s = store();
  s.upsert(item('a'));
  s.upsert(item('b'));
  s.recordFiles('a', []);
  s.recordFiles('b', []);
  expect([s.get('a')?.duplicateOf, s.get('b')?.duplicateOf]).toEqual([
    null,
    null,
  ]);
});

test('a file from before amounts in other currencies were kept is read from the bank again, once', () => {
  const path = join(tempDir(), 'a.db');
  const old = new DatabaseSync(path);
  old.exec(`
    CREATE TABLE cursors (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
    CREATE TABLE payments (
      id TEXT PRIMARY KEY, status TEXT NOT NULL, cents INTEGER NOT NULL, heldCents INTEGER, description TEXT NOT NULL,
      createdAt INTEGER NOT NULL, settledAt INTEGER, replacedBy TEXT, cardSuffix TEXT, firstSeen INTEGER NOT NULL, lastSeen INTEGER NOT NULL
    ) STRICT;
    INSERT INTO payments VALUES ('p', 'settled', -100, NULL, 'Shop', 1, 1, NULL, NULL, 1, 1);
    INSERT INTO cursors VALUES ('bank', '{}'), ('mail', 'm');
  `);
  old.close();
  const a = new Store(path);
  expect(a.payments()).toMatchObject([{ id: 'p', foreign: null }]);
  expect([a.cursor('bank'), a.cursor('mail')]).toEqual([null, 'm']);
  a.savePayments(
    [{ ...a.payments()[0]!, foreign: { cents: -70, currency: 'USD' } }],
    1,
    'bank',
    '{"seq":1}',
  );
  a.close();
  const b = store(path);
  expect([b.payments()[0]!.foreign, b.cursor('bank')]).toEqual([
    { cents: -70, currency: 'USD' },
    '{"seq":1}',
  ]);
});

test('upgrading resets payment seen-counters, resets re-queued attempts, and never downgrades a newer version', () => {
  const path = join(tempDir(), 'b.db');
  const old = new DatabaseSync(path);
  old.exec(`
    CREATE TABLE cursors (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
    CREATE TABLE payments (
      id TEXT PRIMARY KEY, status TEXT NOT NULL, cents INTEGER NOT NULL, heldCents INTEGER, description TEXT NOT NULL,
      createdAt INTEGER NOT NULL, settledAt INTEGER, replacedBy TEXT, cardSuffix TEXT, firstSeen INTEGER NOT NULL, lastSeen INTEGER NOT NULL
    ) STRICT;
    INSERT INTO payments VALUES ('h', 'held', -100, NULL, 'Shop', 1, NULL, NULL, NULL, 1, 1);
    INSERT INTO cursors VALUES ('bank', '{"seq":5}');
  `);
  old.close();
  const a = new Store(path);
  expect(a.heldNotSeenIn(1).map((p) => p.id)).toEqual(['h']);
  a.finish(item('retried', { state: 'read', attempts: 2 }), {
    kind: 'bill',
    deadline: null,
    needsUser: false,
    fields: {},
  });
  a.db.exec('PRAGMA user_version = 1');
  a.close();
  const b = new Store(path);
  expect([b.get('retried')!.state, b.get('retried')!.attempts]).toEqual([
    'queued',
    0,
  ]);
  b.db.exec('PRAGMA user_version = 99');
  b.close();
  const c = store(path);
  expect(
    (c.db.prepare('PRAGMA user_version').get() as { user_version: number })
      .user_version,
  ).toBe(99);
});

test('what was read before facts were kept is read again, once', () => {
  const path = join(tempDir(), 'a.db');
  const old = new Store(path);
  const bare = { deadline: null, needsUser: false, fields: {} };
  old.finish(item('read', { state: 'read' }), { kind: 'bill', ...bare });
  old.finish(item('other', { state: 'read' }), { kind: 'other', ...bare });
  old.upsert(item('skipped', { state: 'skipped' }));
  old.db.exec('PRAGMA user_version = 1');
  old.close();
  const a = new Store(path);
  expect(['read', 'other', 'skipped'].map((id) => a.get(id)!.state)).toEqual([
    'queued',
    'queued',
    'skipped',
  ]);
  a.finish(item('read', { state: 'read' }), {
    kind: 'bill',
    ...bare,
    facts: [],
  });
  a.finish(item('other', { state: 'read' }), { kind: 'other', ...bare });
  a.close();
  expect(['read', 'other'].map((id) => store(path).get(id)!.state)).toEqual([
    'read',
    'read',
  ]);
});

test('choices survive closing and opening, in order', () => {
  const path = join(tempDir(), 'a.db');
  const a = new Store(path);
  a.addChoice({ anchors: ['p'], at: 5, kind: 'stopped' });
  a.addChoice({ anchors: ['p'], at: 5, kind: 'undo' });
  a.close();
  expect(store(path).choices()).toEqual([
    { anchors: ['p'], at: 5, kind: 'stopped' },
    { anchors: ['p'], at: 5, kind: 'undo' },
  ]);
});

test("logos are kept, and the model never writes over a person's", () => {
  const path = join(tempDir(), 'a.db');
  const a = new Store(path);
  a.addLogos([
    { anchors: ['mail:a', 'p'], colour: 'teal', mark: null, by: 'model' },
    {
      anchors: ['mail:a'],
      colour: 'plum',
      mark: { type: 'initials' },
      by: 'person',
    },
  ]);
  for (const l of a.logos()) a.saveMark(l.id, { type: 'icon', icon: 'power' });
  a.close();
  expect(store(path).logos()).toEqual([
    {
      id: 1,
      anchors: ['mail:a', 'p'],
      colour: 'teal',
      mark: { type: 'icon', icon: 'power' },
      by: 'model',
    },
    {
      id: 2,
      anchors: ['mail:a'],
      colour: 'plum',
      mark: { type: 'initials' },
      by: 'person',
    },
  ]);
});

test('a file from before logos opens with none', () => {
  const path = join(tempDir(), 'a.db');
  const a = new Store(path);
  a.upsert(item('x'));
  a.db.exec('DROP TABLE logos');
  a.close();
  const b = store(path);
  expect([b.logos(), b.get('x')?.id]).toEqual([[], 'x']);
});

test('kinds are kept in order', () => {
  const path = join(tempDir(), 'a.db');
  const a = new Store(path);
  a.addKinds([
    { anchors: ['p'], kind: 'optional', withMail: false },
    { anchors: ['p', 'mail:a'], kind: null, withMail: true },
  ]);
  a.saveKindAnchors([{ id: 1, anchors: ['p', 'q'] }]);
  a.close();
  expect(store(path).kinds()).toEqual([
    { id: 1, anchors: ['p', 'q'], kind: 'optional', withMail: false },
    { id: 2, anchors: ['p', 'mail:a'], kind: null, withMail: true },
  ]);
});

test('a file from before kinds opens with none', () => {
  const path = join(tempDir(), 'a.db');
  const a = new Store(path);
  a.db.exec('DROP TABLE kinds');
  a.close();
  expect(store(path).kinds()).toEqual([]);
});

test('a conversation is its mail, oldest first', () => {
  const s = store();
  const meta = (threadId: string) => ({
    headers: {},
    hasAttachment: false,
    threadId,
  });
  s.savePage(
    [
      item('late', { occurredAt: 9, from: 'b@x.example', meta: meta('t') }),
      item('early', {
        occurredAt: 3,
        from: 'a@x.example',
        meta: meta('t'),
        state: 'read',
      }),
      item('other', { meta: meta('u') }),
      item('file', { source: 'document', meta: meta('t') }),
    ],
    'mail',
    'p',
  );
  expect(s.conversation('t')).toEqual([
    { itemId: 'early', at: 3, from: 'a@x.example', title: 'early', read: true },
    { itemId: 'late', at: 9, from: 'b@x.example', title: 'late', read: false },
  ]);
});
