import { createHash } from 'node:crypto';
import type { ReplyPlan, Story } from './stories/types.ts';
import type { Instant } from './time.ts';

export type Attachment = {
  id: string;
  filename: string;
  mimeType: string;
  bytes: Uint8Array;
};
export type Mail = {
  id: string;
  threadId: string;
  at: Instant;
  from: string;
  to: string[];
  subject: string;
  headers: Record<string, string>;
  text: string | null;
  html: string | null;
  attachments: Attachment[];
};
export type Txn = {
  id: string;
  status: 'HELD' | 'SETTLED';
  createdAt: Instant;
  settledAt: Instant | null;
  description: string;
  cents: number;
  foreign: { currency: string; cents: number } | null;
  hold: { cents: number } | null;
  cardSuffix: string | null;
};
export type Effect =
  | { kind: 'mail'; mail: Mail; late?: boolean }
  | { kind: 'txn'; txn: Txn }
  | { kind: 'settle'; txnId: string; cents: number; newId?: string }
  | { kind: 'removeTxn'; txnId: string }
  | { kind: 'document'; filename: string; bytes: Uint8Array }
  | { kind: 'story'; story: string; step: string };
export type Scheduled = {
  id: string;
  at: Instant;
  title: string;
  moment: boolean;
  effect: Effect;
};
export type Action = { at: Instant } & (
  | { type: 'advance'; to: Instant }
  | { type: 'sendMail'; mail: Mail; clientId: string }
  | { type: 'page'; company: string; button: string; formVersion: number }
  | { type: 'payBill'; billId: string }
  | { type: 'chooseReply'; scheduledId: string; replyId: string }
  | { type: 'setting'; story: string; id: string; option: string }
  | { type: 'inject'; effect: Effect }
  | { type: 'fault'; name: string; on: boolean }
);

export type StoryState = Record<string, string | number | boolean>;
export type Seed = {
  start: Instant;
  history: Effect[];
  scheduled: Scheduled[];
  stories: Story[];
};

export interface Engine {
  setup(world: World): void;
  step(world: World, story: string, step: string): void;
  mail?(world: World, mail: Mail): void;
  page?(
    world: World,
    company: string,
    button: string,
    formVersion: number,
  ): void;
  payBill?(world: World, billId: string): void;
  chooseReply?(world: World, scheduledId: string, replyId: string): void;
  setting?(world: World, story: string, id: string, option: string): void;
}

const LATE = 24 * 3600_000;

export function stableId(key: string, length = 16): string {
  return createHash('sha256').update(key).digest('hex').slice(0, length);
}

