import {
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { flushSync } from 'react-dom';
import { menuBar } from '../../../present/copy.ts';
import {
  dueRows,
  historyOf,
  type Paid,
  type Row,
} from '../../../present/rows.ts';
import { isNew, needsYou } from '../../../present/state.ts';
import { cx } from '../../hooks/cx.ts';
import { isTyping } from '../../hooks/keys.ts';
import { useFlipCapture } from '../../hooks/useFlipList.ts';
import { useKeybindings } from '../../hooks/useKeybindings.ts';
import { useBoard, useDeskActions } from '../../state/desk.tsx';
import {
  isComing,
  type Place,
  paidKeys,
  reconcilePlace,
  SHOWN_BY,
  type Shows,
  staysHeld,
  type TimelineSnapshot,
} from '../../state/navigation.ts';
import { BrandMark } from '../../ui/Icons.tsx';
import { StatusBar } from '../../ui/StatusBar.tsx';
import { StatusDot } from '../../ui/StatusDot.tsx';
import { InspectorCard } from '../inspector/InspectorCard.tsx';
import { type AddedSummary, CaughtUp } from './CaughtUp.tsx';
import { focusStop, TimelineList } from './TimelineList.tsx';
import styles from './TimelinePage.module.css';

const NOTHING: Paid[] = [];

export function TimelinePage({
  place,
  setPlace,
}: {
  place: Place;
  setPlace: (change: (was: Place) => Place) => void;
}) {
  const board = useBoard();
  const { keepQuiet, openCommitment } = useDeskActions();
  const { open, shows } = place;

  const due = useMemo(() => dueRows(board), [board]);
  const past = useMemo(() => historyOf(board), [board]);
  const before = useRef<TimelineSnapshot | null>(null);
  const previousAsking = before.current?.asking ?? [];

  const asking = due.filter(
    (r) => needsYou(r.c) || staysHeld(r, open, place.held, previousAsking),
  );
  const needing = asking.filter((r) => needsYou(r.c)).length;
  const newRows = due.filter((r) => isNew(r.c));
  const history = shows === 'everything' ? past : NOTHING;
  const rows =
    shows === 'needs'
      ? asking
      : shows === 'upcoming'
        ? due.filter((r) => isComing(r.c))
        : due;
  const all: Row[] = [...history, ...rows];
  const row = all.find((r) => r.key === open);

  const setOpen = (key: string | null) =>
    setPlace((was) => ({ ...was, open: key }));

  const [last, setLast] = useState(open);
  if (open !== null && open !== last) setLast(open);

  useEffect(() => {
    const current: TimelineSnapshot = {
      asking: asking.map((r) => r.key),
      shown: all.map((r) => r.key),
      shows,
      paid: paidKeys(board.commitments),
    };
    const previous = before.current ?? current;
    before.current = current;
    const heldKey =
      row && staysHeld(row, open, place.held, previous.asking) ? row.key : null;
    const next = reconcilePlace(
      place,
      current,
      previous,
      Boolean(row),
      heldKey,
    );
    if (
      next.open !== place.open ||
      next.shows !== place.shows ||
      next.held !== place.held
    )
      setPlace(() => next);
  });

  const stop =
    [open, last].find((key) => all.some((r) => r.key === key)) ??
    (rows[0] ?? all.at(-1))?.key ??
    null;

  const column = useRef<HTMLDivElement>(null);
  const { capture, consume } = useFlipCapture(column);

  useLayoutEffect(() => {
    if (column.current) focusStop(column.current);
  }, []);

  const step = (by: number) => {
    const at = all.findIndex((r) => r.key === (open ?? last));
    const to = at < 0 ? (by > 0 ? history.length : all.length - 1) : at + by;
    const next = all[to];
    if (next) setOpen(next.key);
    else if (open === null && all[at]) setOpen(all[at].key);
  };

  const choose = (to: Shows) => {
    if (to === shows) return;
    capture();
    setPlace((was) => ({ ...was, shows: to }));
  };

  useKeybindings('timeline', (e) => {
    if (isTyping(e)) return false;
    const by = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    const rest =
      e.key === 'ArrowRight' &&
      document.activeElement?.closest<HTMLElement>(
        '[data-bill][data-kind="rest"]',
      );
    if (by !== 0) {
      flushSync(() => step(by));
      if (column.current) focusStop(column.current);
      return true;
    }
    if (rest) {
      rest.click();
      return true;
    }
    if (e.key === 'ArrowRight' && row && !e.repeat) {
      openCommitment(row.c.id);
      return true;
    }
    if (e.key in SHOWN_BY && !e.repeat) {
      choose(SHOWN_BY[e.key]!);
      return true;
    }
    return false;
  });

  const showEverything = () => choose('everything');
  const added: AddedSummary | null =
    newRows.length === 0
      ? null
      : {
          n: newRows.length,
          keep: () => keepQuiet(newRows.map((r) => r.c)),
          look: () => {
            if (shows !== 'everything') capture();
            setPlace(() => ({
              open: newRows[0]!.key,
              shows: 'everything',
              held: null,
            }));
          },
        };

  const renderFilter = (to: Shows, label: ReactNode) => (
    <button
      type="button"
      className={styles.pickButton}
      aria-pressed={shows === to}
      onClick={() => choose(to)}
    >
      {label}
    </button>
  );

  const empty = shows === 'needs' && asking.length === 0;
  const pastShown = history.length > 0;

  return (
    <div
      className={cx(styles.page, pastShown && styles.hasPast)}
      data-timeline-page="true"
      data-empty={empty}
    >
      <header className={styles.top}>
        <StatusBar className={styles.status} />
        <div className={styles.here}>
          <div className={styles.brand}>
            <BrandMark />
            <h1 className="text-brand">{menuBar.name}</h1>
          </div>
          <fieldset className={styles.pick} data-pick="true" aria-label="Show">
            {renderFilter(
              'needs',
              <>
                <StatusDot tone={needing === 0 ? 'muted' : 'need'} />
                Needs you ({needing})
              </>,
            )}
            {renderFilter('upcoming', 'Upcoming')}
            {renderFilter('everything', 'Everything')}
          </fieldset>
        </div>
      </header>
      <div className={styles.column} ref={column}>
        <TimelineList
          key={shows}
          due={due}
          history={history}
          rows={rows}
          open={row?.key ?? null}
          stop={stop}
          shows={shows}
          empty={empty}
          more={shows === 'needs' && !empty ? due.length - asking.length : 0}
          added={added}
          onOpen={setOpen}
          onShowEverything={showEverything}
          consumeFlip={consume}
        />
      </div>
      {empty ? (
        <CaughtUp
          due={due}
          added={added}
          onShowEverything={showEverything}
          fullWidth
          className={styles.emptyCaughtUp}
        />
      ) : row ? (
        <InspectorCard
          key={row.key}
          row={row}
          at={rows.findIndex((r) => r.key === row.key)}
          of={rows.length}
          onStep={step}
          className={styles.side}
        />
      ) : (
        <CaughtUp due={due} added={added} className={styles.side} />
      )}
    </div>
  );
}
