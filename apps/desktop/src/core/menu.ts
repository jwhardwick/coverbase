import { menuBar } from '../present/copy.ts';
import { topOf } from '../present/facts.ts';
import { dueRows } from '../present/rows.ts';
import { look, needsYou, watchedOf } from '../present/state.ts';
import { statusOf } from '../present/status.ts';
import type { Commitment } from './commitments/build.ts';
import type { Board, View } from './view.ts';

export type Entry =
  | { kind: 'say'; label: string }
  | { kind: 'open'; label: string; id: string | null }
  | { kind: 'quit'; label: string }
  | { kind: 'line' };
export type MenuBar = { count: number; first: string; entries: Entry[] };

const SHOWN = 5;
const URGENT = ['late', 'needs'];

export const needing = (board: Board): Commitment[] =>
  dueRows(board)
    .map((r) => r.c)
    .filter(needsYou)
    .sort((a, z) => URGENT.indexOf(look(a)) - URGENT.indexOf(look(z)));

export const headlineOf = (c: Commitment, board: Board): string =>
  topOf(c, board).big;

export function menuOf(board: Board | null, view: View | null): MenuBar {
  const all = board ? needing(board) : [];
  const first = menuBar.needs(all.length);
  const { text, detail } = statusOf(
    view,
    board ? watchedOf(board) : 0,
    board?.now ?? view?.time ?? 0,
  );
  const [rest] = all.slice(SHOWN);
  return {
    count: all.length,
    first,
    entries: [
      { kind: 'say', label: first },
      ...all.slice(0, SHOWN).map(
        (c): Entry => ({
          kind: 'open',
          label: menuBar.bill(c.company, headlineOf(c, board!)),
          id: c.id,
        }),
      ),
      ...(rest
        ? [
            {
              kind: 'open',
              label: menuBar.more(all.length - SHOWN),
              id: rest.id,
            } as const,
          ]
        : []),
      { kind: 'line' },
      { kind: 'say', label: detail ? `${text} · ${detail}` : text },
      { kind: 'open', label: menuBar.open, id: null },
      { kind: 'quit', label: menuBar.quit },
    ],
  };
}
