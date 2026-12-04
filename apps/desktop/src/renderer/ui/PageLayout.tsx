import type { ReactNode } from 'react';
import { cx } from '../hooks/cx.ts';
import styles from './PageLayout.module.css';

export function PageLayout({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cx(styles.page, className)} data-page="true">
      {children}
    </div>
  );
}
