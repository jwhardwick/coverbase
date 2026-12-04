import { leaves, leavesInFull } from '../../../present/format.ts';
import type { Expected, Marker } from '../../../present/rows.ts';
import { DayLabel } from './DayLabel.tsx';
import styles from './TimelineMarker.module.css';

export function TimelineMarker({
  marker: { label, day },
  isToday,
  expected,
}: {
  marker: Marker;
  isToday: boolean;
  expected: Expected | null;
}) {
  const sums = expected && leaves(expected);
  return (
    <div
      className={styles.marker}
      data-marker="true"
      data-key={`marker ${label}`}
      data-day={day}
      data-today={isToday}
    >
      <i className={styles.tick} />
      <DayLabel day={day} strong className={styles.date} />
      <b className={styles.label}>{label}</b>
      <hr className={styles.rule} />
      {sums && (
        <span className={styles.sum} title={leavesInFull(expected, day)}>
          {sums}
        </span>
      )}
    </div>
  );
}
