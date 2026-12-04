import type { FastifyInstance } from 'fastify';
import type { Deps } from '../server.ts';
import { pageOf } from '../stories/engine.ts';

export function linkRoutes(
  app: FastifyInstance,
  { world, stories }: Deps,
): void {
  app.get('/links', async (req) =>
    Object.fromEntries(
      stories
        .filter((s) => pageOf(world(), stories, s.slug))
        .map((s) => [
          `account.${s.slug}.example`,
          `http://${req.headers.host}/pages/${s.slug}`,
        ]),
    ),
  );
}
