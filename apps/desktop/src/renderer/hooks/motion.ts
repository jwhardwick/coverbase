import type { CSSProperties } from 'react';
import { flushSync } from 'react-dom';
import { isStill } from './preferences.ts';

export const motion = { slow: 1 };

export function travel(change: () => void): void {
  if (isStill() || !('startViewTransition' in document)) {
    change();
    return;
  }
  document.documentElement.style.setProperty('--slow', String(motion.slow));
  const { ready } = document.startViewTransition(() => flushSync(change));
  ready.catch(() => {});
}

type Part = 'mark' | 'name' | 'headline' | 'actions';

export const part = (id: string, what: Part): CSSProperties => ({
  viewTransitionName: `${what}-${id.replace(/[^a-zA-Z0-9]/g, (c) => `_${c.charCodeAt(0)}_`)}`,
  viewTransitionClass: what,
});
