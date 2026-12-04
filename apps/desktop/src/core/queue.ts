import type { AppClock } from './clock.ts';
import type { Kind } from './commitments/kinds.ts';
import type { Icon } from './commitments/logos.ts';
import { type Known, priorityOf, worthALook } from './sorter.ts';
import { type Item, OUTSTANDING, type Reading, type Store } from './store.ts';

export type ReadResult = Reading;
export type Bill = {
  name: string;
  subjects: string[];
  often: string | null;
  amount: string | null;
};
export type Label = { icon: Icon | null; kind: Kind | null };
export interface Reader {
  read(item: Item, signal: AbortSignal): Promise<ReadResult>;
  skim?(items: Item[], signal: AbortSignal): Promise<Set<string>>;
  labels?(bills: Bill[], signal: AbortSignal): Promise<Label[]>;
  alive?(signal: AbortSignal): Promise<boolean>;
}

export class Unreadable extends Error {}
export class ModelUnreachable extends Error {}
export class SourceUnreachable extends Error {}

const TRIES = 3;
const SKIM_FROM = 5;
const SKIM_AT_ONCE = 10;
const FIRST_WAIT_MS = 2_000;
const LONGEST_WAIT_MS = 30_000;

type Job = { run: () => Promise<void> };

export class Queue {
  #store: Store;
  #reader: Reader;
  #clock: AppClock;
  #parallel: number;
  #watched: () => Set<string>;
  #active = new Set<Promise<void>>();
  #jobs: Job[] = [];
  #stopping = new AbortController();
  #idleFns = new Set<() => void>();
  #doneFns = new Set<(item: Item) => void>();
  #wasIdle = true;
  #reachable = true;
  #wait = 0;
  #resting = false;
  #done = 0;
  #successes = 0;
  #suspects = new Map<string, number>();
  #aliveNow = false;
  #probing = false;

  constructor(
    store: Store,
    reader: Reader,
    clock: AppClock,
    opts: { parallel: number; watched?: () => Set<string> },
  ) {
    this.#store = store;
    this.#reader = reader;
    this.#clock = clock;
    this.#parallel = opts.parallel;
    this.#watched = opts.watched ?? (() => new Set());
    for (const i of store.byState('reading'))
      store.upsert({ ...i, state: 'queued' });
    for (const i of store.byState('skimming'))
      store.upsert({ ...i, state: 'unskimmed' });
  }

