import { type ReactNode, useRef, useState } from 'react';
import type { Action } from '../../../core/commitments/actions.ts';
import type { Commitment } from '../../../core/commitments/build.ts';
import { signed } from '../../../present/copy.ts';
import {
  away,
  capital,
  comesBack,
  money,
  onDay,
  onDayFor,
} from '../../../present/format.ts';
import { letterFor } from '../../../present/letters.ts';
import { paymentsOf } from '../../../present/rows.ts';
import { isTyping } from '../../hooks/keys.ts';
import { useKeybindings } from '../../hooks/useKeybindings.ts';
import { useBoard, useDeskActions, useView } from '../../state/desk.tsx';
import { Button } from '../../ui/Button.tsx';
import styles from './ActionPanel.module.css';
import { LetterComposer } from './LetterComposer.tsx';

type Of<K extends Action['kind']> = Extract<Action, { kind: K }>;

const bare = (url: string): string => url.replace(/^https?:\/\//, '');

function SnoozeOptions({
  action,
  now,
  onSnooze,
}: {
  action: Of<'snooze'>;
  now: number;
  onSnooze: (a: Of<'snooze'>, i: number) => void;
}) {
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLFieldSetElement>(null);
  const count = action.lengths.length;
  const index = Math.min(active, Math.max(0, count - 1));

  const moveTo = (next: number) => {
    if (count === 0) return;
    const clamped = Math.max(0, Math.min(count - 1, next));
    setActive(clamped);
    listRef.current
      ?.querySelectorAll<HTMLButtonElement>('button')
      [clamped]?.focus({ preventScroll: true });
  };

  useKeybindings('panel', (e) => {
    if (isTyping(e)) return false;
    if (document.activeElement?.closest('[data-timeline]')) return false;
    const inList = listRef.current?.contains(document.activeElement) ?? false;
    if (e.key === 'ArrowDown') {
      moveTo(inList ? index + 1 : index);
      return true;
    }
    if (e.key === 'ArrowUp') {
      moveTo(inList ? index - 1 : index);
      return true;
    }
    if (e.key === 'Home') {
      moveTo(0);
      return true;
    }
    if (e.key === 'End') {
      moveTo(count - 1);
      return true;
    }
    return false;
  });

  return (
    <fieldset
      ref={listRef}
      className={styles.lengths}
      data-lengths="true"
      aria-label="Snooze until"
    >
      {action.lengths.map((l, i) => (
        <button
          type="button"
          key={l.label}
          className={styles.snoozeOption}
          tabIndex={i === index ? 0 : -1}
          onFocus={() => setActive(i)}
          onClick={() => onSnooze(action, i)}
        >
          <span>{l.label}</span>
          <span className={styles.snoozeWhen}>
            {l.until === null
              ? capital(comesBack(null, now))
              : onDayFor(l.until, now)}
          </span>
        </button>
      ))}
    </fieldset>
  );
}

export function ActionPanel({
  c,
  action,
  bills,
  onPay,
  onSnooze,
  onDiscard,
  inCard = false,
}: {
  c: Commitment;
  action: Action;
  bills: Of<'paid'>[];
  onPay: (a: Of<'paid'>) => void;
  onSnooze: (a: Of<'snooze'>, i: number) => void;
  onDiscard: () => void;
  inCard?: boolean;
}): ReactNode {
  const board = useBoard();
  const view = useView();
  const { act, openLink } = useDeskActions();
  const signer = view?.signer ?? null;
  const { now } = board;

  switch (action.kind) {
    case 'snooze':
      return <SnoozeOptions action={action} now={now} onSnooze={onSnooze} />;
    case 'cancel':
      return (
        <>
          {action.warning && (
            <blockquote className={styles.warning}>
              {action.warning}
              <cite className={styles.cite}>their words</cite>
            </blockquote>
          )}
          {action.lastDay?.now === 'too_late' && c.record.next && (
            <p className={styles.late}>
              Too late to stop {onDay(c.record.next.date)}’s charge.
            </p>
          )}
          <p>
            {action.how
              ? 'You do this part with them.'
              : 'I did not find a page for it, so cancel it with them.'}{' '}
            I will watch that no charge lands.
          </p>
          <div className={styles.chips}>
            {action.how && (
              <Button variant="chip" onClick={() => openLink(action.how!)}>
                Open their page<small>{bare(action.how)}</small>
              </Button>
            )}
            <Button
              variant="chip"
              onClick={() =>
                act(
                  c,
                  {
                    kind: 'stopped',
                    ...(action.lastDay?.now === 'too_late' && c.record.next
                      ? { after: c.record.next.date }
                      : {}),
                  },
                  'watching that no charge lands',
                )
              }
            >
              I cancelled it<small>not confirmed until they say so</small>
            </Button>
          </div>
        </>
      );
    case 'paid':
      return (
        <div className={styles.chips}>
          {bills.map((b) => (
            <Button
              variant="chip"
              key={b.date + b.items.join()}
              onClick={() => onPay(b)}
            >
              {b.amount ? money(b.amount) : 'The bill'}
              <small>due {onDay(b.date)}</small>
            </Button>
          ))}
        </div>
      );
    case 'challenge':
      return (
        <LetterComposer
          c={c}
          action={action}
          start={signed(letterFor(c, action), signer)}
          onDiscard={onDiscard}
          inCard={inCard}
        />
      );
    case 'reply': {
      const draft = letterFor(
        c,
        action,
        paymentsOf(board, c)[0]?.payment.at ?? null,
      );
      return (
        <LetterComposer
          c={c}
          action={action}
          start={draft && signed(draft, signer)}
          onDiscard={onDiscard}
          inCard={inCard}
        />
      );
    }
    case 'fix':
      return (
        <>
          {action.by && (
            <p>
              They want it fixed by {onDay(action.by)}, {away(action.by, now)}.
            </p>
          )}
          <div className={styles.chips}>
            <Button variant="chip" onClick={() => openLink(action.link)}>
              Open their page<small>{bare(action.link)}</small>
            </Button>
          </div>
        </>
      );
    case 'open':
      return null;
  }
}
