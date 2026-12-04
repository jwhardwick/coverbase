import { useCallback, useEffect, useRef, useState } from 'react';
import type { Board, View } from '../core/view.ts';
import { dueRows } from '../present/rows.ts';
import { firstToOpen } from '../present/state.ts';
import type { Bridge } from '../shared/ipc.ts';
import { CommitmentPage } from './features/commitment/CommitmentPage.tsx';
import { ConnectionsPage } from './features/connections/ConnectionsPage.tsx';
import { FirstReadScreen } from './features/first-read/FirstReadScreen.tsx';
import { TimelinePage } from './features/timeline/TimelinePage.tsx';
import { isBack } from './hooks/keys.ts';
import { travel } from './hooks/motion.ts';
import { useKeybindings } from './hooks/useKeybindings.ts';
import { DeskProvider, type ToastMessage, type Unsent } from './state/desk.tsx';
import { openFromMenu, type Page, type Place } from './state/navigation.ts';
import { Toast } from './ui/Toast.tsx';

export function App({ bridge }: { bridge: Bridge }) {
  const [view, setView] = useState<View | null>(null);
  const [board, setBoard] = useState<Board | null>(null);
  const [page, setPage] = useState<Page>('timeline');
  const [commitment, setCommitment] = useState<string | null>(null);
  const [place, setPlace] = useState<Place | null>(null);
  const [unsent, setUnsent] = useState<ReadonlyMap<string, Unsent>>(new Map());
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [showing, setShowing] = useState<string | null>(null);
  const [known, setKnown] = useState<View | null>(null);
  const [reading, setReading] = useState(false);
  const [opening, setOpening] = useState<string | null>(null);
  const latest = useRef(0);

  useEffect(() => {
    const offView = bridge.onView((v) => {
      setView(v);
      if (v.time !== null) setKnown(v);
    });
    const offBoard = bridge.onBoard((b) => {
      if (b.now < latest.current) setUnsent(new Map());
      latest.current = b.now;
      setBoard(b);
    });
    const offOpen = bridge.onOpen(setOpening);
    return () => {
      offView();
      offBoard();
      offOpen();
    };
  }, [bridge]);

  const visit = useCallback(
    (id: string, source: string | null) =>
      travel(() => {
        setCommitment(id);
        setShowing(source);
        setPage('commitment');
      }),
    [],
  );

  const openConnections = useCallback(
    () => travel(() => setPage('connections')),
    [],
  );

  const back = useCallback(() => travel(() => setPage('timeline')), []);

  const tell = useCallback(
    (text: string, undo: ToastMessage['undo']) =>
      setToast((t) => ({ key: (t?.key ?? 0) + 1, text, undo })),
    [],
  );

  const chosen = board?.commitments.find((c) => c.id === commitment);
  const home = page === 'timeline' || (page === 'commitment' && !chosen);

  useKeybindings(
    'page',
    (e) => {
      if (!isBack(e)) return false;
      back();
      return true;
    },
    !home,
  );

  useEffect(() => {
    if (home) return;
    const onMouse = (e: MouseEvent) => {
      if (e.button === 3) back();
    };
    addEventListener('mouseup', onMouse);
    return () => removeEventListener('mouseup', onMouse);
  }, [home, back]);

  const firstRead = known !== null && !known.firstRead.done;
  if (firstRead && !reading) setReading(true);
  const holding = reading || firstRead;

  if (board && place === null && !holding)
    setPlace({
      open: firstToOpen(dueRows(board)),
      shows: 'needs',
      held: null,
    });

  if (opening !== null && board && !holding) {
    const target = openFromMenu(board, opening, place);
    setOpening(null);
    if (target) {
      setPage(target.page);
      if (target.place) setPlace(target.place);
      if (target.commitment !== undefined) setCommitment(target.commitment);
      if (target.showing !== undefined) setShowing(target.showing);
    }
  }

  if (known && holding) {
    const finish = () => {
      setReading(false);
      setPlace(null);
      setPage('timeline');
    };
    return (
      <main>
        <div className="grip" />
        <FirstReadScreen
          view={view ?? known}
          known={known}
          board={board}
          done={finish}
        />
      </main>
    );
  }

  if (!board || !place)
    return known ? (
      <main />
    ) : (
      <main className="waiting">Waiting for a connection</main>
    );

  return (
    <DeskProvider
      bridge={bridge}
      board={board}
      view={view}
      unsent={unsent}
      setUnsent={setUnsent}
      tell={tell}
      visit={visit}
      openConnections={openConnections}
    >
      <main>
        <div className="grip" />
        {home && (
          <TimelinePage
            place={place}
            setPlace={(change) => setPlace((was) => change(was!))}
          />
        )}
        {page === 'commitment' && chosen && (
          <CommitmentPage
            key={chosen.id}
            c={chosen}
            onBack={back}
            showing={showing}
          />
        )}
        {page === 'connections' && <ConnectionsPage onBack={back} />}
        {toast && <Toast toast={toast} onDone={() => setToast(null)} />}
      </main>
    </DeskProvider>
  );
}
