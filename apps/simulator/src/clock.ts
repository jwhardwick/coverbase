import { type Instant, nextMidnight } from './time.ts';
import type { World } from './world.ts';

export type Mode = 'live' | 'play' | 'paused';
export type ClockState = {
  now: Instant;
  mode: Mode;
  epoch: number;
  note: string | null;
  folder: string | null;
};
export type Host = { now(): number; delay(ms: number): Promise<void> };

export const realHost: Host = {
  now: () => performance.now(),
  delay: (ms) => new Promise((r) => setTimeout(r, ms)),
};

const DAY = 24 * 3600_000;
const QUIET_DAY_MS = 1_500;
const PATIENCE_MS = 60_000;
const POLL_MS = 100;

export class Clock {
  stopAtMoments = true;
  mode: Mode = 'paused';
  lastCaughtUp: Instant | null = null;
  #world: World;
  #host: Host;
  #note: string | null = null;
  #folder: string | null = null;
  #listeners = new Set<(s: ClockState) => void>();
  #clients = new Set<symbol>();
  #run = 0;

  constructor(world: World, host: Host = realHost) {
    this.#world = world;
    this.#host = host;
  }

  now(): Instant {
    return this.#world.now;
  }

  state(): ClockState {
    return {
      now: this.now(),
      mode: this.mode,
      epoch: this.#world.epoch,
      note: this.#note,
      folder: this.#folder,
    };
  }

  get attached(): number {
    return this.#clients.size;
  }

  attach(_clientId: string): () => void {
    const key = Symbol();
    this.#clients.add(key);
    return () => this.#clients.delete(key);
  }

  on(fn: (s: ClockState) => void): () => void {
    this.#listeners.add(fn);
    return () => this.#listeners.delete(fn);
  }

  caughtUp(t: Instant, epoch: number): void {
    if (epoch !== this.#world.epoch) return;
    this.lastCaughtUp = Math.max(this.lastCaughtUp ?? 0, t);
  }

  setWorld(
    world: World,
    folder: string | null = null,
    note: string | null = null,
  ): void {
    this.#world = world;
    this.#folder = folder;
    this.lastCaughtUp = null;
    this.#enter('paused', note);
  }

  pause(): void {
    this.#enter('paused', null);
  }

  live(): void {
    const run = this.#enter('live', null);
    void (async () => {
      let last = this.#host.now();
      for (;;) {
        await this.#host.delay(1_000);
        if (run !== this.#run) return;
        const t = this.#host.now();
        this.tick(this.now() + Math.round(t - last));
        last = t;
      }
    })();
  }

  play(): void {
    const run = this.#enter('play', null);
    void this.#playLoop(run);
  }

  nextEvent(): void {
    const all = this.#world.scheduled();
    const next = all.find((e) => !e.id.startsWith('bg:')) ?? all[0];
    this.#enter('paused', null, false);
    if (next) this.tick(next.at);
    else this.#emit();
  }

  skip(to: Instant): void {
    if (to < this.now()) throw new Error('time cannot run backwards');
    this.#enter('paused', null, false);
    this.tick(to);
  }

  nudge(): void {
    if (this.mode === 'play') return;
    this.tick(this.now() + (this.mode === 'live' ? 61_000 : 1_000));
  }

  async #playLoop(run: number): Promise<void> {
    while (run === this.#run) {
      const from = this.now();
      const midnight = nextMidnight(from);
      const next = this.#world.scheduled()[0];
      const target = next && next.at < midnight ? next.at : midnight;
      const moment = this.#world
        .scheduled()
        .find((s) => s.moment && s.at <= target);
      this.tick(target);
      if (!(await this.#waitForClient(run, target))) return;
      if (moment && this.stopAtMoments) {
        this.#enter('paused', moment.title);
        return;
      }
      await this.#host.delay((QUIET_DAY_MS * (target - from)) / DAY);
    }
  }

  async #waitForClient(run: number, target: Instant): Promise<boolean> {
    const began = this.#host.now();
    while (this.#clients.size > 0 && (this.lastCaughtUp ?? -1) < target) {
      if (this.#host.now() - began >= PATIENCE_MS) {
        this.#enter('paused', 'The app is still working');
        return false;
      }
      await this.#host.delay(POLL_MS);
      if (run !== this.#run) return false;
    }
    return run === this.#run;
  }

  #enter(mode: Mode, note: string | null, emit = true): number {
    this.mode = mode;
    this.#note = note;
    const run = ++this.#run;
    if (emit) this.#emit();
    return run;
  }

  tick(to: Instant): void {
    this.#world.apply({ type: 'advance', at: this.now(), to });
    this.#emit();
  }

  #emit(): void {
    const s = this.state();
    for (const fn of this.#listeners) fn(s);
  }
}
