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

  useLayoutEffect(() => {
    void order;
    const el = ref.current!;
    const top = open === null ? null : measure(open, el.parentElement!);
    el.hidden = top === null;
    if (open === null || top === null) {
      had.current = null;
      return;
    }
    if (had.current?.open === open && had.current.top === top) return;
    el.style.transition =
      had.current === null || had.current.open === open ? 'none' : '';
    el.style.transform = `translateY(${top}px)`;
    had.current = { open, top };
  }, [open, order]);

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
