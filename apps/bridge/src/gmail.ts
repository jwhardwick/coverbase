import { type FetchMessageObject, ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import { type Say, seconds } from './narrate.ts';
import {
  type Attachment,
  headOf,
  type Message,
  messageOf,
} from './translate.ts';

const PAGE = 100;
const KEPT = 300;
const SEARCH_KEPT_MS = 10 * 60_000;
const GATHER_MS = 25;
const THROTTLE_SAID_EVERY_MS = 10 * 60_000;
const WHOLE = { uid: true, source: true, threadId: true, internalDate: true };
const HEAD = {
  uid: true,
  threadId: true,
  internalDate: true,
  envelope: true,
  headers: ['list-unsubscribe'],
};
const HEADS_KEPT = 5000;
const CONNECTIONS = 6;

type Found = { message: Message; files: Attachment[] };
type Waiting = PromiseWithResolvers<Found | undefined>;

export type Ref = { id: string; threadId: string };
export type Mailbox = {
  profile(): Promise<{ emailAddress: string; historyId: string }>;
  search(
    q: string,
    before: number | null,
    size: number,
  ): Promise<{ messages: Ref[]; nextPageToken?: string }>;
  history(
    marker: string,
    after: number | null,
  ): Promise<{
    added: Ref[];
    historyId: string;
    nextPageToken?: string;
  } | null>;
  message(
    id: string,
  ): Promise<{ message: Message; files: Attachment[] } | null>;
  head(id: string): Promise<Message | null>;
};

type Slot = { client: ImapFlow | null; opening: Promise<ImapFlow> | null };

const refOf = (uid: number): Ref => ({
  id: String(uid),
  threadId: String(uid),
});

export class Gmail implements Mailbox {
  #auth: { user: string; pass: string };
  #validity = '';
  #kept = new Map<number, Found>();
  #heads = new Map<number, Message>();
  #headComing = new Map<number, Promise<Message | undefined>>();
  #headWanted = new Map<number, PromiseWithResolvers<Message | undefined>>();
  #headGathering: NodeJS.Timeout | null = null;
  #coming = new Map<number, Promise<Found | undefined>>();
  #searches = new Map<string, { at: number; uids: number[] }>();
  #wanted = new Map<number, Waiting>();
  #gathering: NodeJS.Timeout | null = null;
  #say: Say;
  #throttleSaidAt = 0;
  #slots: Slot[] = Array.from({ length: CONNECTIONS }, () => ({
    client: null,
    opening: null,
  }));
  #turn = 0;
  #signingIn = false;

  constructor(auth: { user: string; pass: string }, say: Say = () => {}) {
    this.#auth = auth;
    this.#say = say;
  }

  #heard = (entry: { msg?: unknown }): void => {
    if (typeof entry?.msg !== 'string' || !entry.msg.includes('[THROTTLED]'))
      return;
    const now = Date.now();
    if (now - this.#throttleSaidAt < THROTTLE_SAID_EVERY_MS) return;
    this.#throttleSaidAt = now;
    this.#say(
      'Gmail: is throttling this account because a lot was downloaded today. Each request waits about 10s. It lifts by itself, usually within a day',
    );
  };

  #open(): Promise<ImapFlow> {
    const slot = this.#slots[this.#turn++ % this.#slots.length]!;
    if (slot.client?.usable) return Promise.resolve(slot.client);
    slot.opening ??= this.#connect(slot).finally(() => {
      slot.opening = null;
    });
    return slot.opening;
  }

  async #connect(slot: Slot): Promise<ImapFlow> {
    const client = new ImapFlow({
      host: 'imap.gmail.com',
      port: 993,
      secure: true,
      auth: this.#auth,
      logger: {
        debug: this.#heard,
        info: this.#heard,
        warn: this.#heard,
        error: this.#heard,
      },
    });
    client.on('error', (e: Error) =>
      this.#say(`Gmail: connection error, ${e.message}`),
    );
    client.on('close', () => {
      if (slot.client === client) slot.client = null;
    });
    const first = !this.#validity && !this.#signingIn;
    this.#signingIn = true;
    const at = Date.now();
    if (first) this.#say('Gmail: signing in');
    await client.connect();
    const all = (await client.list()).find((b) => b.specialUse === '\\All');
    if (!all)
      throw new Error(
        'no All Mail folder: in Gmail settings, under Labels, tick "Show in IMAP" for All Mail',
      );
    const box = await client.mailboxOpen(all.path, { readOnly: true });
    if (this.#validity && this.#validity !== String(box.uidValidity)) {
      this.#kept.clear();
      this.#heads.clear();
      this.#searches.clear();
    }
    this.#validity = String(box.uidValidity);
    slot.client = client;
    if (first)
      this.#say(
        `Gmail: signed in, ${box.exists} emails in All Mail (${seconds(Date.now() - at)})`,
      );
    return client;
  }

  #marker(uid: number): string {
    return `${this.#validity}-${uid}`;
  }

  async #uids(query: Parameters<ImapFlow['search']>[0]): Promise<number[]> {
    const found = await (await this.#open()).search(query, { uid: true });
    return Array.isArray(found) ? found : [];
  }

  async profile(): Promise<{ emailAddress: string; historyId: string }> {
    const last = await (await this.#open()).fetchOne('*', { uid: true });
    return {
      emailAddress: this.#auth.user,
      historyId: this.#marker(last ? last.uid : 0),
    };
  }

  async search(
    q: string,
    before: number | null,
    size: number,
  ): Promise<{ messages: Ref[]; nextPageToken?: string }> {
    const uids = (await this.#searched(q, before === null)).filter(
      (u) => before === null || u < before,
    );
    const page = uids.slice(0, Math.min(PAGE, size));
    this.#headAhead(page);
    return {
      messages: page.map(refOf),
      ...(uids.length > page.length
        ? { nextPageToken: String(page.at(-1)) }
        : {}),
    };
  }

  async history(
    marker: string,
    after: number | null,
  ): Promise<{
    added: Ref[];
    historyId: string;
    nextPageToken?: string;
  } | null> {
    await this.#open();
    const [validity, start] = marker.split('-');
    const since = Number(start);
    if (validity !== this.#validity || !Number.isInteger(since) || since < 0)
      return null;
    const from = Math.max(since, after ?? 0);
    const uids = (await this.#uids({ uid: `${from + 1}:*` }))
      .filter((u) => u > from)
      .sort((a, b) => a - b);
    const page = uids.slice(0, PAGE);
    const end = page.at(-1) ?? from;
    this.#headAhead(page);
    return {
      added: page.map(refOf),
      historyId: this.#marker(end),
      ...(uids.length > page.length ? { nextPageToken: String(end) } : {}),
    };
  }

  async #searched(q: string, fresh: boolean): Promise<number[]> {
    const now = Date.now();
    const kept = this.#searches.get(q);
    if (!fresh && kept && now - kept.at < SEARCH_KEPT_MS) return kept.uids;
    const uids = (await this.#uids({ gmraw: q })).sort((a, b) => b - a);
    this.#searches.set(q, { at: now, uids });
    return uids;
  }

  #fetchAhead(uids: number[]): void {
    for (const u of uids) {
      if (this.#kept.has(u) || this.#coming.has(u)) continue;
      const w = Promise.withResolvers<Found | undefined>();
      w.promise.catch(() => {});
      this.#coming.set(u, w.promise);
      this.#wanted.set(u, w);
    }
    if (this.#wanted.size && !this.#gathering)
      this.#gathering = setTimeout(() => void this.#fetchWanted(), GATHER_MS);
  }

  async #fetchWanted(): Promise<void> {
    this.#gathering = null;
    const waiting = new Map(this.#wanted);
    this.#wanted.clear();
    const at = Date.now();
    let got = 0;
    try {
      const client = await this.#open();
      for await (const m of client.fetch([...waiting.keys()].join(','), WHOLE, {
        uid: true,
      })) {
        waiting.get(m.uid)?.resolve(await this.#keep(m));
        waiting.delete(m.uid);
        this.#coming.delete(m.uid);
        got++;
      }
      this.#say(
        `Gmail: downloaded ${got} ${got === 1 ? 'email' : 'emails'} (${seconds(Date.now() - at)})`,
      );
    } catch (e) {
      this.#say(
        `Gmail: download failed, ${e instanceof Error ? e.message : String(e)}`,
      );
      for (const w of waiting.values()) w.reject(e);
    } finally {
      for (const [u, w] of waiting) {
        w.resolve(undefined);
        this.#coming.delete(u);
      }
    }
  }

  async #keep(m: FetchMessageObject): Promise<Found | undefined> {
    if (!m.source) return undefined;
    const at = m.internalDate ? new Date(m.internalDate).getTime() : Number.NaN;
    const parsed = await simpleParser(m.source);
    const found = messageOf(
      m.uid,
      m.threadId,
      Number.isNaN(at) ? (parsed.date?.getTime() ?? 0) : at,
      parsed,
    );
    this.#kept.set(m.uid, found);
    if (this.#kept.size > KEPT)
      this.#kept.delete(this.#kept.keys().next().value!);
    return found;
  }

  #headAhead(uids: number[]): void {
    for (const u of uids) {
      if (this.#heads.has(u) || this.#headComing.has(u)) continue;
      const w = Promise.withResolvers<Message | undefined>();
      w.promise.catch(() => {});
      this.#headComing.set(u, w.promise);
      this.#headWanted.set(u, w);
    }
    if (this.#headWanted.size && !this.#headGathering)
      this.#headGathering = setTimeout(
        () => void this.#fetchHeads(),
        GATHER_MS,
      );
  }

  async #fetchHeads(): Promise<void> {
    this.#headGathering = null;
    const waiting = new Map(this.#headWanted);
    this.#headWanted.clear();
    try {
      const client = await this.#open();
      for await (const m of client.fetch([...waiting.keys()].join(','), HEAD, {
        uid: true,
      })) {
        waiting.get(m.uid)?.resolve(this.#keepHead(m));
        waiting.delete(m.uid);
        this.#headComing.delete(m.uid);
      }
    } catch (e) {
      this.#say(
        `Gmail: could not list mail, ${e instanceof Error ? e.message : String(e)}`,
      );
      for (const w of waiting.values()) w.reject(e);
    } finally {
      for (const [u, w] of waiting) {
        w.resolve(undefined);
        this.#headComing.delete(u);
      }
    }
  }

  #keepHead(m: FetchMessageObject): Message {
    const at = m.internalDate ? new Date(m.internalDate).getTime() : Number.NaN;
    const head = headOf(
      m.uid,
      m.threadId,
      Number.isNaN(at) ? new Date(m.envelope?.date ?? 0).getTime() || 0 : at,
      m.envelope ?? {},
      m.headers?.toString('utf8') ?? '',
    );
    this.#heads.set(m.uid, head);
    if (this.#heads.size > HEADS_KEPT)
      this.#heads.delete(this.#heads.keys().next().value!);
    return head;
  }

  async head(id: string): Promise<Message | null> {
    const uid = Number(id);
    if (!Number.isInteger(uid) || uid <= 0) return null;
    const kept = this.#heads.get(uid) ?? this.#kept.get(uid)?.message;
    if (kept) return kept;
    this.#headAhead([uid]);
    return (await this.#headComing.get(uid)) ?? this.#heads.get(uid) ?? null;
  }

  async message(
    id: string,
  ): Promise<{ message: Message; files: Attachment[] } | null> {
    const uid = Number(id);
    if (!Number.isInteger(uid) || uid <= 0) return null;
    const kept = this.#kept.get(uid);
    if (kept) return kept;
    this.#fetchAhead([uid]);
    return (await this.#coming.get(uid)) ?? this.#kept.get(uid) ?? null;
  }
}
