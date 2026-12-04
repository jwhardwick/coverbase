import { onDay } from '../../../present/format.ts';
import { cx } from '../../hooks/cx.ts';
import styles from './DayLabel.module.css';

export function DayLabel({
  day,
  strong = false,
  className,
}: {
  day: string;
  strong?: boolean;
  className?: string;
}) {
  const [weekday, n, month] = onDay(day).split(' ');
  return (
    <span className={cx(styles.date, strong && styles.strong, className)}>
      <span className={styles.weekday}>{weekday}</span>{' '}
      <span className={styles.day}>{n!.padStart(2, '0')}</span>{' '}
      <span>{month}</span>
    </span>
  );
}

export function EmptyDay({ className }: { className?: string }) {
  return <span className={cx(styles.date, className)} />;
}
