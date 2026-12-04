import type { MailConnector } from './connectors/mail.ts';
import type { DocumentWatcher } from './documents.ts';
import { HttpError } from './http.ts';
import { openPdf } from './pdf.ts';
import { SourceUnreachable, Unreadable } from './queue.ts';
import type { Item } from './store.ts';

export type Content = {
  text: string;
  truncated: boolean;
  images: string[];
  parts: { name: string; text: string }[];
};

const LIMIT = 24_000;
const PDF_LIMIT = 8_000;
const IMAGES = 3;

export class ContentLoader {
  #mail: MailConnector;
  #documents: DocumentWatcher;

  constructor(mail: MailConnector, documents: DocumentWatcher) {
    this.#mail = mail;
    this.#documents = documents;
  }

  async load(item: Item): Promise<Content> {
    if (item.source === 'document') {
      const bytes = await this.#documents.read(item.id).catch(() => {
        throw new Unreadable('the file has gone');
      });
      return this.#join('', [{ filename: item.title, bytes }]);
    }
    const body = await fromMail(this.#mail.body(item.externalId));
    const files = body.attachments.length
      ? await fromMail(this.#mail.files(item.externalId, body))
      : [];
    return this.#join(body.text, files);
  }

  async #join(
    body: string,
    files: { filename: string; bytes: Uint8Array }[],
  ): Promise<Content> {
    const parts: string[] = [];
    const named: Content['parts'] = [];
    const images: string[] = [];
    for (const f of files) {
      const pdf = await openPdf(f.bytes);
      if (!pdf) continue;
      if (pdf.text.trim()) {
        parts.push(`\n\n[${f.filename}]\n${pdf.text.slice(0, PDF_LIMIT)}`);
        named.push({ name: f.filename, text: pdf.text.slice(0, PDF_LIMIT) });
      } else if (images.length < IMAGES) images.push(pdf.image);
    }
    if (!body.trim() && parts.length === 0 && images.length === 0)
      throw new Unreadable('there is nothing to read');
    const attached = parts.join('').slice(0, LIMIT / 2);
    const kept = body.slice(0, LIMIT - attached.length);
    const whole = body.length + parts.join('').length;
    return {
      text: kept + attached,
      truncated: whole > kept.length + attached.length,
      images,
      parts: [{ name: '', text: kept }, ...named],
    };
  }
}

async function fromMail<T>(asked: Promise<T>): Promise<T> {
  try {
    return await asked;
  } catch (e) {
    if (e instanceof HttpError && e.status === 404)
      throw new Unreadable('the mail has gone');
    throw new SourceUnreachable((e as Error).message);
  }
}
