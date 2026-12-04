import type { Commitment } from '../../../core/commitments/build.ts';
import { theCase } from '../../../present/copy.ts';
import { foundOf } from '../../../present/facts.ts';
import { onDayFor, today } from '../../../present/format.ts';
import { nextOf, outcomeOf } from '../../../present/status.ts';
import { cx } from '../../hooks/cx.ts';
import { useBoard } from '../../state/desk.tsx';
import { ReceivedIcon, SentIcon } from '../../ui/Icons.tsx';
import { Quote } from '../../ui/Quote.tsx';
import styles from './CaseTimeline.module.css';
import { Mail } from './MailViewer.tsx';

export function CaseTimeline({
  c,
  showing,
}: {
  c: Commitment;
  showing: string | null;
}) {
  const board = useBoard();
  const found = foundOf(c);
  if (!c.asked) return null;
  const latest = c.asked.reply?.itemId;
  const outcome = outcomeOf(c);
  const next = nextOf(c);
  const letters = c.letters.filter((l) => l.at >= c.asked!.first.at);

  const step = (title: string, at: number | null, small?: string | null) => (
    <p className={styles.step} data-case-step="true">
      <b>{title}</b>
      {at !== null && <time>{onDayFor(today(at), board.now)}</time>}
      {small && <small>{small}</small>}
    </p>
  );

  return (
    <section aria-label={theCase.title}>
      <h2 className={styles.heading}>{theCase.title}</h2>
      <ol className={styles.case} data-case="true">
        {found && (
          <li className={styles.entry}>
            {step(found.line, found.at)}
            <div className={styles.said} data-selectable="true">
              {found.sources.map((s) => (
                <Quote key={JSON.stringify(s)} source={s} />
              ))}
            </div>
          </li>
        )}
        {letters.map((l, n) => {
          const title = l.mine
            ? n === 0
              ? theCase.asked(c.asked!)
              : theCase.again
            : theCase.replied(c.company);
          const who =
            board.items[l.itemId]?.from?.replace(/.*<|>.*/g, '') ?? '';
          return (
            <li className={styles.entry} key={l.itemId}>
              {step(title, l.at)}
              <Mail
                key={String(l.itemId === latest || l.itemId === showing)}
                id={l.itemId}
                startOpen={l.itemId === latest || l.itemId === showing}
                variant="box"
              >
                {l.mine ? <SentIcon /> : <ReceivedIcon />}
                <span>
                  {l.mine
                    ? `To ${c.actions.find((a) => a.kind === 'challenge' || a.kind === 'reply')?.to ?? who}`
                    : `From ${who}`}
                </span>
              </Mail>
            </li>
          );
        })}
        <li className={styles.entry} data-good={outcome.good}>
          {step(outcome.text, null, outcome.how)}
        </li>
        {next && (
          <li className={cx(styles.entry, styles.next)} data-case-next="true">
            {step(theCase.next, null, next)}
          </li>
        )}
      </ol>
    </section>
  );
}
