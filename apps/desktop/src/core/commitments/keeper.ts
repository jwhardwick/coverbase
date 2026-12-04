import { randomUUID } from 'node:crypto';
import type { AppClock } from '../clock.ts';
import type { BankConnector } from '../connectors/bank.ts';
import type { MailConnector } from '../connectors/mail.ts';
import { hostOf } from '../loop/agent.ts';
import { type Found, groupsFrom } from '../loop/groups.ts';
import type { Bill, Queue, Reader } from '../queue.ts';
import type { Store } from '../store.ts';
import type { ChoiceInput } from './actions.ts';
import {
  assemble,
  type Built,
  type Commitment,
  type NeedsLook,
} from './build.ts';
import { written } from './findings.ts';
import { grownKinds, kindFor, kindUnasked } from './kinds.ts';
import {
  foundFor,
  give,
  grown,
  type LogoPick,
  logoFor,
  picked,
  type ShownLogo,
} from './logos.ts';

const HOUR = 3600_000;
const ASK_MS = 30_000;
const LABELS_AT_ONCE = 20;
const SUBJECTS = 3;
const FIRST_REST = HOUR / 6;
const LONGEST_REST = 6 * HOUR;

type Parts = {
  store: Store;
  clock: AppClock;
  mail: MailConnector;
  bank: BankConnector;
  queue: Queue;
  reader: Reader;
  found: () => Found[];
};
type Question = {
  ask: (signal: AbortSignal) => Promise<() => void>;
  failed: () => void;
};

export class Keeper {
  #p: Parts;
  #built: Built | null = null;
  #hour = 0;
  #asking = false;
  #sending = new Set<Promise<unknown>>();
  #labels = { rest: 0, until: -Infinity };
  #stopped = new AbortController();
  #fns = new Set<() => void>();

  constructor(parts: Parts) {
    this.#p = parts;
  }

