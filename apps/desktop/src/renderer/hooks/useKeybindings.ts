import { useEffectEvent, useLayoutEffect } from 'react';

export type KeyLayer = 'overlay' | 'panel' | 'page' | 'timeline';

const ORDER: Record<KeyLayer, number> = {
  overlay: 4,
  panel: 3,
  page: 2,
  timeline: 1,
};

type Entry = {
  id: number;
  layer: KeyLayer;
  handle: (e: KeyboardEvent) => boolean;
};

const entries: Entry[] = [];
let nextId = 1;
let listening = false;

function dispatch(e: KeyboardEvent): void {
  const ordered = [...entries].sort(
    (a, b) => ORDER[b.layer] - ORDER[a.layer] || b.id - a.id,
  );
  for (const entry of ordered) {
    if (entry.handle(e)) {
      e.preventDefault();
      return;
    }
  }
}

function attach(): void {
  if (listening || entries.length === 0) return;
  listening = true;
  addEventListener('keydown', dispatch, true);
}

function detach(): void {
  if (!listening || entries.length > 0) return;
  listening = false;
  removeEventListener('keydown', dispatch, true);
}

export function useKeybindings(
  layer: KeyLayer,
  handler: (e: KeyboardEvent) => boolean,
  active = true,
): void {
  const onKey = useEffectEvent(handler);
  useLayoutEffect(() => {
    if (!active) return;
    const entry: Entry = { id: nextId++, layer, handle: (e) => onKey(e) };
    entries.push(entry);
    attach();
    return () => {
      const i = entries.indexOf(entry);
      if (i >= 0) entries.splice(i, 1);
      detach();
    };
  }, [layer, active]);
}
