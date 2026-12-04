import { cx } from '../hooks/cx.ts';
import styles from './StatusDot.module.css';

export type DotTone = 'muted' | 'alert' | 'need' | 'save' | 'busy';

export function StatusDot({
  tone = 'muted',
  className,
}: {
  tone?: DotTone;
  className?: string;
}) {
  return <i className={cx(styles.dot, className)} data-tone={tone} />;
}
