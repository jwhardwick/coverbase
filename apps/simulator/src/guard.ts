import type { FastifyInstance } from 'fastify';

const LOCAL = new Set(['127.0.0.1', 'localhost']);

function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
}

export function localOnly(app: FastifyInstance): void {
  app.addHook('onRequest', async (req, reply) => {
    const { host, origin } = req.headers;
    const ok =
      LOCAL.has(hostOf(`http://${host}`) ?? '') &&
      (origin === undefined || LOCAL.has(hostOf(origin) ?? ''));
    if (!ok) return reply.code(403).send({ error: 'forbidden' });
  });
}
