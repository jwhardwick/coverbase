import type { Config } from './config.ts';

export interface AppClock {
  ready(): Promise<void>;
  now(): number;
  generation(): number;
  world(): { id: number; folder: string | null } | null;
  onWorld(fn: () => void): () => void;
  reachable(): boolean;
  delay(ms: number): Promise<void>;
  every(ms: number, fn: () => void): () => void;
  onJump(fn: (from: number, to: number) => void): () => void;
  onChange(fn: () => void): () => void;
  reportCaughtUp(now: number): Promise<void>;
  close(): void;
}

const JUMP_MS = 60_000;
const SYSTEM_TICK_MS = 1_000;

export function createClock(
  config: Config,
  opts: { retryMs?: number } = {},
): AppClock {
  return config.clockUrl
    ? new RemoteClock(config.clockUrl, opts.retryMs ?? 1_000)
    : new SystemClock();
}

abstract class BaseClock {
  protected jumps = new Set<(from: number, to: number) => void>();
  protected changes = new Set<() => void>();
  protected worlds = new Set<() => void>();
  protected repeats = new Set<{ ms: number; last: number; fn: () => void }>();
  abstract now(): number;

  delay(ms: number): Promise<void> {
    return new Promise((r) => setTimeout(r, ms));
  }

  onJump(fn: (from: number, to: number) => void): () => void {
    this.jumps.add(fn);
    return () => this.jumps.delete(fn);
  }

  onWorld(fn: () => void): () => void {
    this.worlds.add(fn);
    return () => this.worlds.delete(fn);
  }

  onChange(fn: () => void): () => void {
    this.changes.add(fn);
    return () => this.changes.delete(fn);
  }

  every(ms: number, fn: () => void): () => void {
    const r = { ms, last: this.now(), fn };
    this.repeats.add(r);
    return () => this.repeats.delete(r);
  }

  protected moved(from: number, to: number, stepped = false): void {
    const jumped = to - from > JUMP_MS || (stepped && to > from);
    for (const r of this.repeats) {
      if (!jumped && to - r.last < r.ms) continue;
      r.last = to;
      r.fn();
    }
    if (jumped) for (const fn of this.jumps) fn(from, to);
    for (const fn of this.changes) fn();
  }
}

class SystemClock extends BaseClock implements AppClock {
  #last = Date.now();
  #timer = setInterval(() => {
    const from = this.#last;
    this.#last = Date.now();
    this.moved(from, this.#last);
  }, SYSTEM_TICK_MS);

  async ready() {}
  now() {
    return Date.now();
  }
  generation() {
    return 0;
  }
  world() {
    return null;
  }
  reachable() {
    return true;
  }
  async reportCaughtUp() {}
  close() {
    clearInterval(this.#timer);
  }
}

type State = {
  now: number;
  epoch: number;
  mode: string;
  folder: string | null;
};

class RemoteClock extends BaseClock implements AppClock {
  #url: string;
  #retryMs: number;
  #state: State | null = null;
  #reachable = false;
  #generation = 0;
  #closed = new AbortController();
  #ready: Promise<void>;
  #setReady!: () => void;

  constructor(url: string, retryMs: number) {
    super();
    this.#url = url;
    this.#retryMs = retryMs;
    this.#ready = new Promise((r) => {
      this.#setReady = r;
    });
    void this.#follow();
  }

  ready() {
    return this.#ready;
  }

  now() {
    if (!this.#state) throw new Error('no time yet');
    return this.#state.now;
  }

  generation() {
    return this.#generation;
  }

  world() {
    return (
      this.#state && {
        id: this.#state.epoch,
        folder: this.#state.folder ?? null,
      }
    );
  }

  reachable() {
    return this.#reachable;
  }

  async reportCaughtUp(now: number) {
    try {
      await fetch(`${this.#url}/caught-up`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ now, epoch: this.#state?.epoch }),
      });
    } catch {}
  }

  close() {
    this.#closed.abort();
  }

  async #follow(): Promise<void> {
    while (!this.#closed.signal.aborted) {
      try {
        const r = await fetch(`${this.#url}/stream`, {
          signal: this.#closed.signal,
        });
        if (!r.ok || !r.body) throw new Error(String(r.status));
        let buffer = '';
        const decoder = new TextDecoder();
        for await (const chunk of r.body as unknown as AsyncIterable<Uint8Array>) {
          buffer += decoder.decode(chunk, { stream: true });
          for (
            let end = buffer.indexOf('\n\n');
            end >= 0;
            end = buffer.indexOf('\n\n')
          ) {
            this.#receive(
              JSON.parse(buffer.slice(0, end).replace(/^data: /, '')) as State,
            );
            buffer = buffer.slice(end + 2);
          }
        }
      } catch {}
      if (this.#reachable) {
        this.#reachable = false;
        for (const fn of this.changes) fn();
      }
      if (!this.#closed.signal.aborted) await this.delay(this.#retryMs);
    }
  }

  #receive(next: State): void {
    const before = this.#state;
    this.#state = next;
    this.#reachable = true;
    if (!before) {
      this.#setReady();
      for (const fn of this.changes) fn();
      return;
    }
    if (next.epoch !== before.epoch) {
      this.#generation++;
      for (const fn of this.worlds) fn();
      for (const fn of this.changes) fn();
      return;
    }
    this.moved(before.now, next.now, next.mode !== 'live');
  }
}