  current(): Built {
    const now = this.#p.clock.now();
    const hour = Math.floor(now / HOUR);
    if (this.#built && hour === this.#hour) return this.#built;
    const { store, bank } = this.#p;
    const [nowIs, kinds] = [store.nowIs(), store.kinds()];
    const [evidence, payments] = [store.evidence(), store.payments()];
    const { from: _, ...grouped } = groupsFrom(
      this.#p.found(),
      evidence,
      payments,
      now,
    );
    const built = assemble(grouped, evidence, {
      payments,
      choices: store.choices(),
      kind: (s) => kindFor(s, kinds, nowIs)?.kind ?? null,
      conversation: (id) => store.conversation(id),
      nowIs,
      now,
      bankSeenTo: bank.status().lastChecked ?? bankChecked(store),
    });
    const unreadable = store
      .unreadable()
      .map((itemId): NeedsLook => ({ itemId, why: 'unreadable' }));
    const saved = store.logos();
    const [more, fresh] = [
      grown(built.commitments, saved, nowIs),
      give(built.commitments, saved, nowIs),
    ];
    if (more.length > 0) store.saveAnchors(more);
    if (fresh.length > 0) store.addLogos(fresh);
    const held = grownKinds(built.commitments, kinds, nowIs);
    if (held.length > 0) store.saveKindAnchors(held);
    this.#hour = hour;
    this.#built = { ...built, needsLook: [...unreadable, ...built.needsLook] };
    return this.#built;
  }

  watched(): Set<string> {
    const { store } = this.#p;
    const senders = this.current().commitments.flatMap((c) =>
      c.items.map((id) => hostOf(store.get(id)?.from ?? '')),
    );
    return new Set(senders.filter((s) => s !== null));
  }

  logos(): Record<string, ShownLogo> {
    const { commitments } = this.current();
    const { store } = this.#p;
    const [saved, nowIs] = [store.logos(), store.nowIs()];
    return Object.fromEntries(
      this.#saved(commitments).map(({ c, logo: { colour, mark } }) => [
        c.id,
        { colour, mark, found: foundFor(c, saved, nowIs) },
      ]),
    );
  }

  mark(commitmentId: string, pick: LogoPick): void {
    const { store } = this.#p;
    const logo = picked(
      this.#find(commitmentId),
      pick,
      store.logos(),
      store.nowIs(),
    );
    if (logo) store.addLogos([logo]);
    this.changed();
  }

  #saved(commitments: Commitment[]) {
    const { store } = this.#p;
    const [saved, nowIs] = [store.logos(), store.nowIs()];
    return commitments.flatMap((c) => {
      const logo = logoFor(c, saved, nowIs);
      return logo ? [{ c, logo }] : [];
    });
  }

  changed(): void {
    this.#built = null;
    for (const fn of this.#fns) fn();
  }

  choose(commitmentId: string, choice: ChoiceInput): void {
    const built = this.current();
    const c =
      built.commitments.find((x) => x.id === commitmentId) ??
      built.archived.find((x) => x.id === commitmentId);
    if (!c) throw new Error('no such commitment');
    this.#save(c, choice);
  }

  async send(commitmentId: string, text: string): Promise<void> {
    const c = this.#find(commitmentId);
    const action = c.actions.find(
      (a) => a.kind === 'challenge' || a.kind === 'reply',
    );
    if (!action) throw new Error('nobody to write to');
    const { store, mail } = this.#p;
    const threadId =
      action.kind === 'challenge'
        ? action.about && store.get(action.about)?.meta.threadId
        : c.asked!.conversation;
    const sending = mail.send({
      clientId: randomUUID(),
      to: action.to,
      subject: action.subject,
      text,
      ...(threadId && { threadId }),
    });
    this.#sending.add(sending);
    try {
      const { id } = await sending;
      const price =
        action.kind === 'challenge'
          ? action.why === 'price'
            ? action.price
            : null
          : c.asked!.outcome === 'lower'
            ? c.asked!.to
            : c.asked!.price;
      this.#save(c, {
        kind: 'asked',
        message: `mail:${id}`,
        conversation: threadId || id,
        price,
        seen: c.happened.map((h) => h.key),
      });
    } finally {
      this.#sending.delete(sending);
    }
  }

  async sent(): Promise<void> {
    await Promise.allSettled(this.#sending);
  }

  #find(commitmentId: string): Commitment {
    const c = this.current().commitments.find((x) => x.id === commitmentId);
    if (!c) throw new Error('no such commitment');
    return c;
  }

  #save(c: Pick<Commitment, 'items' | 'payments'>, choice: ChoiceInput): void {
    this.#p.store.addChoice({
      anchors: [...c.items, ...c.payments],
      at: this.#p.clock.now(),
      ...choice,
    });
    this.changed();
  }

  onChange(fn: () => void): () => void {
    this.#fns.add(fn);
    return () => this.#fns.delete(fn);
  }

  ask(): void {
    if (this.#asking || this.#stopped.signal.aborted || !this.#p.queue.idle())
      return;
    const question = this.#aboutLabels();
    if (!question) return;
    this.#asking = true;
    const signal = AbortSignal.any([
      this.#stopped.signal,
      AbortSignal.timeout(ASK_MS),
    ]);
    void this.#p.queue
      .urgent(() => question.ask(signal))
      .then(
        (save) => {
          this.#asking = false;
          if (this.#stopped.signal.aborted) return;
          save();
          this.changed();
          this.ask();
        },
        () => {
          this.#asking = false;
          if (this.#stopped.signal.aborted) return;
          question.failed();
          this.ask();
        },
      );
  }

  #aboutLabels(): Question | null {
    const { reader, store, clock, mail, bank } = this.#p;
    if (
      !reader.labels ||
      clock.now() < this.#labels.until ||
      mail.status().lastChecked === null ||
      bank.status().lastChecked === null
    )
      return null;
    const { commitments } = this.current();
    const [kinds, nowIs] = [store.kinds(), store.nowIs()];
    const unmarked = new Map(
      this.#saved(commitments)
        .filter(({ logo }) => logo.mark === null && logo.by === 'model')
        .map(({ c, logo }) => [c.id, logo.id]),
    );
    const batch = commitments
      .filter((c) => unmarked.has(c.id) || kindUnasked(c, kinds, nowIs))
      .slice(0, LABELS_AT_ONCE);
    if (batch.length === 0) return null;
    return {
      failed: () => {
        const rest = Math.min(
          LONGEST_REST,
          this.#labels.rest * 2 || FIRST_REST,
        );
        this.#labels = { rest, until: clock.now() + rest };
      },
      ask: async (signal) => {
        const labels = await reader.labels!(
          batch.map((c) => this.#bill(c)),
          signal,
        );
        return () => {
          this.#labels = { rest: 0, until: -Infinity };
          batch.forEach((c, n) => {
            const logo = unmarked.get(c.id);
            const icon = labels[n]?.icon;
            if (logo !== undefined)
              store.saveMark(
                logo,
                icon ? { type: 'icon', icon } : { type: 'initials' },
              );
          });
          store.addKinds(
            batch.map((c, n) => ({
              anchors: [...c.items, ...c.payments],
              kind: labels[n]?.kind ?? null,
              withMail: c.items.length > 0,
            })),
          );
        };
      },
    };
  }

  #bill(c: Commitment): Bill {
    const mails = c.items
      .map((id) => this.#p.store.get(id))
      .filter((i) => i?.source === 'mail' && i.title !== '');
    const { rhythm, next } = c.record;
    return {
      name: c.company,
      subjects: mails
        .slice(-SUBJECTS)
        .reverse()
        .map((i) => i!.title),
      often: rhythm && `${rhythm.every.n} ${rhythm.every.unit}`,
      amount: next?.amount
        ? `${next.amount.currency} ${written(next.amount)}`
        : null,
    };
  }

  hold(): void {
    this.#stopped.abort();
  }
}

function bankChecked(store: Store): number {
  const saved = store.cursor('bank');
  if (!saved) return 0;
  try {
    return (JSON.parse(saved) as { checked?: number | null }).checked ?? 0;
  } catch {
    return 0;
  }
}
