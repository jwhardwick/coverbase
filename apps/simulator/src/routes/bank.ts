import type { FastifyInstance } from 'fastify';
import type { Deps } from '../server.ts';
import { sydneyStamp } from '../time.ts';
import { type Txn, uuid } from '../world.ts';

const MAX_PAGE = 100;
const OPENING_CENTS = 620_000;
const ACCOUNT = uuid('spending account');

type Query = Record<string, string | undefined>;

export function bankRoutes(app: FastifyInstance, { world }: Deps): void {
  app.get('/bank/accounts', async () => ({
    data: [
      {
        type: 'accounts',
        id: ACCOUNT,
        attributes: {
          displayName: 'Spending',
          accountType: 'TRANSACTIONAL',
          ownershipType: 'INDIVIDUAL',
          balance: money(
            OPENING_CENTS +
              world()
                .txns()
                .reduce((sum, t) => sum + t.cents, 0),
          ),
          createdAt: '2023-05-14T10:02:11+10:00',
        },
      },
    ],
    links: { prev: null, next: null },
  }));

  app.get<{ Querystring: Query }>('/bank/transactions', async (req, reply) => {
    const q = req.query;
    const since = q['filter[since]']
      ? Date.parse(q['filter[since]'])
      : -Infinity;
    const until = q['filter[until]']
      ? Date.parse(q['filter[until]'])
      : Infinity;
    const status = q['filter[status]'];
    if (Number.isNaN(since) || Number.isNaN(until))
      return reply.code(400).send(error(400, 'Invalid Filter'));
    if (status && status !== 'HELD' && status !== 'SETTLED')
      return reply.code(400).send(error(400, 'Invalid Filter'));
    const after = q['page[after]'] ? decodeCursor(q['page[after]']) : null;
    const size = Math.min(MAX_PAGE, Math.max(1, Number(q['page[size]']) || 30));
    const rows = world()
      .txns()
      .filter(
        (t) =>
          t.createdAt >= since &&
          t.createdAt <= until &&
          (!status || t.status === status),
      )
      .sort(newestFirst)
      .filter((t) => !after || newestFirst(after, t) < 0);
    const page = rows.slice(0, size);
    const last = page.at(-1);
    let next: string | null = null;
    if (last && rows.length > size) {
      const url = new URL(req.url, `http://${req.headers.host}`);
      url.searchParams.set('page[after]', encodeCursor(last));
      next = url.toString();
    }
    return { data: page.map(resource), links: { prev: null, next } };
  });

  app.get<{ Params: { id: string } }>(
    '/bank/transactions/:id',
    async (req, reply) => {
      const t = world()
        .txns()
        .find((x) => x.id === req.params.id);
      if (!t) return reply.code(404).send(error(404, 'Not Found'));
      return { data: resource(t) };
    },
  );

  app.route({
    method: ['POST', 'PUT', 'PATCH', 'DELETE'],
    url: '/bank/*',
    handler: async (_req, reply) =>
      reply.code(405).send(error(405, 'Method Not Allowed')),
  });
}

type Position = Pick<Txn, 'createdAt' | 'id'>;

function newestFirst(a: Position, b: Position): number {
  return b.createdAt - a.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

function encodeCursor(t: Position): string {
  return Buffer.from(JSON.stringify([t.createdAt, t.id])).toString('base64url');
}

function decodeCursor(s: string): Position {
  const [createdAt, id] = JSON.parse(Buffer.from(s, 'base64url').toString());
  return { createdAt, id };
}

function resource(t: Txn) {
  return {
    type: 'transactions',
    id: t.id,
    attributes: {
      status: t.status,
      rawText: t.description.toUpperCase(),
      description: t.description,
      message: null,
      isCategorizable: true,
      holdInfo: t.hold && { amount: money(t.hold.cents), foreignAmount: null },
      amount: money(t.cents),
      foreignAmount: t.foreign && money(t.foreign.cents, t.foreign.currency),
      cardPurchaseMethod: t.cardSuffix
        ? { method: 'CARD_ON_FILE', cardNumberSuffix: t.cardSuffix }
        : null,
      settledAt: t.settledAt === null ? null : sydneyStamp(t.settledAt),
      createdAt: sydneyStamp(t.createdAt),
    },
    relationships: { account: { data: { type: 'accounts', id: ACCOUNT } } },
  };
}

function money(cents: number, currencyCode = 'AUD') {
  return {
    currencyCode,
    value: (cents / 100).toFixed(2),
    valueInBaseUnits: cents,
  };
}

function error(status: number, title: string) {
  return { errors: [{ status: String(status), title, detail: title }] };
}
