import type { Commitment } from '../../../core/commitments/build.ts';
import { money, today } from '../../../present/format.ts';
import { type Due, paymentsOf, restOf } from '../../../present/rows.ts';
import { look } from '../../../present/state.ts';
import { noteOf, sum } from '../../../present/status.ts';
import { useBoard, useDeskActions } from '../../state/desk.tsx';
import { Logo } from '../../ui/Logo.tsx';
import billStyles from './BillRow.module.css';
import { DayLabel, EmptyDay } from './DayLabel.tsx';
import styles from './RestSection.module.css';

export function RestSection({ due }: { due: Due[] }) {
  const board = useBoard();
  const { openCommitment } = useDeskActions();
  const { later, finished } = restOf(board, due);

  const renderGroup = (
    label: string,
    list: Commitment[],
    describe: (c: Commitment) => {
      day: string | undefined;
      note: string | null;
      amount: string | null;
    },
  ) =>
    list.length > 0 && (
      <section aria-label={label} data-rest="true" data-key={`rest ${label}`}>
        <h3 className={styles.heading}>
          {label}
          <small>{label === 'Finished' ? list.length : 'no date yet'}</small>
        </h3>
        {list.map((c) => {
          const { day, note, amount } = describe(c);
          return (
            <button
              type="button"
              key={c.id}
              className={billStyles.bill}
              data-bill="true"
              data-kind="rest"
              data-company={c.company}
              data-look={look(c)}
              title={`Everything about ${c.company}`}
              onClick={() => openCommitment(c.id)}
            >
              <i className={billStyles.railDot} />
              <span className={billStyles.body}>
                {day ? <DayLabel day={day} /> : <EmptyDay />}
                <span className={billStyles.mark}>
                  <Logo c={c} size="row" />
                </span>
                <span className={billStyles.label}>
                  <span className={billStyles.name}>{c.company}</span>
                  {note && <em className={billStyles.note}>· {note}</em>}
                </span>
                <b className={billStyles.amount}>{amount ?? '—'}</b>
              </span>
            </button>
          );
        })}
      </section>
    );

  return (
    <>
      {renderGroup('Later', later, (c) => ({
        day: c.record.next?.date,
        note: noteOf(c, board.now),
        amount: sum(c),
      }))}
      {renderGroup('Finished', finished, (c) => {
        const last = paymentsOf(board, c).at(-1)?.payment;
        return {
          day: last && today(last.at),
          note: c.record.stopped ? 'cancelled' : 'ended',
          amount: last ? money(last.money) : null,
        };
      })}
    </>
  );
}
