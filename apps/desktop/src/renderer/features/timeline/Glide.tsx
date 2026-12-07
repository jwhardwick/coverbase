import { useEffectEvent, useLayoutEffect, useRef } from 'react';
import styles from './Glide.module.css';

export function Glide({
  open,
  order,
  topOf,
}: {
  open: string | null;
  order: string;
  topOf: (key: string, listing: Element) => number | null;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const had = useRef<{ open: string; top: number } | null>(null);
  const measure = useEffectEvent((key: string, listing: Element) =>
    topOf(key, listing),
  );

  const sync = useEffectEvent((target: string | null, snap: boolean) => {
    const el = ref.current;
    if (!el?.parentElement) return;
    const top = target === null ? null : measure(target, el.parentElement);
    el.hidden = top === null;
    if (target === null || top === null) {
      had.current = null;
      return;
    }
    if (had.current?.open === target && had.current.top === top) return;
    for (const a of el.getAnimations()) {
      if (!(a instanceof CSSTransition) && !(a instanceof CSSAnimation))
        a.cancel();
    }
    el.style.transition =
      snap || had.current === null || had.current.open === target ? 'none' : '';
    el.style.transform = `translateY(${top}px)`;
    had.current = { open: target, top };
  });

  useLayoutEffect(() => {
    void order;
    sync(open, false);
  }, [open, order]);

  useLayoutEffect(() => {
    const listing = ref.current?.parentElement;
    if (!listing) return;
    const sized = new ResizeObserver(() =>
      sync(had.current?.open ?? null, true),
    );
    sized.observe(listing);
    return () => sized.disconnect();
  }, []);

  return (
    <div
      className={styles.glide}
      ref={ref}
      data-glide="true"
      aria-hidden="true"
      hidden
    >
      <span className={styles.surface} />
    </div>
  );
}
