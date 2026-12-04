export const ICONS = [
  'power',
  'gas',
  'water',
  'internet',
  'phone',
  'insurance',
  'home',
  'council',
  'bank',
  'car',
  'transport',
  'health',
  'fitness',
  'music',
  'video',
  'news',
  'software',
  'storage',
  'tracker',
  'food',
  'education',
  'charity',
  'shopping',
  'tools',
] as const;
export type Icon = (typeof ICONS)[number];

export const COLOURS = [
  'teal',
  'blue',
  'plum',
  'amber',
  'green',
  'indigo',
  'pink',
  'olive',
  'violet',
  'brown',
  'forest',
  'slate',
] as const;
export type Colour = (typeof COLOURS)[number];

export type Mark = { type: 'icon'; icon: Icon } | { type: 'initials' };
export type Logo = { colour: Colour; mark: Mark | null };
export type ShownLogo = Logo & { found: Icon | null };
export type LogoPick = 'found' | 'initials';
export type NewLogo = Logo & { anchors: string[]; by: 'model' | 'person' };
export type SavedLogo = NewLogo & { id: number };
export type Subject = { items: string[]; payments: string[] };

export function logoFor(
  s: Subject,
  saved: SavedLogo[],
  now: (id: string) => string,
): SavedLogo | null {
  const mine = new Set([...s.items, ...s.payments]);
  const found = saved.filter((l) =>
    l.anchors.some((a) => mine.has(a) || mine.has(now(a))),
  );
  return found.findLast((l) => l.by === 'person') ?? found[0] ?? null;
}

export function foundFor(
  s: Subject,
  saved: SavedLogo[],
  now: (id: string) => string,
): Icon | null {
  const mark = logoFor(
    s,
    saved.filter((l) => l.by === 'model'),
    now,
  )?.mark;
  return mark?.type === 'icon' ? mark.icon : null;
}

export function picked(
  s: Subject,
  pick: LogoPick,
  saved: SavedLogo[],
  now: (id: string) => string,
): NewLogo | null {
  const current = logoFor(s, saved, now);
  const found = foundFor(s, saved, now);
  const mark: Mark | null =
    pick === 'initials'
      ? { type: 'initials' }
      : pick === 'found' && found
        ? { type: 'icon', icon: found }
        : null;
  if (
    !current ||
    !mark ||
    JSON.stringify(mark) === JSON.stringify(current.mark)
  )
    return null;
  return {
    anchors: [...s.items, ...s.payments],
    colour: current.colour,
    mark,
    by: 'person',
  };
}

export function grown(
  all: Subject[],
  saved: SavedLogo[],
  now: (id: string) => string,
): { id: number; anchors: string[] }[] {
  const anchors = new Map(saved.map((l) => [l.id, new Set(l.anchors)]));
  for (const s of all) {
    const l = logoFor(s, saved, now);
    if (l)
      for (const a of [...s.items, ...s.payments]) anchors.get(l.id)!.add(a);
  }
  return saved
    .filter((l) => anchors.get(l.id)!.size > l.anchors.length)
    .map((l) => ({ id: l.id, anchors: [...anchors.get(l.id)!] }));
}

export function give(
  all: Subject[],
  saved: SavedLogo[],
  now: (id: string) => string,
): NewLogo[] {
  const used = new Map<Colour, number>(COLOURS.map((c) => [c, 0]));
  const use = (c: Colour) => used.set(c, used.get(c)! + 1);
  const without = all.filter((s) => {
    const l = logoFor(s, saved, now);
    if (l) use(l.colour);
    return l === null;
  });
  return without.map((s) => {
    const colour = COLOURS.reduce((least, c) =>
      used.get(c)! < used.get(least)! ? c : least,
    );
    use(colour);
    return {
      anchors: [...s.items, ...s.payments],
      colour,
      mark: null,
      by: 'model',
    };
  });
}
