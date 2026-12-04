import { join } from 'node:path';
import type { AppClock } from './clock.ts';
import type { ChoiceInput } from './commitments/actions.ts';
import type { Built } from './commitments/build.ts';
import { Keeper } from './commitments/keeper.ts';
import type { LogoPick } from './commitments/logos.ts';
import type { Config } from './config.ts';
import { BankConnector } from './connectors/bank.ts';
import { MailConnector } from './connectors/mail.ts';
import { ContentLoader } from './content.ts';
import { DocumentWatcher } from './documents.ts';
import { type Letter, Letters, type Opened } from './letters.ts';
import { loadLinkMap, resolveLink } from './links.ts';
import type { Chat, Turn } from './loop/agent.ts';
import { Finder } from './loop/finder.ts';
import { ModelClient } from './model.ts';
import { type Note, Notifier } from './notify.ts';
import { Queue, type Reader } from './queue.ts';
import { ModelReader } from './reader.ts';
import { Store } from './store.ts';
import { Sync } from './sync.ts';
import { type Board, boardOf, type View } from './view.ts';

const FIRST_READ = 'first read';
const SIGNER = 'signer';

export type AppOptions = {
  clock: AppClock;
  notify: (note: Note) => void;
  reader?: Reader;
  chat?: (request: Parameters<Chat>[0], signal: AbortSignal) => Promise<Turn>;
  parallel?: number;
};

export function createApp(
  config: Config,
  { clock, notify, reader, chat, parallel = 8 }: AppOptions,
) {
  const store = new Store(join(config.dataDir, 'items.db'));
  const mail = new MailConnector(config, store, clock);
  const bank = new BankConnector(config, store, clock);
  const documents = new DocumentWatcher(config.documentsDir, store, clock);
  const letters = new Letters(store, mail, join(config.dataDir, 'opened'));
  const loader = new ContentLoader(mail, documents);
  const model = new ModelClient(config);
  const reads = reader ?? new ModelReader(model, loader, clock);
  const queue: Queue = new Queue(store, reads, clock, {
    parallel,
    watched: () => keeper.watched(),
  });
  const finder = new Finder({
    store,
    clock,
    mail,
    chat: chat ?? ((request, signal) => model.chat(request, signal)),
    onFound: () => {
      keeper.changed();
      queue.run();
    },
  });
  const keeper: Keeper = new Keeper({
    store,
    clock,
    mail,
    bank,
    queue,
    reader: reads,
    found: () => finder.found(),
  });
  const notifier = new Notifier(notify);
  const sync = new Sync({
    clock,
    store,
    queue,
    finder,
    mail,
    bank,
    documents,
    notifier,
  });
  const board = (): Board => {
    const item = (id: string) => {
      const i = store.get(id);
      return i && { title: i.title, from: i.from, at: i.occurredAt };
    };
    return boardOf(
      keeper.current(),
      clock.now(),
      item,
      store.payments(),
      keeper.logos(),
    );
  };

  const read = () => store.cursor(FIRST_READ) !== null;
  const settle = (all = false) => {
    if (read()) return;
    const [m, b] = [mail.status(), bank.status()];
    const counts = store.counts();
    if (
      all
        ? store.cursor('mail') !== null &&
          counts.total > 0 &&
          counts.read === counts.total &&
          finder.settled()
        : m.lastChecked !== null &&
          b.lastChecked !== null &&
          finder.looked() &&
          queue.idle()
    ) {
      store.savePage([], FIRST_READ, String(clock.now()));
    }
  };

  queue.onDone(() => keeper.changed());
  queue.onIdle(() => {
    settle();
    keeper.ask();
    notifier.saw(board());
  });
  sync.onChecked(() => {
    settle();
    keeper.changed();
    keeper.ask();
    if (queue.idle()) notifier.saw(board());
  });

  return {
    store,
    mail,
    bank,
    queue,
    finder,
    sync,
    clockNow: () => clock.now(),

    hold(): void {
      keeper.hold();
      sync.hold();
      finder.hold();
      queue.hold();
    },

    async start(): Promise<void> {
      await clock.ready();
      settle(true);
      notifier.saw(board());
      letters.clear();
      await documents.start();
      sync.start();
    },

    async stop(): Promise<void> {
      keeper.hold();
      await keeper.sent();
      await sync.stop();
      await finder.stop();
      await queue.stop();
      await documents.stop();
      store.close();
      letters.clear();
    },

    async link(url: string): Promise<string> {
      const target = resolveLink(url, await loadLinkMap(config));
      sync.linkOpened();
      return target;
    },

    letter: (itemId: string): Promise<Letter> => letters.open(itemId),
    file: (itemId: string, fileId: string): Promise<Opened> =>
      letters.file(itemId, fileId),

    commitments: (): Built => keeper.current(),
    choose: (commitmentId: string, choice: ChoiceInput): void =>
      keeper.choose(commitmentId, choice),
    async send(commitmentId: string, text: string): Promise<void> {
      await keeper.send(commitmentId, text);
      void sync.now();
    },
    mark: (commitmentId: string, pick: LogoPick): void =>
      keeper.mark(commitmentId, pick),
    sign: (name: string): void => store.savePage([], SIGNER, name),
    onCommitments: (fn: () => void): (() => void) => keeper.onChange(fn),

    board,

    view(): View {
      const [m, b] = [mail.status(), bank.status()];
      const progress = queue.progress();
      return {
        time: known(() => clock.now()),
        connected: clock.reachable() && !m.failing && !b.failing,
        lastChecked:
          m.lastChecked === null || b.lastChecked === null
            ? null
            : Math.min(m.lastChecked, b.lastChecked),
        modelReachable: queue.reachable() && finder.reachable(),
        progress: progress.read < progress.total ? progress : null,
        mail: {
          ...m,
          address: addressIn(store.cursor('mail')),
          messages: store.mailCount(),
        },
        bank: { ...b, payments: store.paymentCount() },
        signer: store.cursor(SIGNER),
        firstRead: {
          done: read(),
          mail: store.mailRead(),
          money: store.moneyCount(),
          commitments: keeper.current().commitments.length,
          reading: store.byState('reading')[0]?.title ?? null,
        },
      };
    },
  };
}

function addressIn(cursor: string | null): string | null {
  try {
    return cursor === null
      ? null
      : ((JSON.parse(cursor) as { me?: string }).me ?? null);
  } catch {
    return null;
  }
}

function known(fn: () => number): number | null {
  try {
    return fn();
  } catch {
    return null;
  }
}
