import { Readable } from 'node:stream';
import type { ReadableStream } from 'node:stream/web';
import Fastify, { type FastifyInstance } from 'fastify';
import { localOnly } from './guard.ts';
import type { World } from './world.ts';

type Options = { world: () => World; upstream: string; slowMs?: number };

export function buildModelProxy({
  world,
  upstream,
  slowMs = 20_000,
}: Options): FastifyInstance {
  const app = Fastify({
    forceCloseConnections: true,
    bodyLimit: 32 * 1024 * 1024,
  });
  localOnly(app);
  app.removeAllContentTypeParsers();
  app.addContentTypeParser('*', { parseAs: 'buffer' }, (_req, body, done) =>
    done(null, body),
  );

  app.all('/*', async (req, reply) => {
    const faults = world().faults;
    if (faults.has('modelDown'))
      return reply.code(503).send({ error: 'unavailable' });
    if (faults.has('modelSlow'))
      await new Promise((r) => setTimeout(r, slowMs));
    const gone = new AbortController();
    reply.raw.on('close', () => gone.abort());
    const headers: Record<string, string> = {};
    for (const name of ['authorization', 'content-type', 'accept'] as const) {
      const value = req.headers[name];
      if (value) headers[name] = value;
    }
    let answer: Response;
    try {
      answer = await fetch(upstream + req.url, {
        method: req.method,
        headers,
        signal: gone.signal,
        body:
          req.method === 'GET' || req.method === 'HEAD'
            ? undefined
            : new Uint8Array(req.body as Buffer),
      });
    } catch {
      return reply
        .code(502)
        .send({ error: 'the model endpoint could not be reached' });
    }
    reply
      .code(answer.status)
      .type(answer.headers.get('content-type') ?? 'application/json');
    return reply.send(
      answer.body ? Readable.fromWeb(answer.body as ReadableStream) : '',
    );
  });
  return app;
}
