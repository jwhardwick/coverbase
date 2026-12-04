import { type RefObject, useCallback, useLayoutEffect, useRef } from 'react';
import { isStill } from './preferences.ts';

const SLIDE = { duration: 260, easing: 'cubic-bezier(.2, .9, .25, 1)' };
const FADE = { duration: 200, easing: 'ease-out' };

export type FlipSnapshot = Map<string, number>;

export function capturePositions(container: Element): FlipSnapshot | null {
  if (isStill()) return null;
  return new Map(
    [
      ...container.querySelectorAll<HTMLElement>(
        '[data-key], [data-glide]:not([hidden])',
      ),
    ].map((el) => [el.dataset.key ?? 'glide', el.getBoundingClientRect().top]),
  );
}

function measureRelative(view: HTMLElement): Map<string, number> {
  const base = view.firstElementChild!.getBoundingClientRect().top;
  return new Map(
    [...view.querySelectorAll<HTMLElement>('[data-key]')].map((el) => [
      el.dataset.key!,
      el.getBoundingClientRect().top - base,
    ]),
  );
}

function animateOrderChange(
  view: HTMLElement,
  previous: Map<string, number>,
): void {
  const { top: shown, bottom } = view.getBoundingClientRect();
  const base = view.firstElementChild!.getBoundingClientRect().top;
  for (const el of view.querySelectorAll<HTMLElement>('[data-key]')) {
    const { top, height } = el.getBoundingClientRect();
    const from = previous.get(el.dataset.key!);
    if (from === undefined) {
      if (top <= bottom && top + height >= shown)
        el.animate({ opacity: [0, 1] }, FADE);
      continue;
    }
    const by = from - (top - base);
    if (Math.abs(by) > 0.5 && top + by <= bottom && top + height >= shown)
      el.animate({ transform: [`translateY(${by}px)`, 'none'] }, SLIDE);
  }
}

function animateArrival(view: HTMLElement, previous: FlipSnapshot): void {
  const { top: shown, bottom } = view.getBoundingClientRect();
  for (const el of view.querySelectorAll<HTMLElement>('[data-key]')) {
    const { top, height } = el.getBoundingClientRect();
    if (top > bottom || top + height < shown) continue;
    const from = previous.get(el.dataset.key!);
    if (from === undefined) el.animate({ opacity: [0, 1] }, FADE);
    else if (Math.abs(from - top) > 0.5)
      el.animate({ transform: [`translateY(${from - top}px)`, 'none'] }, SLIDE);
  }
  const glide = view.querySelector<HTMLElement>('[data-glide]:not([hidden])');
  const from = previous.get('glide');
  if (glide && from !== undefined) {
    const now = glide.style.transform;
    const top = glide.getBoundingClientRect().top;
    if (Math.abs(from - top) > 0.5)
      glide.animate(
        { transform: [`${now} translateY(${from - top}px)`, now] },
        SLIDE,
      );
  }
}

export function useFlipCapture(columnRef: RefObject<HTMLDivElement | null>) {
  const pending = useRef<FlipSnapshot | null>(null);
  const capture = useCallback(() => {
    if (columnRef.current)
      pending.current = capturePositions(columnRef.current);
  }, [columnRef]);
  const consume = useCallback((): FlipSnapshot | null => {
    const snap = pending.current;
    pending.current = null;
    return snap;
  }, []);
  return { capture, consume };
}

export function useFlipList(
  viewRef: RefObject<HTMLDivElement | null>,
  order: string,
  consumeArrival: () => FlipSnapshot | null,
): void {
  const settled = useRef<{ order: string; tops: Map<string, number> } | null>(
    null,
  );
  useLayoutEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const arrival = consumeArrival();
    if (arrival) animateArrival(view, arrival);
  }, [consumeArrival, viewRef]);

  useLayoutEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const prev = settled.current;
    if (prev && prev.order === order) return;
    if (prev && !isStill()) animateOrderChange(view, prev.tops);
    settled.current = { order, tops: measureRelative(view) };
  }, [order, viewRef]);
}
