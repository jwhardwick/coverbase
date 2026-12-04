import { cx } from '../hooks/cx.ts';
import styles from './BackLink.module.css';
import { Button } from './Button.tsx';
import { Kbd } from './Kbd.tsx';

export function BackLink({
  onBack,
  spaced = false,
}: {
  onBack: () => void;
  spaced?: boolean;
}) {
  return (
    <div className={cx(styles.back, spaced && styles.spaced)}>
      <Button
        variant="link"
        className={styles.button}
        onClick={onBack}
        aria-label="Back to the timeline"
      >
        ‹ Timeline <Kbd>←</Kbd>
      </Button>
    </div>
  );
}
