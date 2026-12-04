import { away, money, onDayYear } from '../../../present/format.ts';
import { isPaid, type Row } from '../../../present/rows.ts';
import { isNew, look, needsYou } from '../../../present/state.ts';
import { noteOf, sideOf, sum, toneOf } from '../../../present/status.ts';
import { cx } from '../../hooks/cx.ts';
import { useBoard, useUnsent } from '../../state/desk.tsx';
import { Logo } from '../../ui/Logo.tsx';
import styles from './BillRow.module.css';
import { DayLabel } from './DayLabel.tsx';

export function BillRow({
  row,
  open,
  isStop,
  same,
  hideRailDot = false,
  onOpen,
}: {
  row: Row;
  open: boolean;
  isStop: boolean;
  same: boolean;
  hideRailDot?: boolean;
  onOpen: () => void;
}) {
  const { now } = useBoard();
  const unsentMap = useUnsent();
  const { c, day } = row;
  const paid = isPaid(row);
  const seen = paid ? 'paid' : look(c);
  const unsent = paid ? undefined : unsentMap.get(c.id)?.state;
  const note = paid
    ? null
    : unsent === 'sending'
      ? 'sending'
      : unsent === 'failed'
        ? 'not sent'
        : noteOf(c, now);
  const tone = unsent === 'failed' ? 'late' : paid ? null : toneOf(c);
  const side = paid ? null : sideOf(c, day, now);

  return (
    <button
      type="button"
      className={cx(styles.bill, hideRailDot && styles.noRailDot)}
      data-bill="true"
      data-kind={paid ? 'paid' : 'due'}
      data-key={row.key}
      data-company={c.company}
      data-day={day}
      data-open={open}
      data-look={seen}
      data-same={same}
      aria-expanded={open}
      tabIndex={isStop ? 0 : -1}
      title={`${c.company}, ${onDayYear(day)}, ${away(day, now)}`}
      onClick={(e) => {
        e.currentTarget.focus({ preventScroll: true });
        onOpen();
      }}
    >
      <i className={styles.railDot} />
      <span className={styles.body}>
        <DayLabel day={day} className={styles.date} />
        <span
          className={styles.mark}
          data-needs={!paid && needsYou(c)}
          data-new={!paid && isNew(c)}
        >
          <Logo c={c} size="row" />
        </span>
        <span className={styles.label}>
          <span className={styles.name}>{c.company}</span>
          {paid ? (
            <em className={styles.stamp}>Paid</em>
          ) : (
            note && (
              <em
                className={styles.note}
                data-note="true"
                data-tone={tone ?? undefined}
              >
                {tone === 'rise' ? note : `· ${note}`}
              </em>
            )
          )}
        </span>
        {side && (
          <span className={styles.count} data-tone={side.tone}>
            {side.text}
          </span>
        )}
        <b className={styles.amount}>
          {paid ? money(row.payment.money) : (sum(c) ?? '—')}
        </b>
      </span>
    </button>
  );
}
