import { type ReactNode, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { type Laid, type Row, within } from '../../../present/rows.ts';
import styles from './PastHistory.module.css';

export const PEEK = 58;
const BEYOND = 600;

export function PastHistory({
  laid,
  stop,
  renderBill,
}: {
  laid: Laid;
  stop: string | null;
  renderBill: (r: Row) => ReactNode;
}) {
  const ref = useRef<HTMLElement>(null);
  const [range, setRange] = useState<[number, number]>(() =>
    within(laid, laid.height - PEEK - BEYOND, laid.height),
  );
  const lastRange = useRef(range);
  lastRange.current = range;

  useLayoutEffect(() => {
    const el = ref.current!.closest('[data-timeline]')!;
    const syncRange = () => {
      const next = within(
        laid,
        el.scrollTop - BEYOND,
        el.scrollTop + el.clientHeight + BEYOND,
      );
      if (next[0] === lastRange.current[0] && next[1] === lastRange.current[1])
        return;
      flushSync(() => setRange(next));
    };
    const sized = new ResizeObserver(syncRange);
    sized.observe(el);
    el.addEventListener('scroll', syncRange, { passive: true });
    return () => {
      sized.disconnect();
      el.removeEventListener('scroll', syncRange);
    };
  }, [laid]);

  const [first, after] = range;
  return (
    <section
      className={styles.past}
      ref={ref}
      data-past="true"
      style={{ height: laid.height }}
      data-count={laid.topOf.size}
      aria-label="Paid history"
    >
      {laid.placed
        .filter(
          (p, i) =>
            (i >= first && i < after) || ('row' in p && p.row.key === stop),
        )
        .map((p) =>
          'year' in p ? (
            <small key={p.year} className={styles.year} style={{ top: p.top }}>
              {p.year}
            </small>
          ) : (
            <div key={p.row.key} style={{ top: p.top }}>
              {renderBill(p.row)}
            </div>
          ),
        )}
    </section>
  );
}
