import { useCallback, useState } from 'react';
import type { Action } from '../../../core/commitments/actions.ts';
import type { Commitment } from '../../../core/commitments/build.ts';
import type { Board } from '../../../core/view.ts';
import { expand, letterGoes } from '../../../present/copy.ts';
import { type Fact, rowsOf, type Top, topOf } from '../../../present/facts.ts';
import {
  away,
  kind,
  money,
  onDay,
  onDayYear,
  today,
} from '../../../present/format.ts';
import {
  isPaid,
  newlyPaid,
  type Paid,
  paidKey,
  paymentsOf,
  type Row,
} from '../../../present/rows.ts';
import { sum } from '../../../present/status.ts';
import { cx } from '../../hooks/cx.ts';
import { part } from '../../hooks/motion.ts';
import { useBoard, useDeskActions } from '../../state/desk.tsx';
import { Button } from '../../ui/Button.tsx';
import { CopyButton } from '../../ui/CopyButton.tsx';
import { Headline } from '../../ui/Headline.tsx';
import { SentIcon } from '../../ui/Icons.tsx';
import { EditableLogo } from '../../ui/Logo.tsx';
import { QuietState } from '../../ui/QuietState.tsx';
import { QuoteList, sourcesOf } from '../../ui/Quote.tsx';
import { Words } from '../commitment/MailViewer.tsx';
import { ActionBar } from './ActionBar.tsx';
import styles from './InspectorCard.module.css';

const YEAR = 365 * 24 * 3600_000;

export function InspectorCard({
  row,
  at,
  of,
  onStep,
  className,
}: {
  row: Row;
  at: number;
  of: number;
  onStep: (by: number) => void;
  className?: string;
}) {
  const board = useBoard();
  const { openCommitment } = useDeskActions();
  const [composing, setComposing] = useState(false);

  const handleOpenChange = useCallback((kind: Action['kind'] | null) => {
    setComposing(kind === 'challenge' || kind === 'reply');
  }, []);

  const { c } = row;
  const paidRow = isPaid(row);
  const paid = paymentsOf(board, c).map((p) => p.payment);
  const card = (paidRow ? row.payment : paid.at(-1))?.card ?? null;
  const top = paidRow ? paidTop(row, board.now) : topOf(c, board);

  return (
    <article
      className={cx(styles.card, composing && styles.composing, className)}
      data-card="true"
    >
      <header className={styles.header}>
        <EditableLogo c={c} size="panel" style={part(c.id, 'mark')} />
        <div className={styles.who} data-who="true">
          <strong style={part(c.id, 'name')} title={c.company}>
            {c.company}
          </strong>
          <small>{kind(c, card)}</small>
        </div>
        {paidRow ? (
          <span className={styles.amount} data-amount="true">
            {money(row.payment.money)}
          </span>
        ) : (
          <Amount c={c} />
        )}
      </header>
      <div
        className={cx(styles.inside, !paidRow && styles.withActions)}
        data-scroll-region="true"
      >
        {paidRow ? (
          <>
            <Headline c={c} top={top} />
            <QuoteList c={c} sources={[{ paymentId: row.id }]} />
            <Facts rows={paidRows(row, board)} />
          </>
        ) : (
          <>
            <Headline c={c} top={top} />
            {!composing && (
              <>
                <Said c={c} />
                <Facts rows={rowsOf(c, board, top)} />
                <Yours c={c} />
              </>
            )}
            <QuietState c={c} />
          </>
        )}
      </div>
      {!paidRow && (
        <ActionBar
          c={c}
          className={styles.cardActions}
          inCard
          onOpenChange={handleOpenChange}
        />
      )}
      <footer className={styles.step} data-step="true">
        <Button
          variant="icon"
          onClick={() => onStep(-1)}
          aria-label="Previous"
          title="Previous (↑)"
        >
          ↑
        </Button>
        <small>{paidRow ? 'Paid' : at < 0 ? '' : `${at + 1} of ${of}`}</small>
        <Button
          variant="icon"
          onClick={() => onStep(1)}
          aria-label="Next"
          title="Next (↓)"
        >
          ↓
        </Button>
        <span className={styles.push} />
        <Button
          variant="secondary"
          className={styles.open}
          shortcut="→"
          onClick={() => openCommitment(c.id)}
          title={expand.title}
        >
          {expand.label}
        </Button>
      </footer>
    </article>
  );
}

function Amount({ c }: { c: Commitment }) {
  const amount = sum(c);
  const was =
    c.asked?.outcome === 'lower' && c.happened[0]?.type === 'lower'
      ? money(c.asked.first.price ?? c.asked.price)
      : null;
  return (
    amount && (
      <span className={styles.amount} data-amount="true">
        {amount}
        {was && <s>{was}</s>}
      </span>
    )
  );
}

function Said({ c }: { c: Commitment }) {
  const [first] = c.happened;
  if (c.waiting) return null;
  if (first?.type === 'replied')
    return (
      <figure className={styles.replyQuote} data-selectable="true">
        <Words
          key={c.asked!.reply!.itemId}
          id={c.asked!.reply!.itemId}
          variant="inline"
        />
      </figure>
    );
  if (first?.type === 'lower')
    return <QuoteList c={c} sources={c.record.next?.from ?? []} />;
  return <QuoteList c={c} sources={sourcesOf(c)} />;
}

function Facts({ rows }: { rows: Fact[] }) {
  return (
    rows.length > 0 && (
      <dl className={styles.facts} data-facts="true">
        {rows.map((r) => (
          <div
            className={styles.factRow}
            key={r.label + r.value}
            data-act={r.act ?? false}
          >
            <dt>{r.label}</dt>
            <dd data-selectable="true">
              {r.copy ? <CopyButton text={r.copy} show={r.value} /> : r.value}
            </dd>
          </div>
        ))}
      </dl>
    )
  );
}

function Yours({ c }: { c: Commitment }) {
  const { openSource } = useDeskActions();
  const letter = c.asked && c.letters.findLast((l) => l.mine);
  return (
    letter && (
      <div className={styles.yours}>
        <SentIcon />
        <span>{letterGoes.yours}</span>
        <time>{onDay(today(letter.at))}</time>
        <Button variant="link" onClick={() => openSource(c, letter.itemId)}>
          {letterGoes.open}
        </Button>
      </div>
    )
  );
}

function paidTop({ c, id, payment, day }: Paid, now: number): Top {
  const mine =
    c.record.paid && newlyPaid(c) === paidKey(c, id) ? c.record.paid : null;
  return {
    big: `Paid on ${payment.at < now - YEAR ? onDayYear(day) : onDay(day)}`,
    line:
      mine &&
      `${mine.date < today(now) ? 'Was due' : 'Due'} ${onDay(mine.date)}`,
    also: [],
    late: false,
  };
}

function paidRows({ c }: Paid, { now }: Board): Fact[] {
  const { next } = c.record;
  return next
    ? [
        {
          label: 'Next',
          value: `${onDay(next.date)} · ${away(next.date, now)}`,
        },
      ]
    : [];
}
