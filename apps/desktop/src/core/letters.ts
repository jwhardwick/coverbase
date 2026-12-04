import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { hashOf, isPdf, type MailConnector } from './connectors/mail.ts';
import { HttpError } from './http.ts';
import type { Store } from './store.ts';
import type { Letter, Missing, NotOpened, Opened } from './types.ts';

export type { Letter, Missing, NotOpened, Opened };

const LONGEST_NAME = 60;

export class Letters {
  #store: Store;
  #mail: MailConnector;
  #folder: string;

  constructor(store: Store, mail: MailConnector, folder: string) {
    this.#store = store;
    this.#mail = mail;
    this.#folder = folder;
  }

  async open(itemId: string): Promise<Letter> {
    const item = this.#store.get(itemId);
    if (item?.source !== 'mail')
      return { text: '', files: [], missing: 'gone' };
    try {
      let body = this.#store.body(itemId);
      if (!body) {
        await this.#mail.body(item.externalId);
        body = this.#store.body(itemId)!;
      }
      return { ...body, missing: null };
    } catch (e) {
      return { text: item.meta.snippet ?? '', files: [], missing: why(e) };
    }
  }

  async file(itemId: string, fileId: string): Promise<Opened> {
    const item = this.#store.get(itemId);
    const file = this.#store.body(itemId)?.files.find((f) => f.id === fileId);
    if (!item || !file) return { failed: 'gone' };
    try {
      const bytes = await this.#mail.attachment(item.externalId, fileId);
      if (!isPdf(bytes)) return { failed: 'not_pdf' };
      const folder = join(this.#folder, hashOf(bytes).slice(0, 16));
      const path = join(folder, safeName(file.filename));
      mkdirSync(folder, { recursive: true });
      writeFileSync(path, bytes);
      return { path };
    } catch (e) {
      return { failed: why(e) };
    }
  }

  clear(): void {
    rmSync(this.#folder, { recursive: true, force: true });
  }
}

const why = (e: unknown): Missing =>
  e instanceof HttpError && e.status === 404 ? 'gone' : 'unreachable';

function safeName(name: string): string {
  const base = name
    .replace(/\.pdf$/i, '')
    .replace(/[^\p{L}\p{N} _.-]/gu, '_')
    .replace(/^[. ]+/, '')
    .slice(0, LONGEST_NAME)
    .trim();
  return `${base || 'attachment'}.pdf`;
}
