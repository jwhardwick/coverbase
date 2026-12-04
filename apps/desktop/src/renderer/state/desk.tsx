import {
  createContext,
  type ReactNode,
  useContext,
  useMemo,
  useRef,
} from 'react';
import type { ChoiceInput } from '../../core/commitments/actions.ts';
import type { Commitment } from '../../core/commitments/build.ts';
import type { LogoPick } from '../../core/commitments/logos.ts';
import type { Letter, NotOpened } from '../../core/types.ts';
import type { Board, View } from '../../core/view.ts';
import { fresh, letterGoes } from '../../present/copy.ts';
import { sourceOf } from '../../present/facts.ts';
import { asideOf, looksRight } from '../../present/state.ts';
import type { Bridge } from '../../shared/ipc.ts';

export type Unsent = {
  text: string;
  state: 'sending' | 'failed';
  about: string;
};

export type ToastMessage = {
  key: number;
  text: string;
  undo: (() => void) | null;
};

export type DeskActions = {
  act(c: Commitment, choice: ChoiceInput, said: string): void;
  keepQuiet(all: Commitment[]): void;
  putBack(c: Commitment): void;
  send(c: Commitment, text: string, about: string): void;
  discard(c: Commitment): void;
  mark(c: Commitment, pick: LogoPick): void;
  sign(name: string): void;
  openLink(url: string): void;
  letter(itemId: string): Promise<Letter>;
  openFile(itemId: string, fileId: string): Promise<NotOpened | null>;
  openCommitment(id: string): void;
  openConnections(): void;
  checkNow(): void;
  openSource(c: Commitment, source?: string): void;
};

const BoardContext = createContext<Board | null>(null);
const ViewContext = createContext<View | null>(null);
const UnsentContext = createContext<ReadonlyMap<string, Unsent>>(new Map());
const ActionsContext = createContext<DeskActions | null>(null);

export function DeskProvider({
  bridge,
  board,
  view,
  unsent,
  setUnsent,
  tell,
  visit,
  openConnections,
  children,
}: {
  bridge: Bridge;
  board: Board;
  view: View | null;
  unsent: ReadonlyMap<string, Unsent>;
  setUnsent: (
    change: (was: ReadonlyMap<string, Unsent>) => ReadonlyMap<string, Unsent>,
  ) => void;
  tell: (text: string, undo: ToastMessage['undo']) => void;
  visit: (id: string, source: string | null) => void;
  openConnections: () => void;
  children: ReactNode;
}) {
  const boardRef = useRef(board);
  boardRef.current = board;

  const actions = useMemo(
    (): DeskActions => ({
      act(c, choice, said) {
        bridge.choose(c.id, choice);
        tell(`${c.company}: ${said}`, () =>
          bridge.choose(c.id, { kind: 'undo' }),
        );
      },
      keepQuiet(all) {
        const kept = all.flatMap((c) => {
          const choice = looksRight(c);
          return choice ? [{ c, choice }] : [];
        });
        for (const { c, choice } of kept) bridge.choose(c.id, choice);
        tell(fresh.kept(kept.length), () => {
          for (const { c } of kept) bridge.choose(c.id, { kind: 'undo' });
        });
      },
      putBack(c) {
        const what = asideOf(c);
        if (what)
          this.act(
            c,
            {
              kind: 'back',
              what,
              ...(what === 'paid' ? { date: c.record.marked!.date } : {}),
            },
            'back on the timeline',
          );
      },
      send(c, text, about) {
        const keep = (state: Unsent['state'] | null) =>
          setUnsent(
            (was) =>
              new Map(
                [...was]
                  .filter(([id]) => id !== c.id)
                  .concat(state ? [[c.id, { text, state, about }]] : []),
              ),
          );
        keep('sending');
        void bridge.send(c.id, text).then((sent) => {
          keep(sent ? null : 'failed');
          if (sent) tell(letterGoes.sent(c.company), null);
        });
      },
      discard: (c) =>
        setUnsent((was) => new Map([...was].filter(([id]) => id !== c.id))),
      checkNow: () => bridge.check(),
      mark: (c, pick) => bridge.mark(c.id, pick),
      sign: (name) => bridge.sign(name),
      openLink: (url) => bridge.openLink(url),
      letter: (itemId) => bridge.letter(itemId),
      openFile: (itemId, fileId) => bridge.openFile(itemId, fileId),
      openCommitment: (id) => visit(id, null),
      openConnections,
      openSource: (c, source) =>
        visit(c.id, source ?? sourceOf(c, boardRef.current).itemId ?? ''),
    }),
    [bridge, openConnections, setUnsent, tell, visit],
  );

  return (
    <ActionsContext.Provider value={actions}>
      <BoardContext.Provider value={board}>
        <ViewContext.Provider value={view}>
          <UnsentContext.Provider value={unsent}>
            {children}
          </UnsentContext.Provider>
        </ViewContext.Provider>
      </BoardContext.Provider>
    </ActionsContext.Provider>
  );
}

export function useBoard(): Board {
  const board = useContext(BoardContext);
  if (!board) throw new Error('useBoard must be used inside DeskProvider');
  return board;
}

export const useView = (): View | null => useContext(ViewContext);

export const useUnsent = (): ReadonlyMap<string, Unsent> =>
  useContext(UnsentContext);

export function useDeskActions(): DeskActions {
  const actions = useContext(ActionsContext);
  if (!actions)
    throw new Error('useDeskActions must be used inside DeskProvider');
  return actions;
}
