import type { ReactNode } from 'react';
import { cx } from '../hooks/cx.ts';
import styles from './Kbd.module.css';

export function Kbd({
  children,
  onPrimary = false,
  className,
}: {
  children: ReactNode;
  onPrimary?: boolean;
  className?: string;
}) {
  return (
    <kbd className={cx(styles.kbd, onPrimary && styles.onPrimary, className)}>
      {children}
    </kbd>
  );
}
