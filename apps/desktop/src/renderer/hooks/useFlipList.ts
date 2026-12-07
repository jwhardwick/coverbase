import { type RefObject, useCallback, useLayoutEffect, useRef } from 'react';
import { isStill } from './preferences.ts';

const SLIDE = { duration: 260, easing: 'cubic-bezier(.2, .9, .25, 1)' };
const FADE = { duration: 200, easing: 'ease-out' };

export type FlipSnapshot = Map<string, number>;

export function layoutTop(el: HTMLElement, ancestor: HTMLElement): number {
  let top = 0;
  let cur: HTMLElement | null = el;
  while (cur && cur !== ancestor) {
    top += cur.offsetTop;
    cur = cur.offsetParent as HTMLElement | null;
    if (cur && cur !== ancestor) top += cur.clientTop;
  }
  return top;
}

function cancelWaapi(el: Element): void {
  for (const a of el.getAnimations()) {
    if (!(a instanceof CSSTransition) && !(a instanceof CSSAnimation))
      a.cancel();
  }
}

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
  const listing = view.firstElementChild as HTMLElement;
  return new Map(
    [...view.querySelectorAll<HTMLElement>('[data-key]')].map((el) => [
      el.dataset.key!,
      layoutTop(el, listing),
    ]),
  );
}

function animateOrderChange(
  view: HTMLElement,
  previous: Map<string, number>,
): void {
  const listing = view.firstElementChild as HTMLElement;
  const { top: shown, bottom } = view.getBoundingClientRect();
  const base = listing.getBoundingClientRect().top;
  let openDelta: { to: number; by: number } | null = null;
  for (const el of view.querySelectorAll<HTMLElement>('[data-key]')) {
    cancelWaapi(el);
    const nextTop = layoutTop(el, listing);
    const top = base + nextTop;
    const height = el.offsetHeight;
    const from = previous.get(el.dataset.key!);
    if (from === undefined) {
      if (top <= bottom && top + height >= shown)
        el.animate({ opacity: [0, 1] }, FADE);
      continue;
    }
    const by = from - nextTop;
    if (Math.abs(by) > 0.5 && top + by <= bottom && top + height >= shown) {
      el.animate({ transform: [`translateY(${by}px)`, 'none'] }, SLIDE);
      if (el.dataset.open === 'true') openDelta = { to: nextTop, by };
    }
  }
  const glide = view.querySelector<HTMLElement>('[data-glide]:not([hidden])');
  if (glide && openDelta && glide.style.transition === 'none') {
    cancelWaapi(glide);
    const { to, by } = openDelta;
    glide.animate(
      { transform: [`translateY(${to + by}px)`, `translateY(${to}px)`] },
      SLIDE,
    );
  }
}

function animateArrival(view: HTMLElement, previous: FlipSnapshot): void {
  const listing = view.firstElementChild as HTMLElement;
  const { top: shown, bottom } = view.getBoundingClientRect();
  const base = listing.getBoundingClientRect().top;
  for (const el of view.querySelectorAll<HTMLElement>('[data-key]')) {
    cancelWaapi(el);
    const top = base + layoutTop(el, listing);
    const height = el.offsetHeight;
    if (top > bottom || top + height < shown) continue;
    const from = previous.get(el.dataset.key!);
    if (from === undefined) el.animate({ opacity: [0, 1] }, FADE);
    else if (Math.abs(from - top) > 0.5)
      el.animate({ transform: [`translateY(${from - top}px)`, 'none'] }, SLIDE);
  }
  const glide = view.querySelector<HTMLElement>('[data-glide]:not([hidden])');
  const from = previous.get('glide');
  if (glide && from !== undefined) {
    cancelWaapi(glide);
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
