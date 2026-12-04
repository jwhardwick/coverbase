import pattern from '../../../seed/pattern.json' with { type: 'json' };
import { background, type Pattern } from './background.ts';
import { seedFrom } from './stories/engine.ts';
import { stories } from './stories/index.ts';
import type { Seed } from './world.ts';

const SEED_NUMBER = 20260202;

export function fullSeed(): Seed {
  return seedFrom(stories, background(pattern as Pattern, SEED_NUMBER));
}
