import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { cx } from '../hooks/cx.ts';
import styles from './Button.module.css';
import { Kbd } from './Kbd.tsx';

export type ButtonVariant = 'primary' | 'secondary' | 'link' | 'chip' | 'icon';

export type ButtonProps = Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  'type'
> & {
  variant?: ButtonVariant;
  shortcut?: string;
  children: ReactNode;
};

export function Button({
  variant = 'secondary',
  shortcut,
  className,
  children,
  ...rest
}: ButtonProps) {
  const withShortcut =
    shortcut !== undefined &&
    (variant === 'primary' || variant === 'secondary');
  return (
    <button
      type="button"
      className={cx(styles.button, styles[variant], className)}
      {...rest}
    >
      {withShortcut ? (
        <>
          <span className={styles.label}>{children}</span>
          <Kbd onPrimary={variant === 'primary'}>{shortcut}</Kbd>
        </>
      ) : (
        children
      )}
    </button>
  );
}
