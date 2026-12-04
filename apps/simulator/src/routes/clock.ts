import type { FastifyInstance } from 'fastify';
import type { Deps } from '../server.ts';

type Command = { command: string; to?: number; stopAtMoments?: boolean };

export function clockRoutes(app: FastifyInstance, { clock }: Deps): void {
  app.get('/clock', async () => clock.state());

  app.get('/clock/stream', (req, reply) => {
    reply.hijack();
    const out = reply.raw;
    out.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-store',
    });
    const send = (data: unknown) =>
      out.write(`data: ${JSON.stringify(data)}\n\n`);
    send(clock.state());
    const leave = clock.attach(req.id);
    const off = clock.on(send);
    req.raw.on('close', () => {
      off();
      leave();
    });
  });

  app.post<{ Body: { now: number; epoch: number } }>(
    '/clock/caught-up',
    async (req) => {
      clock.caughtUp(req.body.now, req.body.epoch);
      return {};
    },
  );

  app.post<{ Body: Command }>('/clock/command', async (req, reply) => {
    const { command, to, stopAtMoments } = req.body;
    try {
      if (stopAtMoments !== undefined) clock.stopAtMoments = stopAtMoments;
      if (command === 'play') clock.play();
      else if (command === 'live') clock.live();
      else if (command === 'pause') clock.pause();
      else if (command === 'next') clock.nextEvent();
      else if (command === 'skip' && Number.isInteger(to)) clock.skip(to!);
      else return reply.code(400).send({ error: 'unknown command' });
      return clock.state();
    } catch (e) {
      return reply.code(400).send({ error: (e as Error).message });
    }
  });
}
