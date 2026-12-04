import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createApp } from '../apps/desktop/src/core/app.ts';
import { createClock } from '../apps/desktop/src/core/clock.ts';
import { buildServer } from '../apps/simulator/src/server.ts';
import { createSession } from '../apps/simulator/src/session.ts';

const { BASECOMPUTE_API_KEY: apiKey, MODEL_URL: modelUrl } = process.env;
if (!apiKey || !modelUrl) {
  console.error('Put BASECOMPUTE_API_KEY and MODEL_URL in .env first.');
  process.exit(1);
}

const data = resolve(import.meta.dirname, '../.data');
const preparedDir = join(data, 'prepared');
const work = join(data, 'preparing');
rmSync(work, { recursive: true, force: true });

const session = createSession({
  preparedDir: join(work, 'none'),
  documentsDir: join(work, 'documents'),
});
const server = buildServer({
  world: session.world,
  clock: session.clock,
  stories: session.stories,
  session,
});
const base = await server.listen({ port: 0, host: '127.0.0.1' });
const config = {
  mailUrl: `${base}/mail`,
  bankUrl: `${base}/bank`,
  clockUrl: `${base}/clock`,
  linkMapUrl: null,
  documentsDir: join(work, 'documents'),
  modelUrl: modelUrl.replace(/\/+$/, ''),
  apiKey,
  dataDir: join(work, 'app'),
};

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
let app = start();

function start() {
  const clock = createClock(config);
  const running = createApp(config, { clock, notify: () => {} });
  void running.start();
  return { clock, running };
}

async function caughtUp(): Promise<void> {
  while ((session.clock.lastCaughtUp ?? 0) < session.clock.now()) {
    const { read, total } = app.running.queue.progress();
    process.stdout.write(
      `\r  read ${read} of ${total}${app.running.queue.reachable() ? '' : ' (the model is not answering)'}   `,
    );
    await wait(500);
  }
}

const points = [...session.startingPoints].sort((a, b) => a.at - b.at);
for (const point of points) {
  console.log(`\n${point.label}`);
  session.clock.stopAtMoments = false;
  while (session.clock.now() < point.at) {
    await caughtUp();
    const next = session.world().scheduled()[0]?.at ?? point.at;
    session.clock.skip(
      Math.min(point.at, Math.max(next, session.clock.now() + 1)),
    );
  }
  await caughtUp();
  await app.running.stop();
  app.clock.close();
  const folder = join(preparedDir, point.id);
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });
  cpSync(join(config.dataDir, 'items.db'), join(folder, 'items.db'));
  writeFileSync(
    join(folder, 'about.json'),
    JSON.stringify({ seedVersion: session.seedVersion }),
  );
  app = start();
}
await app.running.stop();
app.clock.close();
await server.close();
rmSync(work, { recursive: true, force: true });
console.log('\ndone');
