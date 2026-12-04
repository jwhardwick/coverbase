import { resolve } from 'node:path';
import { buildModelProxy } from './modelProxy.ts';
import { buildServer } from './server.ts';
import { createSession } from './session.ts';

const PORT = 4810;
const MODEL_PORT = 4811;
const UPSTREAM = (
  process.env.MODEL_URL ?? 'https://pilots.basecompute.co/e/de/v1'
).replace(/\/+$/, '');
const data = resolve(import.meta.dirname, '../../../.data');

const session = createSession({
  preparedDir: resolve(data, 'prepared'),
  documentsDir: resolve(data, 'documents'),
});
const { world, clock, stories } = session;
await buildServer({ world, clock, stories, session }).listen({
  port: PORT,
  host: '127.0.0.1',
});
await buildModelProxy({ world, upstream: UPSTREAM }).listen({
  port: MODEL_PORT,
  host: '127.0.0.1',
});
clock.live();
console.log(`control panel: http://127.0.0.1:${PORT}/panel`);
