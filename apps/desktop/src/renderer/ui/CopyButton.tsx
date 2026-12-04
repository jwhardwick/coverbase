import { useState } from 'react';
import { copying } from '../../present/copy.ts';
import styles from './CopyButton.module.css';
import { CheckIcon, CopyIcon } from './Icons.tsx';

export function CopyButton({
  text,
  show = text,
}: {
  text: string;
  show?: string;
}) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className={styles.copy}
      data-done={done}
      aria-label={`${done ? copying.done : copying.copy} ${show}`}
      title={done ? copying.done : copying.copy}
      onAnimationEnd={(e) => {
        if (e.target === e.currentTarget) setDone(false);
      }}
      onClick={() =>
        void navigator.clipboard.writeText(text).then(() => setDone(true))
      }
    >
      {show}
      <span className={styles.icons}>
        <CopyIcon />
        <CheckIcon />
      </span>
    </button>
  );
}
