import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Choice } from './commitments/actions.ts';
import type { Post } from './commitments/asked.ts';
import type { NewKind, SavedKind } from './commitments/kinds.ts';
import type { Mark, NewLogo, SavedLogo } from './commitments/logos.ts';
import type { Evidence } from './commitments/types.ts';
import type { Verdict } from './loop/agent.ts';
import { addressOf } from './sorter.ts';
import {
  type Body,
  type Item,
  type ItemState,
  OUTSTANDING,
  type Payment,
  type Reading,
} from './types.ts';

export {
  type Body,
  type Item,
  type ItemState,
  OUTSTANDING,
  type Payment,
  type Reading,
};

const COLUMNS = [
  'id',
  'source',
  'externalId',
  'contentHash',
  'occurredAt',
  'receivedAt',
  'title',
  'sender',
  'state',
  'priority',
  'attempts',
  'processedAt',
  'deadline',
  'late',
  'duplicateOf',
  'meta',
];

const SCHEMA = `
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS items (
    id TEXT PRIMARY KEY, source TEXT NOT NULL, externalId TEXT NOT NULL, contentHash TEXT NOT NULL,
    occurredAt INTEGER NOT NULL, receivedAt INTEGER NOT NULL, title TEXT NOT NULL, sender TEXT, state TEXT NOT NULL,
    priority INTEGER NOT NULL, attempts INTEGER NOT NULL, processedAt INTEGER, deadline INTEGER, late INTEGER NOT NULL,
    duplicateOf TEXT, meta TEXT NOT NULL
  ) STRICT;
  CREATE INDEX IF NOT EXISTS items_by_state ON items (state, priority, occurredAt DESC);
  CREATE TABLE IF NOT EXISTS cursors (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
  CREATE TABLE IF NOT EXISTS files (hash TEXT NOT NULL, itemId TEXT NOT NULL, PRIMARY KEY (hash, itemId)) STRICT;
  CREATE TABLE IF NOT EXISTS readings (itemId TEXT PRIMARY KEY, kind TEXT NOT NULL, reading TEXT NOT NULL) STRICT;
  CREATE TABLE IF NOT EXISTS bodies (itemId TEXT PRIMARY KEY, text TEXT NOT NULL, files TEXT NOT NULL) STRICT;
  CREATE TABLE IF NOT EXISTS payments (
    id TEXT PRIMARY KEY, status TEXT NOT NULL, cents INTEGER NOT NULL, heldCents INTEGER, description TEXT NOT NULL,
    createdAt INTEGER NOT NULL, settledAt INTEGER, replacedBy TEXT, cardSuffix TEXT,
    firstSeen INTEGER NOT NULL, lastSeen INTEGER NOT NULL, foreignCents INTEGER, foreignCurrency TEXT
  ) STRICT;
  CREATE TABLE IF NOT EXISTS choices (id INTEGER PRIMARY KEY, choice TEXT NOT NULL) STRICT;
  CREATE TABLE IF NOT EXISTS kinds (id INTEGER PRIMARY KEY, anchors TEXT NOT NULL, kind TEXT, withMail INTEGER NOT NULL) STRICT;
  CREATE TABLE IF NOT EXISTS logos (id INTEGER PRIMARY KEY, anchors TEXT NOT NULL, colour TEXT NOT NULL, mark TEXT, chosenBy TEXT NOT NULL) STRICT;
  CREATE TABLE IF NOT EXISTS verdicts (key TEXT PRIMARY KEY, at INTEGER NOT NULL, verdict TEXT NOT NULL) STRICT;
`;
const PAYMENT =
  'id, status, cents, heldCents, description, createdAt, settledAt, replacedBy, cardSuffix, foreignCents, foreignCurrency';
const VERSION = 2;

type Row = Record<string, string | number | null>;

export class Store {
  readonly db: DatabaseSync;

  constructor(path: string) {
    mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    const fresh =
      this.db
        .prepare("SELECT 1 FROM sqlite_master WHERE name = 'payments'")
        .get() === undefined;
    this.db.exec(SCHEMA);
    this.#upgrade(fresh);
  }

