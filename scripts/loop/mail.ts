import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import type { Found, Lookup } from '../../apps/desktop/src/core/loop/lookup.ts';

export type Gmail = Lookup & { close(): Promise<void>; calls(): number };

const SHOWN = 8;
const RAW_BYTES = 60_000;
const TEXT_CHARS = 2500;
const WHOLE_RAW_BYTES = 400_000;
const WHOLE_TEXT_CHARS = 24_000;

const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim();

export function gmail(
  auth: { user: string; pass: string },
  connections: number,
): Gmail {
  let calls = 0;
  let path: Promise<string> | null = null;
  const free: ImapFlow[] = [];
  const waiting: ((client: ImapFlow) => void)[] = [];
  let opened = 0;

  const open = async (): Promise<ImapFlow> => {
    const client = new ImapFlow({
      host: 'imap.gmail.com',
      port: 993,
      secure: true,
      auth,
      logger: false,
    });
    client.on('error', () => {});
    await client.connect();
    path ??= client.list().then((boxes) => {
      const all = boxes.find((b) => b.specialUse === '\\All');
      if (!all) throw new Error('no All Mail folder is shown in IMAP');
      return all.path;
    });
    await client.mailboxOpen(await path, { readOnly: true });
    return client;
  };

  const take = async (): Promise<ImapFlow> => {
    const ready = free.pop();
    if (ready?.usable) return ready;
    if (ready) opened--;
    if (opened < connections) {
      opened++;
      try {
        return await open();
      } catch (e) {
        opened--;
        throw e;
      }
    }
    return new Promise((resolve) => waiting.push(resolve));
  };

  const give = (client: ImapFlow): void => {
    const next = waiting.shift();
    if (next) next(client);
    else free.push(client);
  };

  const using = async <T>(
    work: (client: ImapFlow) => Promise<T>,
  ): Promise<T> => {
    const client = await take();
    try {
      calls++;
      return await work(client);
    } finally {
      give(client);
    }
  };

  return {
    calls: () => calls,
    search: (query) =>
      using(async (client) => {
        const hits = await client.search({ gmraw: query }, { uid: true });
        const uids = (Array.isArray(hits) ? hits : []).sort((a, b) => b - a);
        const mails: Found[] = [];
        if (uids.length)
          for await (const m of client.fetch(
            uids.slice(0, SHOWN).join(','),
            { uid: true, envelope: true, internalDate: true },
            { uid: true },
          )) {
            const sender = m.envelope?.from?.[0];
            mails.push({
              id: String(m.uid),
              date: new Date(m.internalDate ?? m.envelope?.date ?? 0)
                .toISOString()
                .slice(0, 10),
              from: oneLine(`${sender?.name ?? ''} <${sender?.address ?? ''}>`),
              subject: oneLine(m.envelope?.subject ?? ''),
            });
          }
        mails.sort((a, b) => Number(b.id) - Number(a.id));
        return { total: uids.length, mails };
      }),
    read: (id, whole = false) =>
      using(async (client) => {
        if (!/^\d+$/.test(id)) return null;
        const m = await client.fetchOne(
          id,
          {
            uid: true,
            internalDate: true,
            source: {
              start: 0,
              maxLength: whole ? WHOLE_RAW_BYTES : RAW_BYTES,
            },
          },
          { uid: true },
        );
        if (m === false || !m.source) return null;
        const parsed = await simpleParser(m.source);
        const sender = parsed.from?.value[0];
        const at = new Date(m.internalDate ?? parsed.date ?? 0).getTime();
        return {
          id,
          at,
          date: new Date(at).toISOString().slice(0, 10),
          from: oneLine(`${sender?.name ?? ''} <${sender?.address ?? ''}>`),
          subject: oneLine(parsed.subject ?? ''),
          text: oneLine(parsed.text ?? '').slice(
            0,
            whole ? WHOLE_TEXT_CHARS : TEXT_CHARS,
          ),
        };
      }),
    close: async () => {
      await Promise.allSettled(free.map((c) => c.logout()));
    },
  };
}
