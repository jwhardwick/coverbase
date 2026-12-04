import Fastify, { type FastifyInstance } from 'fastify';
import { localOnly } from '../../simulator/src/guard.ts';
import type { Mailbox } from './gmail.ts';
import {
  bankLine,
  modelLine,
  type Say,
  searchLine,
  seconds,
} from './narrate.ts';
import { forOpenRouter, OPENROUTER, pointedAt, UP } from './translate.ts';

type Model = { key: string; name?: string; upstream?: string };
type Options = {
  mail: Mailbox;
  upToken: string;
  up?: string;
  model: Model;
  log?: Say;
};
type ListQuery = { q?: string; pageToken?: string; maxResults?: string };
type HistoryQuery = { startHistoryId?: string; pageToken?: string };

const token = (value: string | undefined): number | null =>
  value && /^\d+$/.test(value) ? Number(value) : null;

export function buildBridge({
  mail,
  upToken,
  up = UP,
  model,
  log,
}: Options): FastifyInstance {
  const app = Fastify({
    forceCloseConnections: true,
    bodyLimit: 32 * 1024 * 1024,
  });
  localOnly(app);
  const say: Say = log ?? (() => {});
  app.setErrorHandler((e, req, reply) => {
    const what = req.url.startsWith('/mail')
      ? 'Gmail'
      : req.url.startsWith('/bank')
        ? 'Up'
        : 'Model';
    say(
      `${what}: failed, ${e instanceof Error ? e.message : String(e)} (${req.method} ${req.url.split('?')[0]})`,
    );
    return reply.code(503).send({ error: 'unavailable' });
  });

  app.get('/mail/profile', async () => {
    const at = Date.now();
    const profile = await mail.profile();
    say(`Gmail: looked at the mailbox (${seconds(Date.now() - at)})`);
    return profile;
  });

  app.get<{ Querystring: ListQuery }>('/mail/messages', async (req) => {
    const at = Date.now();
    const q = req.query.q ?? '';
    const found = await mail.search(
      q,
      token(req.query.pageToken),
      Number(req.query.maxResults) || Infinity,
    );
    say(searchLine(q, found.messages.length, Date.now() - at));
    return found;
  });

  app.get<{ Params: { id: string }; Querystring: { format?: string } }>(
    '/mail/messages/:id',
    async (req, reply) => {
      const message =
        req.query.format === 'metadata'
          ? await mail.head(req.params.id)
          : (await mail.message(req.params.id))?.message;
      return message ?? reply.code(404).send({ error: 'not found' });
    },
  );

  app.get<{ Params: { id: string; attachmentId: string } }>(
    '/mail/messages/:id/attachments/:attachmentId',
    async (req, reply) => {
      const at = Date.now();
      const file = (await mail.message(req.params.id))?.files.find(
        (f) => f.id === req.params.attachmentId,
      );
      if (!file) return reply.code(404).send({ error: 'not found' });
      say(
        `Gmail: handed over the attachment ${file.filename} (${seconds(Date.now() - at)})`,
      );
      return reply
        .type('application/octet-stream')
        .send(Buffer.from(file.bytes));
    },
  );

  app.get<{ Querystring: HistoryQuery }>(
    '/mail/history',
    async (req, reply) => {
      const at = Date.now();
      const found = await mail.history(
        req.query.startHistoryId ?? '',
        token(req.query.pageToken),
      );
      if (!found) {
        say('Gmail: the mailbox changed underneath, so the app starts over');
        return reply.code(404).send({ error: 'not found' });
      }
      say(
        `Gmail: checked for new mail, ${found.added.length} new (${seconds(Date.now() - at)})`,
      );
      return found;
    },
  );

  app.post('/mail/messages/send', (_req, reply) => {
    say('Gmail: the app tried to send an email; refused, sending is off');
    return reply.code(403).send({ error: 'sending is turned off' });
  });

  app.get('/bank/*', async (req, reply) => {
    const at = Date.now();
    const answer = await fetch(up + req.url.slice('/bank'.length), {
      headers: {
        authorization: `Bearer ${upToken}`,
        accept: 'application/json',
      },
    });
    const body: unknown = await answer.json().catch(() => ({}));
    const path = req.url.slice('/bank'.length);
    say(
      answer.ok
        ? bankLine(path, body, Date.now() - at)
        : `Up: failed with ${answer.status}`,
    );
    return reply
      .code(answer.status)
      .send(pointedAt(body, up, `http://${req.headers.host}/bank`));
  });

  app.route({
    method: ['POST', 'PUT', 'PATCH', 'DELETE'],
    url: '/bank/*',
    handler: (_req, reply) => reply.code(405).send({ error: 'read only' }),
  });

  app.post<{ Body: Record<string, unknown> }>(
    '/model/chat/completions',
    async (req, reply) => {
      const at = Date.now();
      const answer = await fetch(
        `${model.upstream ?? OPENROUTER}/chat/completions`,
        {
          method: 'POST',
          headers: {
            authorization: `Bearer ${model.key}`,
            'content-type': 'application/json',
          },
          body: JSON.stringify(forOpenRouter(req.body, model.name)),
        },
      );
      const text = await answer.text();
      say(modelLine(req.body, answer.status, text, Date.now() - at));
      if (!answer.ok) say(`Model: ${text.slice(0, 300)}`);
      return reply.code(answer.status).type('application/json').send(text);
    },
  );

  return app;
}
