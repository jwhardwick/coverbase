import { createHash } from 'node:crypto';
import type { AppClock } from '../clock.ts';
import type { Config } from '../config.ts';
import { fetchOk, getJson, HttpError } from '../http.ts';
import type { Found, Lookup } from '../loop/lookup.ts';
import { LOOKED_FOR } from '../sorter.ts';
import type { Item, Store } from '../store.ts';
import { differs, htmlToText } from '../text.ts';

export type AttachmentInfo = { id: string; filename: string; mimeType: string };
export type MailBody = {
  text: string;
  html: string | null;
  chosen: 'text' | 'html';
  attachments: AttachmentInfo[];
};
export type MailFile = { filename: string; bytes: Uint8Array };
export type Outgoing = {
  clientId: string;
  to: string;
  subject: string;
  text: string;
  threadId?: string;
};

type Ref = { id: string; threadId: string };
type Message = Ref & {
  internalDate: number;
  payload: {
    headers: Record<string, string>;
    text?: string | null;
    html?: string | null;
    attachments?: (AttachmentInfo & { size: number })[];
  };
};
type Cursor = {
  phase: 'recent' | 'older' | 'changes';
  token: string | null;
  marker: string;
  cutoff: string;
  me: string;
  at?: number;
};

const RECENT_DAYS = 45;
const BILLS = LOOKED_FOR.join(' OR ');
const SHOWN = 8;
const LOOKUP_MS = 60_000;
const WHOLE_MS = 120_000;
const SHORT_CHARS = 2500;
const WHOLE_CHARS = 24_000;
const AT_ONCE = 8;
const SEND_TRIES = 4;
const SNIPPET = 300;
const DAY = 24 * 3600_000;

export class MailConnector implements Lookup {
  #url: string;
  #store: Store;
  #clock: AppClock;
  #lastChecked: number | null = null;
  #failing = false;
  #running: Promise<void> | null = null;
  #stopping = new AbortController();

  constructor(config: Config, store: Store, clock: AppClock) {
    this.#url = config.mailUrl;
    this.#store = store;
    this.#clock = clock;
  }

  status(): { lastChecked: number | null; failing: boolean } {
    return { lastChecked: this.#lastChecked, failing: this.#failing };
  }

  stop(): void {
    this.#stopping.abort();
  }

  #json<T>(path: string, timeoutMs?: number): Promise<T> {
    return getJson<T>(
      this.#url + path,
      this.#clock,
      this.#stopping.signal,
      timeoutMs,
    );
  }

