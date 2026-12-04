import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { FAULTS, isFault } from '../faults.ts';
import { PERSONA } from '../persona.ts';
import type { Deps } from '../server.ts';
import { billsOf, choicesOf } from '../stories/engine.ts';
import { sydney } from '../time.ts';
import { type Action, type Effect, stableId, uuid } from '../world.ts';

const page = new URL('../../public/panel.html', import.meta.url);
const COMING = 12;
const SLACK = 6 * 60_000;

type File = { filename: string; base64: string };
type Add = {
  type?: string;
  from?: string;
  subject?: string;
  text?: string;
  pdf?: File;
  description?: string;
  cents?: number;
  filename?: string;
  base64?: string;
};

export function panelRoutes(
  app: FastifyInstance,
  { world, clock, stories, session }: Deps,
): void {
  app.get('/panel', async (_req, reply) =>
    reply.type('text/html').send(readFileSync(page)),
  );

  app.get('/panel/state', async () => {
    const w = world();
    const known = clock.lastCaughtUp;
    return {
      ...clock.state(),
      stopAtMoments: clock.stopAtMoments,
      connected: clock.attached > 0,
      caughtUp:
        known !== null && known >= w.now - (clock.mode === 'live' ? SLACK : 0),
      lastCaughtUp: known,
      coming: w
        .scheduled()
        .filter(
          (s) =>
            !s.id.startsWith('bg:') &&
            !s.id.endsWith(':settle') &&
            !w.replies.has(s.id),
        )
        .slice(0, COMING)
        .map(({ id, at, title, moment }) => ({ id, at, title, moment })),
      replies: w.scheduled().flatMap((s) => {
        const r = w.replies.get(s.id);
        const company = stories.find((x) => x.id === r?.story)?.company;
        return r
          ? [
              {
                id: s.id,
                at: s.at,
                company,
                subject: r.mail.subject,
                rule: r.plan.rule,
                options: r.plan.options,
                chosen: r.plan.chosen,
              },
            ]
          : [];
      }),
      choices: choicesOf(w, stories),
      bills: billsOf(w, stories),
      faults: [...w.faults],
      allFaults: FAULTS,
      mails: w.mails().length,
      startingPoints: session?.startingPoints.map(({ id, label }) => ({
        id,
        label,
      })),
    };
  });

  const act = (reply: FastifyReply, make: (at: number) => Action) => {
    const w = world();
    try {
      w.apply(make(w.now));
    } catch (e) {
      return reply.code(400).send({ error: (e as Error).message });
    }
    clock.nudge();
    return reply.send({});
  };

  app.post<{ Body: { id: string; option: string } }>(
    '/panel/reply',
    async (req, reply) =>
      act(reply, (at) => ({
        type: 'chooseReply',
        at,
        scheduledId: req.body.id,
        replyId: req.body.option,
      })),
  );

  app.post<{ Body: { id: string } }>('/panel/pay', async (req, reply) =>
    act(reply, (at) => ({ type: 'payBill', at, billId: req.body.id })),
  );

  app.post<{ Body: { story: string; id: string; option: string } }>(
    '/panel/setting',
    async (req, reply) =>
      act(reply, (at) => ({ type: 'setting', at, ...req.body })),
  );

  app.post<{ Body: { name: string; on: boolean } }>(
    '/panel/fault',
    async (req, reply) => {
      const { name, on } = req.body;
      if (!isFault(name))
        return reply.code(400).send({ error: 'no such fault' });
      return act(reply, (at) => ({ type: 'fault', at, name, on: Boolean(on) }));
    },
  );

  app.post<{ Body: { date?: string } }>('/panel/skip', async (req, reply) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(req.body.date ?? ''))
      return reply.code(400).send({ error: 'choose a date' });
    try {
      clock.skip(sydney(req.body.date!));
    } catch (e) {
      return reply.code(400).send({ error: (e as Error).message });
    }
    return {};
  });

  app.post<{ Body: { id: string } }>('/panel/reset', async (req, reply) => {
    try {
      session?.reset(req.body.id);
    } catch (e) {
      return reply.code(400).send({ error: (e as Error).message });
    }
    return {};
  });

  app.post<{ Body: { on: boolean } }>('/panel/moments', async (req) => {
    clock.stopAtMoments = Boolean(req.body.on);
    return {};
  });

  app.post<{ Body: Add }>('/panel/add', async (req, reply) => {
    const effect = effectOf(req.body, world().now, world().actions.length);
    if (!effect) return reply.code(400).send({ error: 'something is missing' });
    return act(reply, (at) => ({ type: 'inject', at, effect }));
  });
}

function effectOf(a: Add, at: number, n: number): Effect | null {
  const key = `added:${at}:${n}`;
  const bytes = (f: string) => new Uint8Array(Buffer.from(f, 'base64'));
  if (
    a.type === 'mail' &&
    a.from &&
    a.subject !== undefined &&
    a.text !== undefined
  ) {
    const id = stableId(key);
    const attachments = a.pdf?.filename
      ? [
          {
            id: stableId(`${key}:pdf`, 24),
            filename: basename(a.pdf.filename),
            mimeType: 'application/pdf',
            bytes: bytes(a.pdf.base64),
          },
        ]
      : [];
    return {
      kind: 'mail',
      mail: {
        id,
        threadId: id,
        at,
        from: a.from,
        to: [PERSONA.email],
        subject: a.subject,
        headers: {},
        text: a.text,
        html: null,
        attachments,
      },
    };
  }
  if (a.type === 'payment' && a.description && Number.isInteger(a.cents)) {
    return {
      kind: 'txn',
      txn: {
        id: uuid(key),
        status: 'HELD',
        createdAt: at,
        settledAt: null,
        description: a.description,
        cents: a.cents!,
        foreign: null,
        hold: null,
        cardSuffix: '8820',
      },
    };
  }
  if (a.type === 'document' && a.filename && a.base64 !== undefined)
    return {
      kind: 'document',
      filename: basename(a.filename),
      bytes: bytes(a.base64),
    };
  return null;
}
