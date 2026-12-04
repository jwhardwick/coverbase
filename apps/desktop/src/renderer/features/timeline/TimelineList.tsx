import {
  Fragment,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
} from 'react';
import { fresh } from '../../../present/copy.ts';
import { today } from '../../../present/format.ts';
import {
  type Due,
  expectedBy,
  layOut,
  type Paid,
  ROW,
  type Row,
  timeOf,
} from '../../../present/rows.ts';
import { cx } from '../../hooks/cx.ts';
import { type FlipSnapshot, useFlipList } from '../../hooks/useFlipList.ts';
import { useBoard } from '../../state/desk.tsx';
import type { Shows } from '../../state/navigation.ts';
import { Button } from '../../ui/Button.tsx';
import { Kbd } from '../../ui/Kbd.tsx';
import { BillRow } from './BillRow.tsx';
import type { AddedSummary } from './CaughtUp.tsx';
import { Glide } from './Glide.tsx';
import { PastHistory, PEEK } from './PastHistory.tsx';
import { RestSection } from './RestSection.tsx';
import styles from './TimelineList.module.css';
import { TimelineMarker } from './TimelineMarker.tsx';

const ROOM = 64;

export const focusStop = (within: Element): void =>
  within
    .querySelector<HTMLElement>('[data-bill][tabindex="0"]')
    ?.focus({ preventScroll: true });

export function TimelineList({
  due,
  history,
  rows,
  open,
  stop,
  shows,
  empty,
  more,
  added,
  onOpen,
  onShowEverything,
  consumeFlip,
}: {
  due: Due[];
  history: Paid[];
  rows: Due[];
  open: string | null;
  stop: string | null;
  shows: Shows;
  empty: boolean;
  more: number;
  added: AddedSummary | null;
  onOpen: (key: string) => void;
  onShowEverything: () => void;
  consumeFlip: () => FlipSnapshot | null;
}) {
  const board = useBoard();
  const { now } = board;
  const view = useRef<HTMLDivElement>(null);
  const laid = useMemo(
    () => layOut(history, today(now).slice(0, 4)),
    [history, now],
  );
  const entries = useMemo(() => timeOf(rows, now), [rows, now]);
  const later = entries.findLastIndex((e) => !('c' in e)) + 1;
  const pastShown = history.length > 0;
  const order = useMemo(
    () =>
      `${history.length}\n${rows.map((r) => r.key).join('\n')}\n${entries.length}`,
    [history.length, rows, entries.length],
  );

  const topOf = (key: string, listing: Element): number | null => {
    const row = laid.topOf.has(key)
      ? null
      : listing.querySelector(
          `[data-ahead] [data-bill][data-key="${CSS.escape(key)}"]`,
        );
    return row
      ? row.getBoundingClientRect().top - listing.getBoundingClientRect().top
      : (laid.topOf.get(key) ?? null);
  };

  const peek = useEffectEvent(() => {
    view.current!.scrollTop = laid.height - PEEK;
  });
  useLayoutEffect(() => {
    if (pastShown) peek();
  }, [pastShown]);

  const placeOf = useEffectEvent((key: string) =>
    topOf(key, view.current!.firstElementChild!),
  );
  useLayoutEffect(() => {
    const top = open === null ? null : placeOf(open);
    if (top === null) return;
    const el = view.current!;
    if (top - ROOM < el.scrollTop) el.scrollTop = top - ROOM;
    else if (top + ROW + ROOM > el.scrollTop + el.clientHeight)
      el.scrollTop = top + ROW + ROOM - el.clientHeight;
  }, [open]);

  useLayoutEffect(() => {
    if (stop === null) return;
    const on = document.activeElement;
    if (on === null || on === document.body || view.current!.contains(on))
      focusStop(view.current!);
  }, [stop]);

  useFlipList(view, order, consumeFlip);

  const renderBill = (r: Row, same = false, hideRailDot = false) => (
    <BillRow
      row={r}
      open={open === r.key}
      isStop={stop === r.key}
      same={same}
      hideRailDot={hideRailDot}
      onOpen={() => onOpen(r.key)}
    />
  );

  const sameDay = (i: number) =>
    i > 0 && 'c' in entries[i - 1]! && entries[i - 1]!.day === entries[i]!.day;

  return (
    <div
      className={cx(
        styles.timeline,
        pastShown && styles.hasPast,
        empty && styles.empty,
      )}
      ref={view}
      data-timeline="true"
      data-scroll-region="true"
    >
      <div
        className={styles.listing}
        data-listing="true"
        data-open={open !== null}
      >
        <Glide open={open} order={order} topOf={topOf} />
        {pastShown && (
          <>
            <PastHistory laid={laid} stop={stop} renderBill={renderBill} />
            <p className={styles.hint} data-key="hint">
              Keep pressing <Kbd>↑</Kbd> for paid history
            </p>
          </>
        )}
        <div className={styles.ahead} data-ahead="true">
          <div className={styles.run}>
            {entries
              .slice(0, later)
              .map((e, i) =>
                'c' in e ? (
                  <Fragment key={e.key}>{renderBill(e, sameDay(i))}</Fragment>
                ) : (
                  <TimelineMarker
                    key={e.label}
                    marker={e}
                    isToday={e.day === today(now)}
                    expected={
                      shows === 'needs' ? null : expectedBy(board, e.day, due)
                    }
                  />
                ),
              )}
          </div>
          {later < entries.length && (
            <section aria-label="Later">
              <h3 className={styles.laterHeading} data-key="later">
                Later<small>more than a month away</small>
              </h3>
              {entries
                .slice(later)
                .map(
                  (e, i) =>
                    'c' in e && (
                      <Fragment key={e.key}>
                        {renderBill(e, sameDay(later + i), true)}
                      </Fragment>
                    ),
                )}
            </section>
          )}
          {more > 0 &&
            (added ? (
              <p className={styles.coming} data-key="coming">
                {fresh.line(added.n)}{' '}
                <Button
                  variant="link"
                  className={styles.comingLink}
                  onClick={added.keep}
                >
                  {fresh.keep(added.n)}
                </Button>{' '}
                ·{' '}
                <Button
                  variant="link"
                  className={styles.comingLink}
                  onClick={added.look}
                >
                  {fresh.look(added.n)}
                </Button>
              </p>
            ) : (
              <p className={styles.coming} data-key="coming">
                {more} more coming up, nothing to do.{' '}
                <Button
                  variant="link"
                  className={styles.comingLink}
                  onClick={onShowEverything}
                >
                  Show everything <Kbd className={styles.comingKbd}>e</Kbd>
                </Button>
              </p>
            ))}
          {shows === 'everything' && <RestSection due={due} />}
        </div>
      </div>
    </div>
  );
}
