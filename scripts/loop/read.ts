import { DatabaseSync } from 'node:sqlite';
import { buildBridge } from '../../apps/bridge/src/server.ts';
import { createClock } from '../../apps/desktop/src/core/clock.ts';
import type { Evidence } from '../../apps/desktop/src/core/commitments/types.ts';
import type { ContentLoader } from '../../apps/desktop/src/core/content.ts';
import type { Lookup } from '../../apps/desktop/src/core/loop/lookup.ts';
import { ModelClient } from '../../apps/desktop/src/core/model.ts';
import { ModelReader } from '../../apps/desktop/src/core/reader.ts';
import type { Item, Reading } from '../../apps/desktop/src/core/store.ts';

export type Read = Evidence | null;

const evidenceOf = (
  itemId: string,
  at: number,
  from: string | null,
  title: string,
  r: Reading,
): Read =>
  r.facts && r.kind !== 'other'
    ? {
        itemId,
        at,
        from,
        title,
        kind: r.kind,
        facts: r.facts,
        doubtful: r.doubtful ?? false,
      }
    : null;

export function alreadyRead(path: string): (id: string) => Read | undefined {
  const db = new DatabaseSync(path, { readOnly: true });
  const rows = db
    .prepare(
      "SELECT id, externalId, occurredAt, sender, title, reading FROM items JOIN readings ON itemId = id WHERE source = 'mail'",
    )
    .all() as {
    id: string;
    externalId: string;
    occurredAt: number;
    sender: string | null;
    title: string;
    reading: string;
  }[];
  db.close();
  const known = new Map(
    rows.map((r) => [
      r.externalId,
      evidenceOf(
        r.id,
        r.occurredAt,
        r.sender,
        r.title,
        JSON.parse(r.reading) as Reading,
      ),
    ]),
  );
  return (id) => known.get(id);
}

export async function readAll(
  ids: string[],
  mail: Lookup,
  key: string,
  known: (id: string) => Read | undefined,
  atOnce: number,
  say: (line: string) => void,
): Promise<Record<string, Read>> {
  const none = () => Promise.reject(new Error('not used here'));
  const bridge = buildBridge({
    mail: {
      profile: none,
      search: none,
      history: none,
      message: none,
      head: none,
    },
    upToken: '',
    model: { key },
  });
  const url = await bridge.listen({ port: 0, host: '127.0.0.1' });
  const texts = new Map<string, string>();
  const loader = {
    load: async (item: Item) => {
      const text = texts.get(item.externalId) ?? '';
      return {
        text,
        truncated: false,
        images: [],
        parts: [{ name: '', text }],
      };
    },
  } as unknown as ContentLoader;
  const reader = new ModelReader(
    new ModelClient({ modelUrl: `${url}/model`, apiKey: 'held by the bridge' }),
    loader,
    createClock({ clockUrl: null } as Parameters<typeof createClock>[0]),
  );
  const out: Record<string, Read> = {};
  const queue = [...new Set(ids)];
  try {
    await Promise.all(
      Array.from({ length: atOnce }, async () => {
        for (let id = queue.shift(); id; id = queue.shift()) {
          const before = known(id);
          if (before !== undefined) {
            out[id] = before;
            continue;
          }
          try {
            const m = await mail.read(id, true);
            if (!m?.text) {
              out[id] = null;
              continue;
            }
            texts.set(id, m.text);
            const item = {
              id: `mail:${id}`,
              source: 'mail',
              externalId: id,
              occurredAt: m.at,
              title: m.subject,
              from: m.from,
            } as Item;
            const r = await reader.read(item, AbortSignal.timeout(120_000));
            out[id] = evidenceOf(item.id, m.at, m.from, m.subject, r);
            say(`read "${m.subject}": ${r.kind}`);
          } catch (e) {
            out[id] = null;
            say(`could not read ${id}: ${e instanceof Error ? e.message : e}`);
          }
        }
      }),
    );
  } finally {
    await bridge.close();
  }
  return out;
}
