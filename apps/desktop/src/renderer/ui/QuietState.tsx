import type { Commitment } from '../../core/commitments/build.ts';
import { asideOf } from '../../present/state.ts';
import { quiet } from '../../present/status.ts';
import { cx } from '../hooks/cx.ts';
import { useBoard, useDeskActions } from '../state/desk.tsx';
import { Button } from './Button.tsx';
import styles from './QuietState.module.css';

export function QuietState({
  c,
  className,
}: {
  c: Commitment;
  className?: string;
}) {
  const board = useBoard();
  const { putBack } = useDeskActions();
  const state = quiet(c, board.now);
  return (
    state &&
    asideOf(c) && (
      <p className={cx(styles.state, className)}>
        {state}.{' '}
        <Button variant="link" onClick={() => putBack(c)}>
          Put it back
        </Button>
      </p>
    )
  );
}
