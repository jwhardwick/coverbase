import type { AppClock } from '../clock.ts';
import { ModelUnreachable } from '../queue.ts';
import type { Store } from '../store.ts';
import { type Chat, investigate, type Turn } from './agent.ts';
import { type Candidate, candidatesFrom, dayOf } from './candidates.ts';
import { type Found, holds } from './groups.ts';
import type { Lookup } from './lookup.ts';

const DAY = 24 * 3600_000;
const AGAIN_DAYS = 30;
const AT_ONCE = 4;

type Parts = {
  store: Store;
  clock: AppClock;
  mail: Lookup & { want(ids: string[]): Promise<void> };
  chat: (request: Parameters<Chat>[0], signal: AbortSignal) => Promise<Turn>;
  onFound: () => void;
};

export class Finder {
  #p: Parts;
  #running: Promise<void> | null = null;
  #again = false;
  #stopping = new AbortController();
  #reachable = true;
  #looked = false;
  #progress = { done: 0, total: 0 };

  constructor(parts: Parts) {
    this.#p = parts;
  }

  found(): Found[] {
    const { store, clock } = this.#p;
    const saved = store.verdicts();
    return candidatesFrom(store.payments(), clock.now()).flatMap(
      (candidate) => {
        const before = saved.get(candidate.key);
        return before ? [{ candidate, ...before }] : [];
      },
    );
  }

  idle(): boolean {
    return this.#running === null;
  }

  looked(): boolean {
    return this.#looked && this.settled();
  }

  settled(): boolean {
    return this.idle() && this.#waiting().length === 0;
  }

  reachable(): boolean {
    return this.#reachable;
  }

  progress(): { done: number; total: number } {
    return this.#progress;
  }

  run(): Promise<void> {
    if (this.#stopping.signal.aborted) return Promise.resolve();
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
    this.#stopping.abort();
  }

  async stop(): Promise<void> {
    this.hold();
    await this.#running;
  }

  #waiting(): Candidate[] {
    const { store, clock } = this.#p;
    const saved = store.verdicts();
    const old = clock.now() - AGAIN_DAYS * DAY;
    return candidatesFrom(store.payments(), clock.now()).filter((c) => {
      const before = saved.get(c.key);
      return !before || before.at < old;
    });
  }

  async #loop(): Promise<void> {
    do {
      this.#again = false;
      await this.#p.mail
        .want(
          this.found()
            .filter(holds)
            .flatMap((f) => f.verdict.mails),
        )
        .then(this.#p.onFound, () => {});
      const waiting = this.#waiting();
      this.#progress = { done: 0, total: waiting.length };
      this.#reachable = true;
      await Promise.all(
        Array.from({ length: AT_ONCE }, async () => {
          for (
            let c = waiting.shift();
            c && this.#reachable && !this.#stopping.signal.aborted;
            c = waiting.shift()
          ) {
            await this.#one(c);
            this.#progress.done++;
          }
        }),
      );
      this.#looked = true;
    } while (this.#again && !this.#stopping.signal.aborted);
  }

  async #one(c: Candidate): Promise<void> {
    const { store, clock, mail, chat, onFound } = this.#p;
    const signal = this.#stopping.signal;
    const searches = { worked: 0, failed: 0 };
    const counted = <T>(asked: Promise<T>): Promise<T> =>
      asked.then(
        (found) => {
          searches.worked++;
          return found;
        },
        (e) => {
          searches.failed++;
          throw e;
        },
      );
    try {
      const verdict = await investigate(
        c,
        dayOf(clock.now()),
        (request) => chat(request, signal),
        {
          search: (query) => counted(mail.search(query)),
          read: (id, whole) => mail.read(id, whole),
        },
      );
      if (signal.aborted || (searches.failed > 0 && searches.worked === 0))
        return;
      store.saveVerdict(c.key, clock.now(), verdict);
      if (holds({ candidate: c, verdict }))
        await mail.want(verdict.mails).catch(() => {});
      onFound();
    } catch (e) {
      if (e instanceof ModelUnreachable) this.#reachable = false;
    }
  }
}
