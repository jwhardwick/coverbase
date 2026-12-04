import { useLayoutEffect, useRef, useState } from 'react';
import type { Action } from '../../../core/commitments/actions.ts';
import type { Commitment } from '../../../core/commitments/build.ts';
import { letterGoes, signed } from '../../../present/copy.ts';
import { letterFor } from '../../../present/letters.ts';
import { cx } from '../../hooks/cx.ts';
import { useKeybindings } from '../../hooks/useKeybindings.ts';
import {
  type Unsent,
  useDeskActions,
  useUnsent,
  useView,
} from '../../state/desk.tsx';
import { Button } from '../../ui/Button.tsx';
import { AlertIcon } from '../../ui/Icons.tsx';
import styles from './LetterComposer.module.css';

type LetterAction = Extract<Action, { kind: 'challenge' | 'reply' }>;

export const aboutOf = (c: Commitment, a: Action): string =>
  a.kind === 'challenge'
    ? letterFor(c, a)
    : `reply to ${c.asked?.reply?.itemId}`;

export function unsentOf(
  unsent: ReadonlyMap<string, Unsent>,
  c: Commitment,
  a: Action | undefined,
): Unsent | undefined {
  const kept = a && unsent.get(c.id);
  return kept && (kept.state === 'sending' || kept.about === aboutOf(c, a))
    ? kept
    : undefined;
}

export function LetterComposer({
  c,
  action,
  start,
  onDiscard,
  inCard = false,
}: {
  c: Commitment;
  action: LetterAction;
  start: string;
  onDiscard: () => void;
  inCard?: boolean;
}) {
  const view = useView();
  const unsentMap = useUnsent();
  const { send: sendLetter, sign } = useDeskActions();
  const signer = view?.signer ?? null;
  const unsent = unsentOf(unsentMap, c, action);
  const sending = unsent?.state === 'sending';
  const failed = unsent?.state === 'failed';
  const [body, setBody] = useState(unsent?.text ?? start);
  const [name, setName] = useState('');
  const area = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    if (failed && document.activeElement === document.body)
      area.current!.focus({ preventScroll: true });
  }, [failed]);

  const asking = signer === null;
  const ready =
    !sending && body.trim() !== '' && (!asking || name.trim() !== '');

  const send = () => {
    if (!ready) return;
    const text = asking ? signed(body, name.trim()) : body;
    if (asking) {
      sign(name.trim());
      setBody(text);
    }
    sendLetter(c, text, aboutOf(c, action));
  };

  useKeybindings('panel', (e) => {
    if (e.key !== 'Enter' || !(e.metaKey || e.ctrlKey)) return false;
    send();
    return true;
  });

  return (
    <div
      className={cx(styles.composer, inCard && styles.inCard)}
      data-asking={asking}
    >
      {asking && (
        <label className={styles.signer}>
          <span className={styles.signerLabel}>
            {letterGoes.name} <small>{letterGoes.why}</small>
          </span>
          <input
            className={styles.signerInput}
            data-signer-input="true"
            value={name}
            onChange={(e) => setName(e.target.value)}
            readOnly={sending}
          />
        </label>
      )}
      <div className={styles.to}>
        <span>To</span>
        <span>{action.to}</span>
        <span>Subject</span>
        <span>{action.subject}</span>
      </div>
      <textarea
        ref={area}
        className={styles.textarea}
        value={body}
        aria-label="Your letter"
        readOnly={sending}
        onChange={(e) => setBody(e.target.value)}
      />
      {failed && (
        <p role="alert" className={styles.alert}>
          <AlertIcon />
          <span>{letterGoes.failed}</span>
        </p>
      )}
      <div className={styles.buttons} data-buttons="true">
        <Button
          variant="primary"
          className={styles.sendButton}
          data-kind="send"
          disabled={!ready}
          shortcut={sending ? undefined : '⌘↵'}
          onClick={send}
        >
          {sending ? (
            <span>
              <i className={styles.spin} />
              {letterGoes.sending}
            </span>
          ) : failed ? (
            letterGoes.again
          ) : (
            letterGoes.approve
          )}
        </Button>
        {!sending && (
          <div className={styles.discardRow}>
            <Button
              variant="secondary"
              data-kind="discard"
              shortcut="esc"
              onClick={onDiscard}
            >
              {letterGoes.discard}
            </Button>
          </div>
        )}
      </div>
      {!failed && (
        <small className={styles.leaves} data-leaves="true">
          {letterGoes.leaves(action.to)}
        </small>
      )}
    </div>
  );
}
