import type { AddressObject, ParsedMail } from 'mailparser';

export const UP = 'https://api.up.com.au/api/v1';

export type Attachment = {
  id: string;
  filename: string;
  mimeType: string;
  size: number;
  bytes: Uint8Array;
};
export type Message = {
  id: string;
  threadId: string;
  historyId: string;
  internalDate: number;
  payload: {
    headers: Record<string, string>;
    text: string | null;
    html: string | null;
    attachments: Omit<Attachment, 'bytes'>[];
  };
};

export function messageOf(
  uid: number,
  threadId: string | undefined,
  internalDate: number,
  parsed: ParsedMail,
): { message: Message; files: Attachment[] } {
  const files = parsed.attachments.map(
    (a, i): Attachment => ({
      id: String(i),
      filename: a.filename ?? `attachment-${i + 1}`,
      mimeType: a.contentType,
      size: a.size,
      bytes: new Uint8Array(a.content),
    }),
  );
  const decoded: Record<string, string> = {};
  if (parsed.from) decoded.From = addresses(parsed.from);
  if (parsed.to) decoded.To = addresses(parsed.to);
  if (parsed.subject !== undefined) decoded.Subject = parsed.subject;
  const message: Message = {
    id: String(uid),
    threadId: threadId ?? String(uid),
    historyId: String(uid),
    internalDate,
    payload: {
      headers: { ...headersOf(parsed), ...decoded },
      text: parsed.text ?? null,
      html: parsed.html || null,
      attachments: files.map(({ bytes: _, ...a }) => a),
    },
  };
  return { message, files };
}

type Person = { name?: string; address?: string };
type Envelope = {
  subject?: string;
  from?: Person[];
  to?: Person[];
};

export function headOf(
  uid: number,
  threadId: string | undefined,
  internalDate: number,
  envelope: Envelope,
  lines: string,
): Message {
  const people = (list: Person[] = []) =>
    list
      .map(({ name, address }) =>
        name && address ? `${name} <${address}>` : address || name || '',
      )
      .filter(Boolean)
      .join(', ');
  const unsubscribe = /^list-unsubscribe:\s*([\s\S]*?)\r?\n(?![ \t])/im.exec(
    `${lines}\n`,
  )?.[1];
  return {
    id: String(uid),
    threadId: threadId ?? String(uid),
    historyId: String(uid),
    internalDate,
    payload: {
      headers: {
        From: people(envelope.from),
        To: people(envelope.to),
        Subject: envelope.subject ?? '',
        ...(unsubscribe
          ? {
              'List-Unsubscribe': unsubscribe
                .replace(/\r?\n[ \t]+/g, ' ')
                .trim(),
            }
          : {}),
      },
      text: null,
      html: null,
      attachments: [],
    },
  };
}

function addresses(field: AddressObject | AddressObject[]): string {
  return (Array.isArray(field) ? field : [field])
    .flatMap((f) => f.value)
    .map(({ name, address }) =>
      name && address ? `${name} <${address}>` : address || name,
    )
    .join(', ');
}

function headersOf(parsed: ParsedMail): Record<string, string> {
  const out: Record<string, string> = {};
  for (const { line } of parsed.headerLines) {
    const at = line.indexOf(':');
    if (at <= 0) continue;
    const name = line.slice(0, at).trim();
    if (!(name in out))
      out[name] = line
        .slice(at + 1)
        .replace(/\r?\n[ \t]+/g, ' ')
        .trim();
  }
  return out;
}

export function pointedAt(body: unknown, from: string, to: string): unknown {
  if (!body || typeof body !== 'object' || !('links' in body)) return body;
  const links = (body as { links: Record<string, unknown> }).links;
  const moved = Object.fromEntries(
    Object.entries(links).map(([k, v]) => [
      k,
      typeof v === 'string' && v.startsWith(from)
        ? to + v.slice(from.length)
        : v,
    ]),
  );
  return { ...body, links: moved };
}

export const OPENROUTER = 'https://openrouter.ai/api/v1';
const SMALL = 'basecompute/qwen3.5-9b';

export function forOpenRouter(
  body: Record<string, unknown>,
  model?: string,
): Record<string, unknown> {
  const { reasoning_effort: effort, ...rest } = body;
  const named = String(body.model).replace(/^basecompute\//, 'qwen/');
  return {
    ...rest,
    model: (body.model === SMALL && model) || named,
    reasoning: { effort: typeof effort === 'string' ? effort : 'none' },
    provider: { zdr: true, data_collection: 'deny', require_parameters: true },
  };
}
