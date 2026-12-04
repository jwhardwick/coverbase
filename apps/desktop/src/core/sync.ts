import type { AppClock } from './clock.ts';
import type { BankConnector } from './connectors/bank.ts';
import type { MailConnector } from './connectors/mail.ts';
import type { DocumentWatcher } from './documents.ts';
import type { Finder } from './loop/finder.ts';
import type { Notifier } from './notify.ts';
import type { Queue } from './queue.ts';
import type { Store } from './store.ts';

const MAIL_EVERY = 2 * 60_000;
const BANK_EVERY = 5 * 60_000;
const RETRY_FIRST = 2_000;
const RETRY_LAST = 60_000;

type Parts = {
  clock: AppClock;
  store: Store;
  queue: Queue;
  finder: Finder;
  mail: MailConnector;
  bank: BankConnector;
  notifier: Notifier;
  documents?: DocumentWatcher;
};

export class Sync {
  #p: Parts;
  #stopped = false;
  #checked = new Set<() => void>();
  #off: (() => void)[] = [];
  #checks: { mail: Check; bank: Check };

  constructor(parts: Parts) {
    this.#p = parts;
    const { clock, mail, bank } = parts;
    this.#checks = {
      mail: new Check(mail, clock, () => this.#after(() => this.#arrived())),
      bank: new Check(bank, clock, () => this.#after(() => this.#look())),
    };
  }

  start(): void {
    const { clock, queue, notifier, store, documents } = this.#p;
    if (store.cursor('mail') === null) notifier.quietly();
    if (store.cursor('since') === null)
      store.savePage([], 'since', String(clock.now()));
    this.#off.push(
      clock.every(MAIL_EVERY, () => void this.#checks.mail.run()),
      clock.every(BANK_EVERY, () => void this.#checks.bank.run()),
      queue.onIdle(() => this.#settle()),
    );
    documents?.onAdded(() => queue.run());
    void this.now();
  }

  onChecked(fn: () => void): void {
    this.#checked.add(fn);
  }

  async now(): Promise<void> {
    await Promise.all([this.#checks.mail.run(), this.#checks.bank.run()]);
  }

  linkOpened(): void {
    void this.now();
  }

  hold(): void {
    this.#stopped = true;
    for (const off of this.#off.splice(0)) off();
    this.#checks.mail.hold();
    this.#checks.bank.hold();
  }

  async stop(): Promise<void> {
    this.hold();
    await Promise.all([this.#checks.mail.stop(), this.#checks.bank.stop()]);
  }

  #after(work: () => void): void {
    if (this.#stopped) return;
    work();
    for (const fn of this.#checked) fn();
  }

  #arrived(): void {
    const { store, queue, notifier } = this.#p;
    notifier.arrived(store.byState('headers').length);
    queue.run();
    this.#settle();
  }

  #look(): void {
    void this.#p.finder.run().then(() => {
      if (this.#stopped) return;
      this.#settle();
      for (const fn of this.#checked) fn();
    });
    this.#settle();
  }

  #settle(): void {
    if (this.#stopped) return;
    const { clock, queue, finder, mail, bank, notifier } = this.#p;
    const [m, b] = [mail.status(), bank.status()];
    if (
      m.failing ||
      b.failing ||
      m.lastChecked === null ||
      b.lastChecked === null ||
      !finder.looked() ||
      !queue.idle()
    )
      return;
    notifier.settled();
    void clock.reportCaughtUp(Math.min(m.lastChecked, b.lastChecked));
  }
}

class Check {
  #connector: MailConnector | BankConnector;
  #clock: AppClock;
  #done: () => void;
  #running: Promise<void> | null = null;
  #again = false;
  #stopped = false;
  #wait = 0;
  #retrying = false;

  constructor(
    connector: MailConnector | BankConnector,
    clock: AppClock,
    done: () => void,
  ) {
    this.#connector = connector;
    this.#clock = clock;
    this.#done = done;
  }

  run(): Promise<void> {
    if (this.#stopped) return Promise.resolve();
    if (this.#running) {
      this.#again = true;
      return this.#running;
    }
    this.#running = this.#loop().finally(() => {
      this.#running = null;
    });
    return this.#running;
  }

  hold(): void {
    this.#stopped = true;
    this.#connector.stop();
  }

  async stop(): Promise<void> {
    this.hold();
    await this.#running;
  }

  async #loop(): Promise<void> {
    do {
      this.#again = false;
      await this.#connector.sync();
      if (this.#stopped) return;
      this.#done();
    } while (this.#again);
    if (!this.#connector.status().failing) {
      this.#wait = 0;
      return;
    }
    if (this.#retrying) return;
    this.#retrying = true;
    this.#wait = Math.min(
      RETRY_LAST,
      this.#wait ? this.#wait * 2 : RETRY_FIRST,
    );
    void this.#clock.delay(this.#wait).then(() => {
      this.#retrying = false;
      return this.run();
    });
  }
}
