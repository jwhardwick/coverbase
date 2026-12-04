import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, extname, join } from 'node:path';
import type { Clock } from './clock.ts';
import type { World } from './world.ts';

export function startDropping(
  world: () => World,
  clock: Clock,
  dir: string,
): () => void {
  let from = world();
  let done = 0;
  const list = join(dir, '.dropped.json');
  let written: string[] = [];
  for (const name of earlier(list))
    rmSync(join(dir, basename(name)), { force: true });
  rmSync(list, { force: true });
  const drop = () => {
    const w = world();
    if (w !== from) {
      for (const path of written) rmSync(path, { force: true });
      [from, done, written] = [w, 0, []];
      rmSync(list, { force: true });
    }
    for (; done < w.documents.length; done++) {
      const d = w.documents[done]!;
      mkdirSync(dir, { recursive: true });
      written.push(writeNew(dir, basename(d.filename), d.bytes));
      writeFileSync(list, JSON.stringify(written.map((p) => basename(p))));
    }
  };
  drop();
  return clock.on(drop);
}

function earlier(list: string): string[] {
  try {
    return JSON.parse(readFileSync(list, 'utf8')) as string[];
  } catch {
    return [];
  }
}

function writeNew(dir: string, name: string, bytes: Uint8Array): string {
  const ext = extname(name);
  for (let n = 1; ; n++) {
    const path = join(
      dir,
      n === 1 ? name : `${basename(name, ext)} (${n})${ext}`,
    );
    try {
      writeFileSync(path, bytes, { flag: 'wx' });
      return path;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
    }
  }
}
