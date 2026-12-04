import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Clock } from './clock.ts';
import { startDropping } from './drop.ts';
import { fullSeed } from './fullSeed.ts';
import { startingPoints } from './startingPoints.ts';
import { createEngine } from './stories/engine.ts';
import { stories as allStories } from './stories/index.ts';
import type { Story } from './stories/types.ts';
import { sydney } from './time.ts';
import { type Seed, World } from './world.ts';

type Options = {
  preparedDir: string;
  documentsDir: string;
  seed?: () => Seed;
  stories?: Story[];
  startedAt?: number;
};

const OUT_OF_DATE =
  'The saved data for this point is out of date, so the app starts empty. Run npm run prepare-points.';

export function createSession({
  preparedDir,
  documentsDir,
  seed = fullSeed,
  stories = allStories,
  startedAt = Math.floor(Date.now() / 1000),
}: Options) {
  const engine = createEngine(stories);
  const seedVersion = versionOf(new World(seed(), engine));

  const open = (id: string, epoch: number) => {
    const point = startingPoints.find((p) => p.id === id);
    if (!point) throw new Error('no such starting point');
    const w = new World(seed(), engine);
    w.apply({ type: 'advance', at: w.now, to: point.at });
    w.epoch = epoch;
    return { world: w, ...saved(id) };
  };

  const saved = (
    id: string,
  ): { folder: string | null; note: string | null } => {
    const folder = join(preparedDir, id);
    if (!existsSync(join(folder, 'items.db')))
      return { folder: null, note: null };
    const about = JSON.parse(
      readFileSync(join(folder, 'about.json'), 'utf8'),
    ) as { seedVersion: string };
    return about.seedVersion === seedVersion
      ? { folder, note: null }
      : { folder: null, note: OUT_OF_DATE };
  };

  const first = open('day-one', startedAt);
  let world = first.world;
  const clock = new Clock(world);
  clock.setWorld(world, first.folder, first.note);
  startDropping(() => world, clock, documentsDir);

  return {
    clock,
    stories,
    seedVersion,
    startingPoints,
    world: () => world,
    reset(id: string): void {
      const next = open(id, world.epoch + 1);
      world = next.world;
      clock.setWorld(world, next.folder, next.note);
    },
  };
}

export type Session = ReturnType<typeof createSession>;

function versionOf(w: World): string {
  w.apply({ type: 'advance', at: w.now, to: sydney('2026-04-12', '23:59') });
  const mails = w
    .mails()
    .map((m) => [
      m.id,
      m.at,
      m.from,
      m.subject,
      m.text,
      m.html,
      m.attachments.map((a) => a.bytes.byteLength),
    ]);
  return createHash('sha256')
    .update(JSON.stringify([mails, w.txns()]))
    .digest('hex')
    .slice(0, 16);
}
