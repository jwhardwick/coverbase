import type { ReactNode } from 'react';
import type { Commitment } from '../../core/commitments/build.ts';
import type { Source } from '../../core/commitments/record.ts';
import { onDayFor, today } from '../../present/format.ts';
import { settled } from '../../present/state.ts';
import { cx } from '../hooks/cx.ts';
import { useBoard, useDeskActions } from '../state/desk.tsx';
import styles from './Quote.module.css';

const MOST_QUOTES = 3;

export function sourcesOf(c: Commitment): Source[] {
  const all = settled(c)
    ? c.record.paid!.from
    : [
        ...c.happened.flatMap((h) => h.finding?.sources ?? []),
        ...c.findings.flatMap((f) => f.sources),
        ...(c.record.next?.from ?? []),
      ];
  return [...new Map(all.map((s) => [JSON.stringify(s), s])).values()];
}

export function QuoteList({
  c,
  sources,
}: {
  c: Commitment;
  sources: Source[];
}) {
  const board = useBoard();
  const { openSource } = useDeskActions();
  const shown = sources
    .filter((s) =>
      'itemId' in s ? board.items[s.itemId] : board.payments[s.paymentId],
    )
    .slice(0, MOST_QUOTES);
  return (
    shown.length > 0 && (
      <div className={styles.list} data-selectable="true">
        {shown.map((s) => (
          <Quote
            key={JSON.stringify(s)}
            source={s}
            onOpen={() => openSource(c, 'itemId' in s ? s.itemId : '')}
          />
        ))}
      </div>
    )
  );
}

export function Quote({
  source,
  onOpen,
  className,
}: {
  source: Source;
  onOpen?: () => void;
  className?: string;
}): ReactNode {
  const board = useBoard();
  const caption = (text: string) => (
    <figcaption>
      {onOpen ? (
        <button type="button" className={styles.cite} onClick={onOpen}>
          {text}
        </button>
      ) : (
        text
      )}
    </figcaption>
  );
  if ('paymentId' in source) {
    const p = board.payments[source.paymentId];
    return (
      p && (
        <figure
          className={cx(styles.quote, className)}
          data-quote="bank"
          data-selectable="true"
        >
          <blockquote>
            {p.description.toUpperCase()}&ensp;
            {(p.money.cents / 100).toFixed(2)}
          </blockquote>
          {caption(`Bank · paid ${onDayFor(today(p.at), board.now)}`)}
        </figure>
      )
    );
  }
  const i = board.items[source.itemId];
  return (
    <figure
      className={cx(styles.quote, className)}
      data-quote="item"
      data-selectable="true"
    >
      <blockquote>“{source.quote}”</blockquote>
      {i &&
        caption(
          [
            i.from?.replace(/\s*<.*/, '') ?? 'A document',
            i.title,
            onDayFor(today(i.at), board.now),
          ].join(' · '),
        )}
    </figure>
  );
}
