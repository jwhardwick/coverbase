import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export const APPEARANCES = ['system', 'light', 'dark'] as const;
export type Appearance = (typeof APPEARANCES)[number];

export function readAppearance(path: string): Appearance {
  try {
    const saved = (
      JSON.parse(readFileSync(path, 'utf8')) as { appearance?: unknown }
    ).appearance;
    return APPEARANCES.find((a) => a === saved) ?? 'system';
  } catch {
    return 'system';
  }
}

export function saveAppearance(path: string, appearance: Appearance): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(`${path}.new`, JSON.stringify({ appearance }));
  renameSync(`${path}.new`, path);
}