  sync(): Promise<void> {
    this.#running ??= this.#sync().finally(() => {
      this.#running = null;
    });
    return this.#running;
  }

  async #sync(): Promise<void> {
    const at = this.#clock.now();
    try {
      let cursor = await this.#start();
      for (let more = true; more; ) {
        [cursor, more] =
          cursor.phase === 'changes'
            ? await this.#changes(cursor)
            : await this.#backfill(cursor);
      }
      this.#lastChecked = at;
      this.#failing = false;
    } catch {
      this.#failing = true;
    }
  }

  async #start(): Promise<Cursor> {
    const saved = this.#store.cursor('mail');
    return saved ? (JSON.parse(saved) as Cursor) : this.#begin();
  }

  async #begin(since = Infinity): Promise<Cursor> {
    const { historyId, emailAddress } = await this.#json<{
      historyId: string;
      emailAddress: string;
    }>('/profile');
    const cutoff = dayOf(
      Math.min(this.#clock.now() - RECENT_DAYS * DAY, since - DAY),
    );
    return {
      phase: 'recent',
      token: null,
      marker: historyId,
      cutoff,
      me: emailAddress,
    };
  }

  async #backfill(c: Cursor): Promise<[Cursor, boolean]> {
    if (c.phase !== 'recent')
      return [{ ...c, token: null, phase: 'changes' }, true];
    const q = `(${BILLS}) after:${c.cutoff}`;
    const page = await this.#json<{ messages: Ref[]; nextPageToken?: string }>(
      `/messages?q=${encodeURIComponent(q)}${c.token ? `&pageToken=${c.token}` : ''}`,
    );
    const next: Cursor = page.nextPageToken
      ? { ...c, token: page.nextPageToken }
      : { ...c, token: null, phase: 'changes' };
    await this.#save(page.messages, next);
    return [next, true];
  }

  async #changes(c: Cursor): Promise<[Cursor, boolean]> {
    let page: { added: Ref[]; historyId: string; nextPageToken?: string };
    try {
      page = await this.#json(
        `/history?startHistoryId=${c.marker}${c.token ? `&pageToken=${c.token}` : ''}`,
      );
    } catch (e) {
      if (e instanceof HttpError && e.status === 404)
        return [
          await this.#begin(
            c.at ?? Date.parse(c.cutoff.replaceAll('/', '-')) + DAY,
          ),
          true,
        ];
      throw e;
    }
    const next: Cursor = page.nextPageToken
      ? { ...c, token: page.nextPageToken }
      : { ...c, token: null, marker: page.historyId, at: this.#clock.now() };
    await this.#save(page.added, next);
    return [next, page.nextPageToken !== undefined];
  }

  async #save(refs: Ref[], cursor: Cursor): Promise<void> {
    const fresh = refs.filter((r) => !this.#store.has(`mail:${r.id}`));
    const items: Item[] = [];
    for (let i = 0; i < fresh.length; i += AT_ONCE) {
      const batch = await Promise.all(
        fresh.slice(i, i + AT_ONCE).map((r) => this.#stillThere(r.id)),
      );
      for (const m of batch) if (m) items.push(this.#item(m, cursor.me));
    }
    this.#store.savePage(items, 'mail', JSON.stringify(cursor));
  }

  async #stillThere(id: string, timeoutMs?: number): Promise<Message | null> {
    try {
      return await this.#json<Message>(
        `/messages/${id}?format=metadata`,
        timeoutMs,
      );
    } catch (e) {
      if (e instanceof HttpError && e.status === 404) return null;
      throw e;
    }
  }

  #item(m: Message, me: string): Item {
    const { headers, attachments = [], text = null, html = null } = m.payload;
    const now = this.#clock.now();
    const mine = (headers.From ?? '').includes(me);
    return {
      id: `mail:${m.id}`,
      source: 'mail',
      externalId: m.id,
      contentHash: '',
      occurredAt: m.internalDate,
      receivedAt: now,
      title: headers.Subject ?? '',
      from: headers.From ?? null,
      state: mine ? 'read' : 'headers',
      priority: 0,
      attempts: 0,
      processedAt: mine ? now : null,
      deadline: null,
      late: false,
      duplicateOf: null,
      meta: {
        headers,
        hasAttachment: attachments.length > 0,
        threadId: m.threadId,
        snippet: words(text, html).text.replace(/\s+/g, ' ').slice(0, SNIPPET),
      },
    };
  }

  #message(id: string): Promise<Message> {
    return this.#json<Message>(`/messages/${id}`, WHOLE_MS);
  }

  async search(query: string): Promise<{ total: number; mails: Found[] }> {
    const page = await this.#json<{ messages: Ref[]; nextPageToken?: string }>(
      `/messages?q=${encodeURIComponent(query)}&maxResults=${SHOWN}`,
      LOOKUP_MS,
    );
    const mails = (
      await Promise.all(
        page.messages.map((r) => this.#stillThere(r.id, LOOKUP_MS)),
      )
    )
      .filter((m) => m !== null)
      .map(found);
    return { total: page.nextPageToken ? Infinity : mails.length, mails };
  }

  async read(
    id: string,
    whole = false,
  ): Promise<(Found & { text: string; at: number }) | null> {
    if (!/^[\w-]+$/.test(id)) return null;
    let m: Message;
    try {
      m = await this.#message(id);
    } catch (e) {
      if (e instanceof HttpError && e.status === 404) return null;
      throw e;
    }
    const { text = null, html = null } = m.payload;
    return {
      ...found(m),
      at: m.internalDate,
      text: words(text, html)
        .text.replace(/\s+/g, ' ')
        .slice(0, whole ? WHOLE_CHARS : SHORT_CHARS),
    };
  }

  async want(ids: string[]): Promise<void> {
    const me = (
      JSON.parse(this.#store.cursor('mail') ?? '{}') as Partial<Cursor>
    ).me;
    const fresh = ids.filter((id) => !this.#store.has(`mail:${id}`));
    if (fresh.length === 0 && ids.every((id) => !this.#waits(id))) return;
    const messages = await Promise.all(
      fresh.map((id) => this.#stillThere(id, LOOKUP_MS)),
    );
    this.#store.transaction(() => {
      for (const m of messages)
        if (m && !this.#store.has(`mail:${m.id}`))
          this.#store.upsert(this.#item(m, me ?? '\u0000'));
      for (const id of ids) {
        const item = this.#store.get(`mail:${id}`);
        if (item?.state === 'headers' || item?.state === 'skipped')
          this.#store.upsert({ ...item, state: 'queued', priority: 1 });
      }
    });
  }

  #waits(id: string): boolean {
    const state = this.#store.get(`mail:${id}`)?.state;
    return state === 'headers' || state === 'skipped';
  }

  async body(externalId: string): Promise<MailBody> {
    const {
      text = null,
      html = null,
      attachments = [],
    } = (await this.#message(externalId)).payload;
    const body: MailBody = {
      ...words(text, html),
      html,
      attachments: attachments.map(({ id, filename, mimeType }) => ({
        id,
        filename,
        mimeType,
      })),
    };
    this.#store.saveBody(`mail:${externalId}`, {
      text: body.text,
      files: body.attachments
        .filter(mayBePdf)
        .map(({ id, filename }) => ({ id, filename })),
    });
    return body;
  }

  async attachment(
    externalId: string,
    attachmentId: string,
  ): Promise<Uint8Array> {
    const r = await fetchOk(
      `${this.#url}/messages/${externalId}/attachments/${attachmentId}`,
      this.#clock,
      {},
      WHOLE_MS,
    );
    return new Uint8Array(await r.arrayBuffer());
  }

  async files(externalId: string, body?: MailBody): Promise<MailFile[]> {
    const { attachments } = body ?? (await this.body(externalId));
    const files: MailFile[] = [];
    for (const a of attachments) {
      if (!mayBePdf(a)) continue;
      const bytes = await this.attachment(externalId, a.id);
      if (isPdf(bytes)) files.push({ filename: a.filename, bytes });
    }
    this.#store.recordFiles(
      `mail:${externalId}`,
      files.map((f) => hashOf(f.bytes)),
    );
    return files;
  }

  async send(m: Outgoing): Promise<{ id: string }> {
    for (let attempt = 1; ; attempt++) {
      try {
        const r = await fetchOk(`${this.#url}/messages/send`, this.#clock, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(m),
        });
        const { id } = (await r.json()) as { id: string };
        return { id };
      } catch (e) {
        if ((e instanceof HttpError && e.status < 500) || attempt >= SEND_TRIES)
          throw e;
        await this.#clock.delay(200 * 2 ** attempt);
      }
    }
  }
}

function found(m: Message): Found {
  return {
    id: m.id,
    date: dayOf(m.internalDate).replaceAll('/', '-'),
    from: m.payload.headers.From ?? '',
    subject: (m.payload.headers.Subject ?? '').replace(/\s+/g, ' ').trim(),
  };
}

function words(
  text: string | null,
  html: string | null,
): { chosen: 'text' | 'html'; text: string } {
  const fromHtml = html ? htmlToText(html) : '';
  const chosen =
    fromHtml && (!text?.trim() || differs(fromHtml, text)) ? 'html' : 'text';
  return { chosen, text: chosen === 'html' ? fromHtml : (text ?? '').trim() };
}

const mayBePdf = (a: AttachmentInfo): boolean =>
  !/^(image|text|audio|video)\//.test(a.mimeType);

export function isPdf(bytes: Uint8Array): boolean {
  return (
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46
  );
}

export function hashOf(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function dayOf(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10).replaceAll('-', '/');
}
