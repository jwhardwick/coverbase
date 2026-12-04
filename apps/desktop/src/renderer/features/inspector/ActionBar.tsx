import { useLayoutEffect, useRef, useState } from 'react';
import type { Action } from '../../../core/commitments/actions.ts';
import type { Commitment } from '../../../core/commitments/build.ts';
import { fresh } from '../../../present/copy.ts';
import { money, snoozedTo } from '../../../present/format.ts';
import { looksRight } from '../../../present/state.ts';
import { cx } from '../../hooks/cx.ts';
import { isTyping } from '../../hooks/keys.ts';
import { part } from '../../hooks/motion.ts';
import { useKeybindings } from '../../hooks/useKeybindings.ts';
import { useBoard, useDeskActions, useUnsent } from '../../state/desk.tsx';
import { Button } from '../../ui/Button.tsx';
import { Kbd } from '../../ui/Kbd.tsx';
import styles from './ActionBar.module.css';
import { ActionPanel, LENGTH_KEYS } from './ActionPanel.tsx';
import { unsentOf } from './LetterComposer.tsx';

type Of<K extends Action['kind']> = Extract<Action, { kind: K }>;

const LABELS: Record<Action['kind'], string> = {
  snooze: 'Snooze',
  cancel: 'Cancel',
  paid: 'Mark as paid',
  challenge: 'Challenge it',
  reply: 'Reply',
  fix: 'Fix payment',
  open: 'Open source',
};

const KEYS: Record<Action['kind'], string> = {
  snooze: 's',
  cancel: 'x',
  paid: 'p',
  challenge: 'c',
  reply: 'r',
  fix: 'f',
  open: 'o',
};

const ARCHIVE_KEY = 'd';

