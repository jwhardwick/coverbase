import { Clock } from '../src/clock.ts';
import { buildServer } from '../src/server.ts';
import type { Story } from '../src/stories/types.ts';
import { type Engine, type Seed, World } from '../src/world.ts';

export async function serve(
  seed: Seed,
  engine: Engine | null = null,
  stories: Story[] = [],
) {
  const world = new World(seed, engine);
  const clock = new Clock(world);
  const app = buildServer({ world: () => world, clock, stories });
  const base = await app.listen({ port: 0, host: '127.0.0.1' });
  const get = async <T = unknown>(path: string) => {
    const r = await fetch(base + path);
    return {
      status: r.status,
      body: (r.headers.get('content-type')?.includes('json')
        ? await r.json()
        : await r.bytes()) as T,
    };
  };
  const post = async <T = unknown>(path: string, body: unknown) => {
    const r = await fetch(base + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    return { status: r.status, body: (await r.json()) as T };
  };
  return { world, clock, base, get, post, close: () => app.close() };
}
