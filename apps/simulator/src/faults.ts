import type { FastifyInstance } from 'fastify';
import type { Deps } from './server.ts';

export const FAULTS = [
  'mailDown',
  'bankSlow',
  'duplicates',
  'lateMail',
  'newIdOnSettle',
  'rateLimit',
  'modelSlow',
  'modelDown',
] as const;
export type FaultName = (typeof FAULTS)[number];

const ALLOWED = 5;
const WINDOW_MS = 500;

export const isFault = (name: string): name is FaultName =>
  (FAULTS as readonly string[]).includes(name);

export function faultHooks(
  app: FastifyInstance,
  { world, slowMs = 5_000 }: Deps,
): void {
  let window = 0;
  let used = 0;
  const overBudget = () => {
    const now = Math.floor(performance.now() / WINDOW_MS);
    if (now !== window) [window, used] = [now, 0];
    return ++used > ALLOWED;
  };
  app.addHook('onRequest', async (req, reply) => {
    const faults = world().faults;
    const mail = req.url.startsWith('/mail');
    const bank = req.url.startsWith('/bank');
    if (mail && faults.has('mailDown'))
      return reply.code(503).send({ error: 'unavailable' });
    if ((mail || bank) && faults.has('rateLimit') && overBudget())
      return reply.code(429).send({ error: 'too many requests' });
    if (bank && faults.has('bankSlow'))
      await new Promise((r) => setTimeout(r, slowMs));
  });
  app.addHook('preSerialization', async (req, _reply, payload) => {
    if (
      !world().faults.has('duplicates') ||
      typeof payload !== 'object' ||
      payload === null
    )
      return payload;
    const p = payload as Record<string, unknown>;
    const twice = (key: string) =>
      Array.isArray(p[key])
        ? { [key]: (p[key] as unknown[]).flatMap((x) => [x, x]) }
        : {};
    if (req.url.startsWith('/mail'))
      return { ...p, ...twice('messages'), ...twice('added') };
    if (req.url.startsWith('/bank')) return { ...p, ...twice('data') };
    return payload;
  });
}