export function ActionBar({
  c,
  className,
  inCard = false,
  onOpenChange,
}: {
  c: Commitment;
  className?: string;
  inCard?: boolean;
  onOpenChange?: (kind: Action['kind'] | null) => void;
}) {
  const board = useBoard();
  const unsentMap = useUnsent();
  const { act, discard, openSource } = useDeskActions();

  const actions = c.actions.filter(
    (a, i) => c.actions.findIndex((b) => b.kind === a.kind) === i,
  );
  const bills = c.actions.filter((a): a is Of<'paid'> => a.kind === 'paid');
  const letter = actions.find(
    (a) => a.kind === 'challenge' || a.kind === 'reply',
  );
  const unsent = unsentOf(unsentMap, c, letter);
  const [open, setOpen] = useState<Action['kind'] | null>(
    unsent ? letter!.kind : null,
  );
  const sending = unsent?.state === 'sending';
  const wasSending = useRef(sending);

  useLayoutEffect(() => {
    if (wasSending.current && !sending) setOpen(unsent ? letter!.kind : null);
    wasSending.current = sending;
  }, [sending, unsent, letter]);

  const action = sending ? letter : actions.find((a) => a.kind === open);
  const activeKind = action?.kind ?? null;

  useLayoutEffect(() => {
    onOpenChange?.(activeKind);
  }, [activeKind, onOpenChange]);

  const paid = (a: Of<'paid'>) =>
    act(c, { kind: 'paid', date: a.date, items: a.items }, 'marked as paid');

  const snooze = (
    a: Of<'snooze'>,
    i: number,
    said = snoozedTo(a.lengths[i]!.until, board.now),
  ) => {
    setOpen(null);
    act(
      c,
      {
        kind: 'snooze',
        until: a.lengths[i]!.until,
        seen: a.seen,
        deal: a.deal,
      },
      said,
    );
  };

  const accept =
    c.asked?.outcome === 'lower' && c.happened[0]?.type === 'lower'
      ? c.asked.to
      : null;
  const archive = () => act(c, { kind: 'archived' }, 'archived');
  const right = looksRight(c);
  const quiet = () => act(c, right!, fresh.said);
  const lead = right ? 0 : 1;
  const keyOf = (a: Action) =>
    accept && a.kind === 'snooze' ? 'a' : KEYS[a.kind];
  const labelOf = (a: Action) =>
    accept && a.kind === 'snooze' ? `Accept ${money(accept)}` : LABELS[a.kind];

  const press = (a: Action) => {
    if (a.kind === 'paid' && bills.length === 1) paid(a);
    else if (a.kind === 'open') openSource(c);
    else if (a.kind === 'snooze' && accept)
      snooze(
        a,
        a.lengths.findIndex((l) => l.until === null),
        `accepted ${money(accept)}`,
      );
    else setOpen(open === a.kind ? null : a.kind);
  };

  const close = () => {
    if (action?.kind === 'challenge' || action?.kind === 'reply') discard(c);
    setOpen(null);
  };

  useKeybindings('panel', (e) => {
    if (sending) return false;
    if (action && e.key === 'Escape') {
      close();
      return true;
    }
    if (e.repeat || isTyping(e)) return false;
    const i =
      action?.kind === 'snooze'
        ? action.lengths.findIndex((l) => LENGTH_KEYS[l.label] === e.key)
        : -1;
    const pressed = actions.find((a) => keyOf(a) === e.key);
    if (action?.kind === 'snooze' && i >= 0) snooze(action, i);
    else if (right && e.key === 'a') quiet();
    else if (!action && e.key === ARCHIVE_KEY) archive();
    else if (pressed) press(pressed);
    else return false;
    return true;
  });

  const box = useRef<HTMLDivElement>(null);
  const was = useRef(open);
  useLayoutEffect(() => {
    const before = was.current;
    was.current = open;
    if (before === open || document.activeElement !== document.body) return;
    const wanted =
      open === null
        ? `[data-kind="${before}"]`
        : open === 'snooze'
          ? '[data-lengths] button'
          : open === 'challenge' || open === 'reply'
            ? '[data-signer-input], textarea'
            : '[data-panel-header] button';
    box.current
      ?.querySelector<HTMLElement>(wanted)
      ?.focus({ preventScroll: true });
  }, [open]);

  const isLetter = action?.kind === 'challenge' || action?.kind === 'reply';

  return (
    <div
      className={cx(styles.actions, className)}
      ref={box}
      data-actions="true"
      data-composing={isLetter}
    >
      {!action && (
        <div
          className={styles.buttons}
          data-buttons="true"
          style={part(c.id, 'actions')}
        >
          {right && (
            <Button
              variant="primary"
              data-kind="right"
              shortcut="a"
              onClick={quiet}
            >
              {fresh.right}
            </Button>
          )}
          {actions.slice(0, lead).map((a) => (
            <Button
              variant="primary"
              key={a.kind}
              data-kind={a.kind}
              shortcut={keyOf(a)}
              onClick={() => press(a)}
            >
              {labelOf(a)}
            </Button>
          ))}
          <div className={styles.more}>
            {actions.slice(lead).map((a) => (
              <Button
                variant="secondary"
                key={a.kind}
                data-kind={a.kind}
                shortcut={keyOf(a)}
                onClick={() => press(a)}
              >
                {labelOf(a)}
              </Button>
            ))}
            <Button
              variant="secondary"
              data-kind="archive"
              shortcut={ARCHIVE_KEY}
              onClick={archive}
            >
              Archive
            </Button>
          </div>
        </div>
      )}
      {action && (
        <div
          className={cx(styles.panel, isLetter && styles.letterPanel)}
          data-panel="true"
          data-kind={action.kind}
          key={action.kind}
          ref={(el) => el?.scrollIntoView({ block: 'nearest' })}
        >
          {!isLetter && (
            <header className={styles.panelHeader} data-panel-header="true">
              <b>
                {action.kind === 'snooze'
                  ? 'Snooze until'
                  : LABELS[action.kind]}
              </b>
              <Button
                variant="secondary"
                className={styles.backButton}
                onClick={close}
              >
                Back <Kbd className={styles.backKbd}>esc</Kbd>
              </Button>
            </header>
          )}
          <ActionPanel
            c={c}
            action={action}
            bills={bills}
            onPay={paid}
            onSnooze={snooze}
            onDiscard={close}
            inCard={inCard}
          />
        </div>
      )}
    </div>
  );
}
