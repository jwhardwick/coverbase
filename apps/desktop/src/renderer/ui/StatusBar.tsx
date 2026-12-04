import { watchedOf } from '../../present/state.ts';
import { statusOf } from '../../present/status.ts';
import { cx } from '../hooks/cx.ts';
import { useBoard, useDeskActions, useView } from '../state/desk.tsx';
import styles from './StatusBar.module.css';
import { type DotTone, StatusDot } from './StatusDot.tsx';

const DOT_TONE = {
  down: 'alert',
  wait: 'need',
  busy: 'busy',
  fine: 'muted',
} as const satisfies Record<string, DotTone>;

export function StatusBar({ className }: { className?: string }) {
  const board = useBoard();
  const view = useView();
  const { openConnections } = useDeskActions();
  const { tone, text, detail, progress } = statusOf(
    view,
    watchedOf(board),
    board.now,
  );
  return (
    <button
      type="button"
      className={cx(styles.status, className)}
      data-status-bar="true"
      data-tone={tone}
      aria-label={`Connections: ${text}`}
      title="Connections"
      onClick={openConnections}
    >
      <StatusDot tone={DOT_TONE[tone]} />
      <span className={styles.what}>{text}</span>
      {progress !== null && (
        <span className={styles.bar} aria-hidden="true">
          <i style={{ width: `${Math.round(progress * 100)}%` }} />
        </span>
      )}
      {detail && <span className={styles.detail}>· {detail}</span>}
      <span className={styles.go} aria-hidden="true">
        ›
      </span>
    </button>
  );
}
