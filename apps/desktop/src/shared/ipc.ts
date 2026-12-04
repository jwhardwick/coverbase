import type { ChoiceInput } from '../core/commitments/actions.ts';
import type { LogoPick } from '../core/commitments/logos.ts';
import type { Letter, NotOpened } from '../core/types.ts';
import type { Board, View } from '../core/view.ts';

export const IPC = {
  view: 'view',
  viewReady: 'view:ready',
  board: 'board',
  boardReady: 'board:ready',
  open: 'open',
  choose: 'choose',
  send: 'send',
  check: 'check',
  mark: 'mark',
  sign: 'sign',
  letter: 'letter',
  file: 'file',
  link: 'link',
} as const;

export type Unsubscribe = () => void;

export type Bridge = {
  onView(fn: (v: View) => void): Unsubscribe;
  onBoard(fn: (b: Board) => void): Unsubscribe;
  onOpen(fn: (commitmentId: string) => void): Unsubscribe;
  choose(commitmentId: string, choice: ChoiceInput): void;
  send(commitmentId: string, text: string): Promise<boolean>;
  check(): void;
  mark(commitmentId: string, pick: LogoPick): void;
  sign(name: string): void;
  openLink(url: string): void;
  letter(itemId: string): Promise<Letter>;
  openFile(itemId: string, fileId: string): Promise<NotOpened | null>;
};
