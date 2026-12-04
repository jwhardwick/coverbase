import { type ReactNode, useEffect, useState } from 'react';
import type { Letter, NotOpened } from '../../../core/types.ts';
import { missing, notOpened } from '../../../present/copy.ts';
import { atMoment } from '../../../present/format.ts';
import { cx } from '../../hooks/cx.ts';
import { useBoard, useDeskActions } from '../../state/desk.tsx';
import { Button } from '../../ui/Button.tsx';
import styles from './MailViewer.module.css';

export function Mail({
  id,
  startOpen,
  children,
  variant = 'log',
}: {
  id: string;
  startOpen: boolean;
  children: ReactNode;
  variant?: 'log' | 'box';
}) {
  const [open, setOpen] = useState(startOpen);
  const toggle = (
    <button
      type="button"
      className={variant === 'box' ? styles.boxToggle : styles.logToggle}
      data-mail-toggle="true"
      aria-expanded={open}
      onClick={() => setOpen(!open)}
    >
      {children}
      {variant === 'box' && (
        <span className={styles.toggleLabel}>{open ? 'Close' : 'Open'}</span>
      )}
    </button>
  );
  return variant === 'box' ? (
    <div className={styles.mailbox} data-open={open}>
      {toggle}
      {open && <Words id={id} variant="box" />}
    </div>
  ) : (
    <>
      {toggle}
      {open && <Words id={id} variant="log" />}
    </>
  );
}

export function Words({
  id,
  variant = 'inline',
}: {
  id: string;
  variant?: 'log' | 'box' | 'inline';
}) {
  const board = useBoard();
  const { letter: fetchLetter } = useDeskActions();
  const [letter, setLetter] = useState<Letter | null>(null);
  const item = board.items[id];

  useEffect(() => {
    let wanted = true;
    void fetchLetter(id).then((l) => {
      if (wanted) setLetter(l);
    });
    return () => {
      wanted = false;
    };
  }, [fetchLetter, id]);

  const variantClass =
    variant === 'box'
      ? styles.boxLetter
      : variant === 'inline'
        ? styles.inlineLetter
        : styles.logLetter;

  return (
    <div
      className={cx(styles.letter, variantClass)}
      data-letter="true"
      data-selectable="true"
    >
      {item && (
        <small>
          From {item.from}, {atMoment(item.at)}
        </small>
      )}
      {!letter && <p className={styles.empty}>Getting the mail</p>}
      {letter?.missing && (
        <p className={styles.empty}>
          {missing(letter.missing, letter.text !== '')}
        </p>
      )}
      {letter?.text && (
        <p className={styles.words} data-letter-words="true">
          {letter.text}
        </p>
      )}
      {letter && !letter.missing && !letter.text && (
        <p className={styles.empty}>It has no words.</p>
      )}
      {letter && letter.files.length > 0 && (
        <div className={styles.files}>
          {letter.files.map((f) => (
            <AttachmentButton key={f.id} itemId={id} file={f} />
          ))}
        </div>
      )}
    </div>
  );
}

function AttachmentButton({
  itemId,
  file,
}: {
  itemId: string;
  file: Letter['files'][number];
}) {
  const { openFile } = useDeskActions();
  const [state, setState] = useState<NotOpened | 'fetching' | null>(null);
  const open = () => {
    setState('fetching');
    void openFile(itemId, file.id).then(setState);
  };
  return (
    <Button variant="chip" disabled={state === 'fetching'} onClick={open}>
      {file.filename || 'Attachment'}
      <small>
        {state === null
          ? 'open'
          : state === 'fetching'
            ? 'fetching'
            : notOpened(state)}
      </small>
    </Button>
  );
}
