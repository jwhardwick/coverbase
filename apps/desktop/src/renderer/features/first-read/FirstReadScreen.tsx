import { type CSSProperties, useState } from 'react';
import type { Board, View } from '../../../core/view.ts';
import { firstRead } from '../../../present/copy.ts';
import { dueRows } from '../../../present/rows.ts';
import { isNew, needsYou } from '../../../present/state.ts';
import { statusOf } from '../../../present/status.ts';
import { cx } from '../../hooks/cx.ts';
import styles from './FirstReadScreen.module.css';

export function FirstReadScreen({
  view,
  known,
  board,
  done,
}: {
  view: View;
  known: View;
  board: Board | null;
  done: () => void;
}) {
  const { mail, money, commitments, reading } = known.firstRead;
  const { tone, text, detail } = statusOf(
    view,
    0,
    view.time ?? known.time ?? 0,
  );
  const trouble =
    tone === 'down' || tone === 'wait'
      ? [text, detail].filter(Boolean).join(' · ')
      : null;
  const rows = known.firstRead.done && board ? dueRows(board) : null;
  const needs = rows ? rows.filter((r) => needsYou(r.c)).length : null;
  return (
    <section
      className={styles.screen}
      data-first-read="true"
      aria-label={firstRead.title}
    >
      <p
        role="status"
        className={needs === null ? styles.opening : styles.finished}
        onAnimationEnd={needs === null ? undefined : done}
      >
        {needs === null
          ? firstRead.opening
          : firstRead.finished(
              mail,
              commitments,
              needs,
              rows!.filter((r) => isNew(r.c)).length,
            )}
      </p>
      {needs === null && (
        <>
          <ul className={styles.does} data-does="true">
            {firstRead.does.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <dl className={styles.counts}>
            <Count label={firstRead.mail} n={mail} />
            <Count label={firstRead.money} n={money} />
            <Count label={firstRead.found} n={commitments} />
          </dl>
          <Changing text={trouble ?? reading} trouble={trouble !== null} />
        </>
      )}
    </section>
  );
}

function Count({ label, n }: { label: string; n: number }) {
  return (
    <div className={styles.countItem}>
      <dt>{label}</dt>
      <dd style={{ '--n': n } as CSSProperties}>
        <span className={styles.srOnly}>{n}</span>
      </dd>
    </div>
  );
}

type Line = { key: number; text: string; trouble: boolean };

function Changing({
  text,
  trouble,
}: {
  text: string | null;
  trouble: boolean;
}) {
  const [now, setNow] = useState<Line | null>(null);
  const [was, setWas] = useState<Line | null>(null);
  const [rested, setRested] = useState(true);
  if (
    text !== null &&
    rested &&
    (text !== now?.text || trouble !== now.trouble)
  ) {
    setWas(now);
    setNow({ key: (now?.key ?? 0) + 1, text, trouble });
    setRested(false);
  }
  const renderLine = (l: Line, phase: 'now' | 'was', end: () => void) => (
    <p
      key={l.key}
      className={cx(styles.line, styles[phase])}
      data-phase={phase}
      data-trouble={l.trouble}
      aria-hidden={l.trouble ? undefined : true}
      onAnimationEnd={end}
    >
      {l.text}
    </p>
  );
  return (
    <div className={styles.changing} data-changing="true">
      {was && renderLine(was, 'was', () => setWas(null))}
      {now ? (
        renderLine(now, 'now', () => setRested(true))
      ) : (
        <p className={styles.line} aria-hidden="true">
          {'\u00A0'}
        </p>
      )}
    </div>
  );
}
