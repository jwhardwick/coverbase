import type { FastifyInstance } from 'fastify';
import { PERSONA } from '../persona.ts';
import type { Deps } from '../server.ts';
import { sydney } from '../time.ts';
import type { Mail } from '../world.ts';

const PAGE = 100;
const MARKER_BASE = 4_180_000;
const MARKER_LIFE = 30 * 24 * 3600_000;

type ListQuery = { q?: string; pageToken?: string; maxResults?: string };
type HistoryQuery = { startHistoryId?: string; pageToken?: string };
type Send = {
  clientId?: string;
  to?: string;
  subject?: string;
  text?: string;
  threadId?: string;
};

const ref = (m: Mail) => ({ id: m.id, threadId: m.threadId });

export function mailRoutes(app: FastifyInstance, { world }: Deps): void {
  const marker = () => String(MARKER_BASE + world().mails().length);
  const find = (id: string) =>
    world()
      .mails()
      .find((m) => m.id === id);

  app.get('/mail/profile', async () => ({
    emailAddress: PERSONA.email,
    historyId: marker(),
  }));

  app.get<{ Querystring: ListQuery }>('/mail/messages', async (req) => {
    const mails = world().mails();
    const size = Math.min(
      PAGE,
      Math.max(1, Number(req.query.maxResults) || PAGE),
    );
    const matches = parseSearch(req.query.q ?? '');
    const messages: { id: string; threadId: string }[] = [];
    let i = req.query.pageToken ? Number(req.query.pageToken) : mails.length;
    for (; i > 0 && messages.length < size; i--) {
      const m = mails[i - 1]!;
      if (matches(m)) messages.push(ref(m));
    }
    const more = mails.slice(0, i).some(matches);
    return { messages, ...(more ? { nextPageToken: String(i) } : {}) };
  });

  app.get<{ Params: { id: string } }>(
    '/mail/messages/:id',
    async (req, reply) => {
      const m = find(req.params.id);
      if (!m) return reply.code(404).send({ error: 'not found' });
      return {
        ...ref(m),
        historyId: String(MARKER_BASE + world().mails().indexOf(m) + 1),
        internalDate: m.at,
        payload: {
          headers: {
            From: m.from,
            To: m.to.join(', '),
            Subject: m.subject,
            Date: new Date(m.at).toUTCString(),
            ...m.headers,
          },
          text: m.text,
          html: m.html,
          attachments: m.attachments.map(({ bytes, ...a }) => ({
            ...a,
            size: bytes.byteLength,
          })),
        },
      };
    },
  );

  app.get<{ Params: { id: string; attachmentId: string } }>(
    '/mail/messages/:id/attachments/:attachmentId',
    async (req, reply) => {
      const a = find(req.params.id)?.attachments.find(
        (x) => x.id === req.params.attachmentId,
      );
      if (!a) return reply.code(404).send({ error: 'not found' });
      return reply.type('application/octet-stream').send(Buffer.from(a.bytes));
    },
  );

  app.get<{ Querystring: HistoryQuery }>(
    '/mail/history',
    async (req, reply) => {
      const w = world();
      const mails = w.mails();
      const since = Number(req.query.startHistoryId) - MARKER_BASE;
      if (!Number.isInteger(since) || since < 0 || since > mails.length)
        return reply.code(404).send({ error: 'not found' });
      const unseenSince = w.releasedAt(since);
      if (unseenSince !== undefined && w.now - unseenSince > MARKER_LIFE)
        return reply.code(404).send({ error: 'not found' });
      const from = req.query.pageToken ? Number(req.query.pageToken) : since;
      const added = mails.slice(from, from + PAGE).map(ref);
      const end = from + added.length;
      return {
        added,
        historyId: String(MARKER_BASE + end),
        ...(end < mails.length ? { nextPageToken: String(end) } : {}),
      };
    },
  );

  app.post<{ Body: Send }>('/mail/messages/send', async (req, reply) => {
    const { clientId, to, subject, text, threadId } = req.body ?? {};
    if (!clientId || !to || subject === undefined || text === undefined)
      return reply.code(400).send({ error: 'missing field' });
    if (threadId && !find(threadId))
      return reply.code(404).send({ error: 'no such conversation' });
    const w = world();
    w.apply({
      type: 'sendMail',
      at: w.now,
      clientId,
      mail: {
        id: 'new',
        threadId: threadId ?? 'new',
        at: w.now,
        from: PERSONA.email,
        to: [to],
        subject,
        headers: {},
        text,
        html: null,
        attachments: [],
      },
    });
    return ref(find(w.sentId(clientId)!)!);
  });
}

type Match = (m: Mail) => boolean;

export function parseSearch(q: string): Match {
  const words = (q.replace(/[()]/g, ' ').match(/"[^"]*"|\S+/g) ?? []).map((w) =>
    w.replace(/^(\w+:)?"([^"]*)"$/, '$1$2'),
  );
  const groups: Match[][] = [];
  for (let i = 0; i < words.length; i++) {
    if (words[i] === 'OR') continue;
    const m = term(words[i]!);
    if (words[i - 1] === 'OR' && groups.length) groups.at(-1)!.push(m);
    else groups.push([m]);
  }
  return (mail) => groups.every((g) => g.some((m) => m(mail)));
}

function term(word: string): Match {
  const [, key, value] = /^(\w+):(.+)$/.exec(word) ?? [];
  if (key === 'from')
    return (m) => m.from.toLowerCase().includes(value!.toLowerCase());
  if (key === 'subject')
    return (m) => m.subject.toLowerCase().includes(value!.toLowerCase());
  if (key === 'after') return (m) => m.at >= day(value!);
  if (key === 'before') return (m) => m.at < day(value!);
  if (word === 'has:attachment') return (m) => m.attachments.length > 0;
  const w = word.toLowerCase();
  return (m) =>
    `${m.subject} ${m.from} ${m.text ?? ''} ${m.html ?? ''}`
      .toLowerCase()
      .includes(w);
}

const day = (value: string) => sydney(value.replaceAll('/', '-'), '00:00');
