import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { cx } from '../hooks/cx.ts';
import styles from './Button.module.css';

export type ButtonVariant = 'primary' | 'secondary' | 'link' | 'chip';

export type ButtonProps = Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  'type'
> & {
  variant?: ButtonVariant;
  children: ReactNode;
};

export function Button({
  variant = 'secondary',
  className,
  children,
  ...rest
}: ButtonProps) {
  const labeled = variant === 'primary' || variant === 'secondary';
  return (
    <button
      type="button"
      className={cx(styles.button, styles[variant], className)}
      {...rest}
    >
      {labeled ? <span className={styles.label}>{children}</span> : children}
    </button>
  );
}