export function uuid(key: string): string {
  const h = stableId(key, 32);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20)}`;
}

export class World {
  readonly seed: Seed;
  readonly actions: Action[] = [];
  readonly state: Record<string, StoryState> = {};
  readonly replies = new Map<
    string,
    { story: string; mail: Mail; plan: ReplyPlan }
  >();
  notice = '';
  readonly faults = new Set<string>();
  readonly documents: { at: Instant; filename: string; bytes: Uint8Array }[] =
    [];
  epoch = 0;
  #now: Instant;
  #mails: Mail[] = [];
  #released: Instant[] = [];
  #mailIds = new Set<string>();
  #txns = new Map<string, Txn>();
  #scheduled: Scheduled[] = [];
  #sent = new Map<string, string>();
  #engine: Engine | null;

  constructor(seed: Seed, engine: Engine | null = null) {
    this.seed = seed;
    this.#engine = engine;
    this.#now = seed.start;
    validate(seed);
    for (const effect of [...seed.history].sort(
      (a, b) => timeOf(a) - timeOf(b),
    ))
      this.deliver(effect);
    for (const s of seed.scheduled) this.schedule(s);
    engine?.setup(this);
  }

  static replay(
    seed: Seed,
    actions: Action[],
    engine: Engine | null = null,
  ): World {
    const world = new World(seed, engine);
    for (const a of actions) world.apply(a);
    return world;
  }

  get now(): Instant {
    return this.#now;
  }

  mails(): readonly Mail[] {
    return this.#mails;
  }

  releasedAt(position: number): Instant | undefined {
    return this.#released[position];
  }

  txns(): Txn[] {
    return [...this.#txns.values()];
  }

  scheduled(): readonly Scheduled[] {
    return this.#scheduled;
  }

  sentId(clientId: string): string | undefined {
    return this.#sent.get(clientId);
  }

  schedule(s: Scheduled): void {
    if (this.#scheduled.some((x) => x.id === s.id))
      throw new Error(`event "${s.id}" is already scheduled`);
    this.#scheduled.push(s);
    this.#scheduled.sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));
  }

  unschedule(id: string): void {
    this.#scheduled = this.#scheduled.filter((s) => s.id !== id);
  }

  apply(a: Action): void {
    if (a.type === 'advance') {
      this.#advance(a.to);
      return;
    }
    if (a.at !== this.#now)
      throw new Error(`action at ${a.at} but the time is ${this.#now}`);
    this.#perform(a);
    this.actions.push(a);
  }

  #perform(a: Exclude<Action, { type: 'advance' }>): void {
    switch (a.type) {
      case 'sendMail': {
        if (this.#sent.has(a.clientId)) return;
        const id = stableId(`sent:${a.clientId}`);
        const mail = {
          ...a.mail,
          id,
          at: this.#now,
          threadId: a.mail.threadId === a.mail.id ? id : a.mail.threadId,
        };
        this.#sent.set(a.clientId, id);
        this.deliver({ kind: 'mail', mail, late: true });
        this.#engine?.mail?.(this, mail);
        return;
      }
      case 'page':
        this.#engine?.page?.(this, a.company, a.button, a.formVersion);
        return;
      case 'payBill':
        this.#engine?.payBill?.(this, a.billId);
        return;
      case 'chooseReply':
        this.#engine?.chooseReply?.(this, a.scheduledId, a.replyId);
        return;
      case 'setting':
        this.#engine?.setting?.(this, a.story, a.id, a.option);
        return;
      case 'inject':
        this.deliver(a.effect);
        return;
      case 'fault':
        if (a.on) this.faults.add(a.name);
        else this.faults.delete(a.name);
    }
  }

  #advance(to: Instant): void {
    if (to < this.#now) throw new Error('time cannot run backwards');
    const from = this.#now;
    for (
      let next = this.#scheduled[0];
      next && next.at <= to;
      next = this.#scheduled[0]
    ) {
      this.#scheduled.shift();
      this.#now = Math.max(this.#now, next.at);
      this.deliver(next.effect);
    }
    this.#now = to;
    const last = this.actions.at(-1);
    if (last?.type === 'advance')
      this.actions[this.actions.length - 1] = { ...last, to };
    else this.actions.push({ type: 'advance', at: from, to });
  }

  deliver(effect: Effect): void {
    switch (effect.kind) {
      case 'mail':
        if (this.#mailIds.has(effect.mail.id)) return;
        if (this.faults.has('lateMail') && !effect.late) {
          this.schedule({
            id: `late:${effect.mail.id}`,
            at: this.#now + LATE,
            title: 'late mail',
            moment: false,
            effect: { ...effect, late: true },
          });
          return;
        }
        this.#mailIds.add(effect.mail.id);
        this.#mails.push(effect.mail);
        this.#released.push(this.#now);
        return;
      case 'txn':
        this.#txns.set(effect.txn.id, effect.txn);
        return;
      case 'settle': {
        const held = this.#txns.get(effect.txnId);
        if (!held) return;
        this.#txns.delete(effect.txnId);
        const id =
          effect.newId ??
          (this.faults.has('newIdOnSettle')
            ? uuid(`${held.id}:again`)
            : held.id);
        this.#txns.set(id, {
          ...held,
          id,
          status: 'SETTLED',
          cents: effect.cents,
          hold: { cents: held.cents },
          settledAt: this.#now,
        });
        return;
      }
      case 'removeTxn':
        this.#txns.delete(effect.txnId);
        return;
      case 'document':
        this.documents.push({
          at: this.#now,
          filename: effect.filename,
          bytes: effect.bytes,
        });
        return;
      case 'story':
        this.#engine?.step(this, effect.story, effect.step);
    }
  }
}

function timeOf(e: Effect): Instant {
  if (e.kind === 'mail') return e.mail.at;
  if (e.kind === 'txn') return e.txn.createdAt;
  return 0;
}

function validate(seed: Seed): void {
  const all = [
    ...seed.history.map((effect, i) => ({
      id: nameOf(effect) ?? `history ${i}`,
      effect,
      at: null,
    })),
    ...seed.scheduled.map((s) => ({ id: s.id, effect: s.effect, at: s.at })),
  ];
  const mailIds = new Set(
    all.flatMap((e) => (e.effect.kind === 'mail' ? [e.effect.mail.id] : [])),
  );
  const txnIds = new Set(
    all.flatMap((e) => (e.effect.kind === 'txn' ? [e.effect.txn.id] : [])),
  );
  const seen = new Set<string>();
  for (const { id, effect, at } of all) {
    const bad = (why: string): never => {
      throw new Error(`seed event "${id}": ${why}`);
    };
    if (at !== null) {
      if (seen.has(id)) bad('the id is used twice');
      seen.add(id);
      if (!Number.isInteger(at) || at < seed.start)
        bad('it is before the start');
    } else if (timeOf(effect) > seed.start) bad('history is after the start');
    if (effect.kind === 'mail' && !mailIds.has(effect.mail.threadId))
      bad(`no thread "${effect.mail.threadId}"`);
    if (effect.kind === 'txn' && !Number.isInteger(effect.txn.cents))
      bad('the amount is not whole cents');
    if (effect.kind === 'settle') {
      if (!Number.isInteger(effect.cents)) bad('the amount is not whole cents');
      if (!txnIds.has(effect.txnId)) bad(`no payment "${effect.txnId}"`);
    }
  }
}

function nameOf(e: Effect): string | null {
  if (e.kind === 'mail') return e.mail.id;
  if (e.kind === 'txn') return e.txn.id;
  return null;
}
