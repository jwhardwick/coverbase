import { cx } from '../hooks/cx.ts';
import type { ToastMessage } from '../state/desk.tsx';
import { CheckIcon } from './Icons.tsx';
import styles from './Toast.module.css';

export function Toast({
  toast,
  onDone,
}: {
  toast: ToastMessage;
  onDone: () => void;
}) {
  return (
    <div
      className={cx(styles.toast, !toast.undo && styles.plain)}
      key={toast.key}
      data-toast="true"
      role="status"
      onAnimationEnd={onDone}
    >
      {!toast.undo && <CheckIcon />}
      {toast.text}
      {toast.undo && (
        <button
          type="button"
          className={styles.undo}
          onClick={() => {
            toast.undo!();
            onDone();
          }}
        >
          Undo
        </button>
      )}
    </div>
  );
}
