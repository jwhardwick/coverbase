import Fastify, { type FastifyInstance } from 'fastify';
import type { Clock } from './clock.ts';
import { faultHooks } from './faults.ts';
import { localOnly } from './guard.ts';
import { bankRoutes } from './routes/bank.ts';
import { clockRoutes } from './routes/clock.ts';
import { linkRoutes } from './routes/links.ts';
import { mailRoutes } from './routes/mail.ts';
import { pageRoutes } from './routes/pages.ts';
import { panelRoutes } from './routes/panel.ts';
import type { Session } from './session.ts';
import type { Story } from './stories/types.ts';
import type { World } from './world.ts';

export type Deps = {
  world: () => World;
  clock: Clock;
  stories: Story[];
  slowMs?: number;
  session?: Session;
};

export function buildServer(deps: Deps): FastifyInstance {
  const app = Fastify({
    forceCloseConnections: true,
    bodyLimit: 32 * 1024 * 1024,
  });
  localOnly(app);
  faultHooks(app, deps);
  clockRoutes(app, deps);
  mailRoutes(app, deps);
  bankRoutes(app, deps);
  pageRoutes(app, deps);
  linkRoutes(app, deps);
  panelRoutes(app, deps);
  return app;
}
