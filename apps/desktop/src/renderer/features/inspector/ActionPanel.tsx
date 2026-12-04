import type { ReactNode } from 'react';
import type { Action } from '../../../core/commitments/actions.ts';
import type { Commitment } from '../../../core/commitments/build.ts';
import type { Length } from '../../../core/commitments/snooze.ts';
import { signed } from '../../../present/copy.ts';
import { away, comesBack, money, onDay } from '../../../present/format.ts';
import { letterFor } from '../../../present/letters.ts';
import { paymentsOf } from '../../../present/rows.ts';
import { useBoard, useDeskActions, useView } from '../../state/desk.tsx';
import { Button } from '../../ui/Button.tsx';
import { Kbd } from '../../ui/Kbd.tsx';
import styles from './ActionPanel.module.css';
import { LetterComposer } from './LetterComposer.tsx';

type Of<K extends Action['kind']> = Extract<Action, { kind: K }>;

export const LENGTH_KEYS: Record<Length['label'], string> = {
  'This payment': '1',
  'Next payment': '2',
  '3 months': '3',
  '12 months': '4',
  'Until it changes': '5',
  Tomorrow: '1',
  '3 days': '2',
  '1 week': '3',
};

const bare = (url: string): string => url.replace(/^https?:\/\//, '');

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
      return (
        <div className={styles.lengths} data-lengths="true">
          {action.lengths.map((l, i) => (
            <Button
              variant="chip"
              key={l.label}
              onClick={() => onSnooze(action, i)}
            >
              <span>
                {l.label} <Kbd>{LENGTH_KEYS[l.label]}</Kbd>
              </span>
              <small>{comesBack(l.until, now)}</small>
            </Button>
          ))}
        </div>
      );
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