  #upgrade(fresh: boolean): void {
    const { user_version: from } = this.db
      .prepare('PRAGMA user_version')
      .get() as { user_version: number };
    if (from >= VERSION) return;
    this.transaction(() => {
      if (!fresh && from < 1) {
        this.db.exec(
          'ALTER TABLE payments ADD COLUMN foreignCents INTEGER; ALTER TABLE payments ADD COLUMN foreignCurrency TEXT;',
        );
        this.db.exec(
          "DELETE FROM cursors WHERE key = 'bank'; UPDATE payments SET firstSeen = 0, lastSeen = 0;",
        );
      }
      if (from < 2) {
        this.db.exec(`UPDATE items SET state = 'queued', attempts = 0 WHERE state IN ('read', 'waiting_user')
          AND id IN (SELECT itemId FROM readings WHERE json_type(reading, '$.facts') IS NULL)`);
      }
      this.db.exec(`PRAGMA user_version = ${VERSION}`);
    });
  }

  close(): void {
    if (this.db.isOpen) this.db.close();
  }

  transaction<T>(work: () => T): T {
    this.db.exec('BEGIN');
    try {
      const result = work();
      this.db.exec('COMMIT');
      return result;
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }

  upsert(i: Item): void {
    this.#insert('REPLACE', i);
  }

  get(id: string): Item | null {
    const row = this.db.prepare('SELECT * FROM items WHERE id = ?').get(id) as
      | Row
      | undefined;
    return row ? fromRow(row) : null;
  }

  has(id: string): boolean {
    return (
      this.db.prepare('SELECT 1 FROM items WHERE id = ?').get(id) !== undefined
    );
  }

  byState(...states: ItemState[]): Item[] {
    const marks = states.map(() => '?').join(', ');
    const rows = this.db
      .prepare(
        `SELECT * FROM items WHERE state IN (${marks}) ORDER BY priority, occurredAt DESC, id`,
      )
      .all(...states);
    return (rows as Row[]).map(fromRow);
  }

  count(...states: ItemState[]): number {
    const marks = states.map(() => '?').join(', ');
    return (
      this.db
        .prepare(`SELECT count(*) AS n FROM items WHERE state IN (${marks})`)
        .get(...states) as { n: number }
    ).n;
  }

  any(...states: ItemState[]): boolean {
    const marks = states.map(() => '?').join(', ');
    return (
      this.db
        .prepare(`SELECT 1 FROM items WHERE state IN (${marks}) LIMIT 1`)
        .get(...states) !== undefined
    );
  }

  next(except: string[] = []): Item | null {
    return this.#waiting(['queued', 'unskimmed'], except, 1)[0] ?? null;
  }

  nextToSkim(except: string[], limit: number): Item[] {
    return this.#waiting(['unskimmed'], except, limit);
  }

  #waiting(states: ItemState[], except: string[], limit: number): Item[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM items WHERE state IN (${states.map(() => '?').join(', ')}) AND id NOT IN (SELECT value FROM json_each(?))
       ORDER BY priority, state = 'unskimmed', occurredAt DESC, id LIMIT ?`,
      )
      .all(...states, JSON.stringify(except), limit) as Row[];
    return rows.map(fromRow);
  }

  finish(item: Item, reading: Reading | null): void {
    this.transaction(() => {
      this.upsert(item);
      if (reading)
        this.db
          .prepare('INSERT OR REPLACE INTO readings VALUES (?, ?, ?)')
          .run(item.id, reading.kind, JSON.stringify(reading));
    });
  }

  reading(itemId: string): Reading | null {
    const row = this.db
      .prepare('SELECT reading FROM readings WHERE itemId = ?')
      .get(itemId) as { reading: string } | undefined;
    return row ? (JSON.parse(row.reading) as Reading) : null;
  }

  saveBody(itemId: string, { text, files }: Body): void {
    this.db
      .prepare('INSERT OR REPLACE INTO bodies VALUES (?, ?, ?)')
      .run(itemId, text, JSON.stringify(files));
  }

  body(itemId: string): Body | null {
    const row = this.db
      .prepare('SELECT text, files FROM bodies WHERE itemId = ?')
      .get(itemId) as { text: string; files: string } | undefined;
    return row
      ? { text: row.text, files: JSON.parse(row.files) as Body['files'] }
      : null;
  }

  billSenders(): Set<string> {
    const rows = this.db
      .prepare(
        "SELECT DISTINCT sender FROM items JOIN readings ON itemId = id WHERE kind <> 'other' AND sender IS NOT NULL",
      )
      .all() as { sender: string }[];
    return new Set(rows.map((r) => addressOf(r.sender)));
  }

  recent(limit: number): Item[] {
    return (
      this.db
        .prepare('SELECT * FROM items ORDER BY occurredAt DESC, id LIMIT ?')
        .all(limit) as Row[]
    ).map(fromRow);
  }

  paymentCount(): number {
    return (
      this.db.prepare('SELECT count(*) AS n FROM payments').get() as {
        n: number;
      }
    ).n;
  }

  moneyCount(): number {
    return (
      this.db
        .prepare(
          "SELECT count(*) AS n FROM items JOIN readings ON itemId = id WHERE source = 'mail' AND kind <> 'other'",
        )
        .get() as { n: number }
    ).n;
  }

  mailRead(): number {
    return (
      this.db
        .prepare(
          "SELECT count(*) AS n FROM items WHERE source = 'mail' AND state IN ('read', 'skipped', 'waiting_user', 'needs_look')",
        )
        .get() as { n: number }
    ).n;
  }

  mailCount(): number {
    return (
      this.db
        .prepare("SELECT count(*) AS n FROM items WHERE source = 'mail'")
        .get() as { n: number }
    ).n;
  }

  counts(): { read: number; total: number } {
    const row = this.db
      .prepare(
        "SELECT count(*) AS total, coalesce(sum(state IN ('read', 'skipped', 'waiting_user', 'needs_look')), 0) AS read FROM items",
      )
      .get() as { total: number; read: number };
    return { read: row.read, total: row.total };
  }

  cursor(key: string): string | null {
    const row = this.db
      .prepare('SELECT value FROM cursors WHERE key = ?')
      .get(key) as { value: string } | undefined;
    return row?.value ?? null;
  }

  savePage(items: Item[], key: string, cursor: string): void {
    this.transaction(() => {
      for (const i of items) this.#insert('IGNORE', i);
      this.db
        .prepare('INSERT OR REPLACE INTO cursors VALUES (?, ?)')
        .run(key, cursor);
    });
  }

  recordFiles(itemId: string, hashes: string[]): void {
    this.transaction(() => {
      for (const h of hashes)
        this.db
          .prepare('INSERT OR IGNORE INTO files VALUES (?, ?)')
          .run(h, itemId);
      const mine = this.#filesOf(itemId);
      if (mine.size === 0) return;
      const others = this.db
        .prepare(
          'SELECT DISTINCT itemId FROM files WHERE itemId <> ? AND hash IN (SELECT hash FROM files WHERE itemId = ?)',
        )
        .all(itemId, itemId) as { itemId: string }[];
      for (const o of others) this.#compare(itemId, o.itemId);
    });
  }

  evidence(): Evidence[] {
    const rows = this.db
      .prepare(
        `SELECT id, occurredAt, sender, title, reading FROM items JOIN readings ON itemId = id
       WHERE duplicateOf IS NULL AND state IN ('read', 'waiting_user', 'needs_look') ORDER BY occurredAt, id`,
      )
      .all() as {
      id: string;
      occurredAt: number;
      sender: string | null;
      title: string;
      reading: string;
    }[];
    return rows.flatMap((r) => {
      const { kind, facts, doubtful } = JSON.parse(r.reading) as Reading;
      return facts && kind !== 'other'
        ? [
            {
              itemId: r.id,
              at: r.occurredAt,
              from: r.sender,
              title: r.title,
              kind,
              facts,
              doubtful: doubtful ?? false,
            },
          ]
        : [];
    });
  }

  nowIs(): (id: string) => string {
    const items = this.db
      .prepare(
        'SELECT id, duplicateOf AS now FROM items WHERE duplicateOf IS NOT NULL',
      )
      .all() as { id: string; now: string }[];
    const payments = this.db
      .prepare(
        'SELECT id, replacedBy AS now FROM payments WHERE replacedBy IS NOT NULL',
      )
      .all() as { id: string; now: string }[];
    const known = new Map([...items, ...payments].map((r) => [r.id, r.now]));
    return (id) => known.get(id) ?? id;
  }

  conversation(id: string): Post[] {
    return this.db
      .prepare(
        `SELECT id AS itemId, occurredAt AS at, sender AS "from", title, state NOT IN (${OUTSTANDING.map((s) => `'${s}'`).join(', ')}) AS read
       FROM items WHERE source = 'mail' AND json_extract(meta, '$.threadId') = ? ORDER BY occurredAt, id`,
      )
      .all(id)
      .map((r) => ({ ...r, read: r.read === 1 }) as Post);
  }

  unreadable(): string[] {
    const rows = this.db
      .prepare(
        "SELECT id FROM items WHERE state = 'needs_look' AND duplicateOf IS NULL AND id NOT IN (SELECT itemId FROM readings) ORDER BY id",
      )
      .all() as { id: string }[];
    return rows.map((r) => r.id);
  }

  choices(): Choice[] {
    return (
      this.db.prepare('SELECT choice FROM choices ORDER BY id').all() as {
        choice: string;
      }[]
    ).map((r) => JSON.parse(r.choice) as Choice);
  }

  addChoice(c: Choice): void {
    this.db
      .prepare('INSERT INTO choices (choice) VALUES (?)')
      .run(JSON.stringify(c));
  }

  verdicts(): Map<string, { at: number; verdict: Verdict }> {
    const rows = this.db
      .prepare('SELECT key, at, verdict FROM verdicts')
      .all() as { key: string; at: number; verdict: string }[];
    return new Map(
      rows.map((r) => [
        r.key,
        { at: r.at, verdict: JSON.parse(r.verdict) as Verdict },
      ]),
    );
  }

  saveVerdict(key: string, at: number, verdict: Verdict): void {
    this.db
      .prepare('INSERT OR REPLACE INTO verdicts VALUES (?, ?, ?)')
      .run(key, at, JSON.stringify(verdict));
  }

  kinds(): SavedKind[] {
    const rows = this.db
      .prepare('SELECT id, anchors, kind, withMail FROM kinds ORDER BY id')
      .all() as Row[];
    return rows.map(
      ({ id, anchors, kind, withMail }) =>
        ({
          id,
          anchors: JSON.parse(String(anchors)),
          kind,
          withMail: withMail === 1,
        }) as SavedKind,
    );
  }

  addKinds(list: NewKind[]): void {
    this.transaction(() => {
      const add = this.db.prepare(
        'INSERT INTO kinds (anchors, kind, withMail) VALUES (?, ?, ?)',
      );
      for (const k of list)
        add.run(JSON.stringify(k.anchors), k.kind, k.withMail ? 1 : 0);
    });
  }

  saveKindAnchors(list: { id: number; anchors: string[] }[]): void {
    this.transaction(() => {
      const save = this.db.prepare('UPDATE kinds SET anchors = ? WHERE id = ?');
      for (const k of list) save.run(JSON.stringify(k.anchors), k.id);
    });
  }

  logos(): SavedLogo[] {
    const rows = this.db
      .prepare(
        'SELECT id, anchors, colour, mark, chosenBy FROM logos ORDER BY id',
      )
      .all() as Row[];
    return rows.map(
      ({ id, anchors, colour, mark, chosenBy }) =>
        ({
          id,
          anchors: JSON.parse(String(anchors)),
          colour,
          mark: mark === null ? null : JSON.parse(String(mark)),
          by: chosenBy,
        }) as SavedLogo,
    );
  }

  addLogos(list: NewLogo[]): void {
    this.transaction(() => {
      const add = this.db.prepare(
        'INSERT INTO logos (anchors, colour, mark, chosenBy) VALUES (?, ?, ?, ?)',
      );
      for (const l of list)
        add.run(
          JSON.stringify(l.anchors),
          l.colour,
          l.mark && JSON.stringify(l.mark),
          l.by,
        );
    });
  }

  saveAnchors(list: { id: number; anchors: string[] }[]): void {
    this.transaction(() => {
      const save = this.db.prepare('UPDATE logos SET anchors = ? WHERE id = ?');
      for (const l of list) save.run(JSON.stringify(l.anchors), l.id);
    });
  }

  saveMark(id: number, mark: Mark): void {
    this.db
      .prepare("UPDATE logos SET mark = ? WHERE id = ? AND chosenBy = 'model'")
      .run(JSON.stringify(mark), id);
  }

  payments(): Payment[] {
    return this.#payments('ORDER BY createdAt DESC, id');
  }

  heldNotSeenIn(check: number): Payment[] {
    return this.#payments("WHERE status = 'held' AND lastSeen <> ?", check);
  }

  paymentsFirstSeenAfter(check: number): Payment[] {
    return this.#payments(
      "WHERE firstSeen > ? AND status <> 'withdrawn' AND id NOT IN (SELECT replacedBy FROM payments WHERE replacedBy IS NOT NULL)",
      check,
    );
  }

  withdrawnAlone(): (Payment & { payment: Payment; lastSeen: number })[] {
    return this.#payments(
      "WHERE status = 'withdrawn' AND replacedBy IS NULL",
    ).map((payment) => {
      const row = this.db
        .prepare('SELECT lastSeen FROM payments WHERE id = ?')
        .get(payment.id) as { lastSeen: number };
      return { ...payment, payment, lastSeen: row.lastSeen };
    });
  }

  savePayments(
    payments: Payment[],
    check: number | null,
    key?: string,
    cursor?: string,
  ): void {
    const set = PAYMENT.split(', ')
      .slice(1)
      .map((c) => `${c} = excluded.${c}`)
      .join(', ');
    this.transaction(() => {
      for (const p of payments) {
        this.db
          .prepare(
            `INSERT INTO payments (${PAYMENT}, firstSeen, lastSeen) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (id) DO UPDATE SET ${set}${check === null ? '' : ', lastSeen = excluded.lastSeen'}`,
          )
          .run(
            p.id,
            p.status,
            p.cents,
            p.heldCents,
            p.description,
            p.createdAt,
            p.settledAt,
            p.replacedBy,
            p.cardSuffix,
            p.foreign?.cents ?? null,
            p.foreign?.currency ?? null,
            check ?? 0,
            check ?? 0,
          );
      }
      if (key !== undefined && cursor !== undefined)
        this.db
          .prepare('INSERT OR REPLACE INTO cursors VALUES (?, ?)')
          .run(key, cursor);
    });
  }

  #payments(where: string, ...args: number[]): Payment[] {
    return this.db
      .prepare(`SELECT ${PAYMENT} FROM payments ${where}`)
      .all(...args)
      .map((r) => {
        const { foreignCents, foreignCurrency, ...rest } = r as Row;
        return {
          ...rest,
          foreign:
            foreignCurrency === null
              ? null
              : { cents: foreignCents, currency: foreignCurrency },
        };
      }) as unknown as Payment[];
  }

  #compare(a: string, b: string): void {
    const [x, y] = [this.get(a), this.get(b)];
    if (!x || !y || x.duplicateOf || y.duplicateOf) return;
    const [fx, fy] = [this.#filesOf(a), this.#filesOf(b)];
    const same = fx.size === fy.size && fx.isSubsetOf(fy);
    let copy: Item | null = null;
    if (x.source === 'document' && y.source === 'mail' && fx.isSubsetOf(fy))
      copy = x;
    else if (
      y.source === 'document' &&
      x.source === 'mail' &&
      fy.isSubsetOf(fx)
    )
      copy = y;
    else if (same)
      copy =
        x.occurredAt > y.occurredAt ||
        (x.occurredAt === y.occurredAt && x.id > y.id)
          ? x
          : y;
    if (copy) this.upsert({ ...copy, duplicateOf: copy === x ? y.id : x.id });
  }

  #filesOf(itemId: string): Set<string> {
    const rows = this.db
      .prepare('SELECT hash FROM files WHERE itemId = ?')
      .all(itemId) as { hash: string }[];
    return new Set(rows.map((r) => r.hash));
  }

  #insert(otherwise: 'REPLACE' | 'IGNORE', i: Item): void {
    const clash =
      otherwise === 'REPLACE'
        ? `DO UPDATE SET ${COLUMNS.slice(1)
            .map((c) => `${c} = excluded.${c}`)
            .join(', ')}`
        : 'DO NOTHING';
    this.db
      .prepare(
        `INSERT INTO items (${COLUMNS.join(', ')}) VALUES (${COLUMNS.map(() => '?').join(', ')}) ON CONFLICT (id) ${clash}`,
      )
      .run(
        i.id,
        i.source,
        i.externalId,
        i.contentHash,
        i.occurredAt,
        i.receivedAt,
        i.title,
        i.from,
        i.state,
        i.priority,
        i.attempts,
        i.processedAt,
        i.deadline,
        i.late ? 1 : 0,
        i.duplicateOf,
        JSON.stringify(i.meta),
      );
  }
}

function fromRow(r: Row): Item {
  const { sender, late, meta, ...rest } = r;
  return {
    ...rest,
    from: sender,
    late: late === 1,
    meta: JSON.parse(String(meta)),
  } as unknown as Item;
}