  run(): void {
    if (this.#stopping.signal.aborted) return;
    const known: Known = {
      senders: this.#store.billSenders(),
      watched: this.#watched(),
    };
    const fresh = this.#store.byState('headers');
    if (
      this.#active.size === 0 &&
      !this.#store.any('unskimmed', 'skimming', 'queued', 'reading')
    )
      this.#done = 0;
    if (fresh.length) {
      this.#store.transaction(() => {
        for (const i of fresh) {
          const heading = {
            from: i.from ?? '',
            subject: i.title,
            headers: i.meta.headers,
            hasAttachment: i.meta.hasAttachment,
          };
          const priority =
            i.source === 'document' ? 1 : priorityOf(heading, known);
          if (priority >= SKIM_FROM && !worthALook(heading)) {
            this.#store.upsert({
              ...i,
              priority,
              state: 'skipped',
              processedAt: this.#clock.now(),
            });
            continue;
          }
          const state =
            this.#reader.skim && priority >= SKIM_FROM ? 'unskimmed' : 'queued';
          this.#store.upsert({ ...i, state, priority });
        }
      });
    }
    this.#fill();
  }

  urgent<T>(job: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      this.#jobs.push({ run: () => job().then(resolve, reject) });
      this.#fill();
    });
  }

  idle(): boolean {
    return (
      this.#active.size === 0 &&
      this.#jobs.length === 0 &&
      !this.#store.any(...OUTSTANDING)
    );
  }

  reachable(): boolean {
    return this.#reachable;
  }

  progress(): { read: number; total: number } {
    return {
      read: this.#done,
      total: this.#done + this.#store.count(...OUTSTANDING),
    };
  }

  onIdle(fn: () => void): () => void {
    this.#idleFns.add(fn);
    return () => this.#idleFns.delete(fn);
  }

  onDone(fn: (item: Item) => void): () => void {
    this.#doneFns.add(fn);
    return () => this.#doneFns.delete(fn);
  }

  hold(): void {
    this.#stopping.abort();
  }

  async stop(): Promise<void> {
    this.hold();
    await Promise.allSettled([...this.#active]);
  }

  #fill(): void {
    while (
      !this.#stopping.signal.aborted &&
      this.#active.size < this.#parallel
    ) {
      const job = this.#jobs.shift();
      if (job) {
        this.#track(job.run());
        continue;
      }
      if (this.#resting) break;
      let except = [...this.#suspects.keys()];
      let item = this.#store.next(except);
      if (!item && this.#suspects.size > 0) {
        if (this.#reader.alive && !this.#aliveNow) {
          if (!this.#probing && this.#store.any('queued', 'unskimmed'))
            this.#track(this.#probe());
          break;
        }
        this.#aliveNow = false;
        except = [];
        item = this.#store.next(except);
      }
      if (!item) break;
      if (item.state === 'unskimmed') {
        const batch = this.#store.nextToSkim(except, SKIM_AT_ONCE);
        this.#move(batch, 'skimming');
        this.#track(this.#skim(batch));
        continue;
      }
      this.#store.upsert({ ...item, state: 'reading' });
      this.#track(this.#read(item));
    }
    const idle = this.idle();
    const was = this.#wasIdle;
    this.#wasIdle = idle;
    if (idle && !was) for (const fn of this.#idleFns) fn();
  }

  #track(work: Promise<void>): void {
    this.#wasIdle = false;
    const p = work.finally(() => {
      this.#active.delete(p);
      if (!this.#stopping.signal.aborted) this.#fill();
    });
    this.#active.add(p);
  }

  #move(items: Item[], state: Item['state']): void {
    this.#store.transaction(() => {
      for (const i of items)
        this.#store.upsert({ ...(this.#store.get(i.id) ?? i), state });
    });
  }

  async #skim(batch: Item[]): Promise<void> {
    const signal = this.#stopping.signal;
    try {
      const keep = await orAborted(this.#reader.skim!(batch, signal), signal);
      if (signal.aborted) return this.#move(batch, 'unskimmed');
      this.#answered();
      this.#successes++;
      for (const i of batch) this.#suspects.delete(i.id);
      this.#move(
        batch.filter((i) => keep.has(i.id)),
        'queued',
      );
      for (const i of batch) if (!keep.has(i.id)) this.#skip(i);
    } catch (e) {
      if (signal.aborted) return this.#move(batch, 'unskimmed');
      if (!(e instanceof ModelUnreachable)) return this.#move(batch, 'queued');
      this.#reachable = false;
      const doubtful = batch.some(
        (i) => this.#successes > (this.#suspects.get(i.id) ?? Infinity),
      );
      for (const i of batch) {
        if (doubtful) this.#suspects.delete(i.id);
        else if (!this.#suspects.has(i.id))
          this.#suspects.set(i.id, this.#successes);
      }
      this.#move(batch, doubtful ? 'queued' : 'unskimmed');
      this.#rest();
    }
  }

  #skip(item: Item): void {
    const done: Item = {
      ...(this.#store.get(item.id) ?? item),
      state: 'skipped',
      processedAt: this.#clock.now(),
    };
    this.#store.finish(done, null);
    this.#done++;
    for (const fn of this.#doneFns) fn(done);
  }

  async #read(item: Item): Promise<void> {
    const signal = this.#stopping.signal;
    try {
      const result = await orAborted(this.#reader.read(item, signal), signal);
      if (signal.aborted) return this.#putBack(item, item.attempts);
      this.#answered();
      this.#successes++;
      this.#suspects.delete(item.id);
      this.#finish(item, result);
    } catch (e) {
      if (signal.aborted) return this.#putBack(item, item.attempts);
      if (e instanceof SourceUnreachable) {
        this.#putBack(item, item.attempts);
        this.#rest();
      } else if (e instanceof ModelUnreachable) {
        this.#failedOn(item);
        this.#reachable = false;
        this.#rest();
      } else if (e instanceof Unreadable || item.attempts + 1 >= TRIES) {
        this.#finish({ ...item, attempts: item.attempts + 1 }, null);
      } else {
        this.#putBack(item, item.attempts + 1);
      }
    }
  }

  #failedOn(item: Item): void {
    const first = this.#suspects.get(item.id);
    const attempts =
      item.attempts + (first !== undefined && this.#successes > first ? 1 : 0);
    if (attempts >= TRIES) {
      this.#suspects.delete(item.id);
      this.#finish({ ...item, attempts }, null);
      return;
    }
    if (first === undefined) this.#suspects.set(item.id, this.#successes);
    this.#putBack(item, attempts);
  }

  async #probe(): Promise<void> {
    this.#probing = true;
    const ok = await orAborted(
      this.#reader.alive!(this.#stopping.signal),
      this.#stopping.signal,
    ).catch(() => false);
    this.#probing = false;
    if (this.#stopping.signal.aborted) return;
    if (ok) {
      this.#aliveNow = true;
      this.#successes++;
      this.#answered();
    } else {
      this.#reachable = false;
      this.#rest();
    }
  }

  #finish(item: Item, result: ReadResult | null): void {
    const now = this.#clock.now();
    const current = this.#store.get(item.id) ?? item;
    const deadline = result?.deadline ?? null;
    const since = Number(this.#store.cursor('since') ?? 0);
    const done: Item = {
      ...current,
      attempts: item.attempts,
      processedAt: now,
      deadline,
      late: deadline !== null && deadline < now && deadline >= since,
      state: stateAfter(result, current),
    };
    this.#store.finish(done, result);
    this.#done++;
    for (const fn of this.#doneFns) fn(done);
  }

  #putBack(item: Item, attempts: number): void {
    const current = this.#store.get(item.id) ?? item;
    this.#store.upsert({ ...current, state: 'queued', attempts });
  }

  #answered(): void {
    this.#reachable = true;
    this.#wait = 0;
  }

  #rest(): void {
    if (this.#resting) return;
    this.#resting = true;
    this.#wait = Math.min(
      LONGEST_WAIT_MS,
      this.#wait ? this.#wait * 2 : FIRST_WAIT_MS,
    );
    void this.#clock.delay(this.#wait).then(() => {
      this.#resting = false;
      if (!this.#stopping.signal.aborted) this.#fill();
    });
  }
}

function stateAfter(result: ReadResult | null, item: Item): Item['state'] {
  if (result === null) return 'needs_look';
  if (item.duplicateOf) return 'read';
  if (result.needsUser) return 'waiting_user';
  return result.doubtful ? 'needs_look' : 'read';
}

function orAborted<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    signal.addEventListener('abort', () => reject(new Error('stopped')), {
      once: true,
    });
    work.then(resolve, reject);
  });
}
