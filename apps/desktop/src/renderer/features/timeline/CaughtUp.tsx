import { fresh } from '../../../present/copy.ts';
import { money, onDay, today } from '../../../present/format.ts';
import type { Due } from '../../../present/rows.ts';
import { cx } from '../../hooks/cx.ts';
import { useBoard } from '../../state/desk.tsx';
import { Button } from '../../ui/Button.tsx';
import { CheckIcon } from '../../ui/Icons.tsx';
import { Kbd } from '../../ui/Kbd.tsx';
import styles from './CaughtUp.module.css';

export type AddedSummary = {
  n: number;
  keep: () => void;
  look: () => void;
};

export function CaughtUp({
  due,
  added,
  onShowEverything,
  fullWidth = false,
  className,
}: {
  due: Due[];
  added: AddedSummary | null;
  onShowEverything?: () => void;
  fullWidth?: boolean;
  className?: string;
}) {
  const board = useBoard();
  const next = due.find(
    ({ c, day }) => c.record.next?.amount && day >= today(board.now),
  );
  const waiting = board.commitments.filter((c) => c.waiting);

  return (
    <section
      className={cx(styles.caughtUp, fullWidth && styles.full, className)}
      data-caught-up="true"
      role="status"
    >
      <i className={styles.badge}>
        <CheckIcon />
      </i>
      <b className={styles.title}>Nothing needs you</b>
      {next && (
        <span>
          Next up is {next.c.company}, {money(next.c.record.next!.amount!)} on{' '}
          {onDay(next.day)}.
        </span>
      )}
      {waiting.map((c) => (
        <span key={c.id}>
          {c.company} is waiting on a reply to your letter.
        </span>
      ))}
      {added && (
        <>
          <span>{fresh.line(added.n)}</span>
          <div className={styles.chips}>
            <Button variant="chip" onClick={added.keep}>
              {fresh.keep(added.n)}
            </Button>
            <Button variant="chip" onClick={added.look}>
              {fresh.look(added.n)}
            </Button>
          </div>
        </>
      )}
      {onShowEverything && (
        <Button
          variant="secondary"
          className={styles.showAll}
          onClick={onShowEverything}
        >
          Show everything <Kbd>e</Kbd>
        </Button>
      )}
    </section>
  );
}
