import type { Subject } from './logos.ts';

export const KINDS = [
  'locked_in',
  'free_to_change',
  'optional',
  'one_off',
] as const;
export type Kind = (typeof KINDS)[number];

export type NewKind = {
  anchors: string[];
  kind: Kind | null;
  withMail: boolean;
};
export type SavedKind = NewKind & { id: number };

export function kindFor(
  s: Subject,
  saved: SavedKind[],
  now: (id: string) => string,
): SavedKind | null {
  const mine = new Set([...s.items, ...s.payments]);
  const found = saved.filter((k) =>
    k.anchors.some((a) => mine.has(a) || mine.has(now(a))),
  );
  return found.findLast((k) => k.withMail) ?? found.at(-1) ?? null;
}

export function kindUnasked(
  s: Subject,
  saved: SavedKind[],
  now: (id: string) => string,
): boolean {
  const found = kindFor(s, saved, now);
  return found === null || (s.items.length > 0 && !found.withMail);
}

export function grownKinds(
  all: Subject[],
  saved: SavedKind[],
  now: (id: string) => string,
): { id: number; anchors: string[] }[] {
  const anchors = new Map(saved.map((k) => [k.id, new Set(k.anchors)]));
  for (const s of all) {
    const k = kindFor(s, saved, now);
    if (k)
      for (const a of [...s.items, ...s.payments]) anchors.get(k.id)!.add(a);
  }
  return saved
    .filter((k) => anchors.get(k.id)!.size > k.anchors.length)
    .map((k) => ({ id: k.id, anchors: [...anchors.get(k.id)!] }));
}
