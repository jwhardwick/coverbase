import type { AppClock } from '../clock.ts';
import type { Config } from '../config.ts';
import { getJson, HttpError } from '../http.ts';
import type { Money as Sum } from '../money.ts';
import type { Payment, Store } from '../store.ts';

const DAY = 24 * 3600_000;
const REREAD_DAYS = 14;
const REPLACED_WITHIN_DAYS = 5;
const REPLACED_WITHIN = 0.1;

type Money = { valueInBaseUnits: number; currencyCode: string };
type Resource = {
  id: string;
  attributes: {
    status: 'HELD' | 'SETTLED';
    description: string;
    amount: Money;
    foreignAmount: Money | null;
    holdInfo: { amount: Money } | null;
    cardPurchaseMethod: { cardNumberSuffix: string | null } | null;
    createdAt: string;
    settledAt: string | null;
  };
};
type Page = { data: Resource[]; links: { next: string | null } };
type Cursor = {
  next: string | null;
  checked: number | null;
  seq: number;
  began: number;
};

export class BankConnector {
  #url: string;
  #store: Store;
  #clock: AppClock;
  #lastChecked: number | null = null;
  #failing = false;
  #running: Promise<void> | null = null;
  #stopping = new AbortController();

  constructor(config: Config, store: Store, clock: AppClock) {
    this.#url = config.bankUrl;
    this.#store = store;
    this.#clock = clock;
  }

  status(): { lastChecked: number | null; failing: boolean } {
    return { lastChecked: this.#lastChecked, failing: this.#failing };
  }

  stop(): void {
    this.#stopping.abort();
  }

  payments(): Payment[] {
    return this.#store.payments();
  }

  sync(): Promise<void> {
    this.#running ??= this.#sync().finally(() => {
      this.#running = null;
    });
    return this.#running;
  }

  async #sync(): Promise<void> {
    const at = this.#clock.now();
    try {
      const saved = this.#store.cursor('bank');
      const c: Cursor = saved
        ? JSON.parse(saved)
        : { next: null, checked: null, seq: 0, began: at };
      c.seq++;
      const first = c.checked === null;
      let next: string | null =
        c.next ?? this.#listUrl(first ? null : c.checked! - REREAD_DAYS * DAY);
      while (next) {
        const page: Page = await getJson<Page>(
          next,
          this.#clock,
          this.#stopping.signal,
        );
        next = page.links.next;
        this.#store.savePayments(
          page.data.map(payment),
          c.seq,
          'bank',
          JSON.stringify({ ...c, next: first ? next : null } satisfies Cursor),
        );
      }
      const checked = first ? c.began : at;
      await this.#followHeld(c.seq);
      this.#linkReplacements();
      this.#store.savePayments(
        [],
        c.seq,
        'bank',
        JSON.stringify({
          next: null,
          checked,
          seq: c.seq,
          began: c.began,
        } satisfies Cursor),
      );
      if (checked < at) return await this.#sync();
      this.#lastChecked = at;
      this.#failing = false;
    } catch {
      this.#failing = true;
    }
  }

  #listUrl(since: number | null): string {
    const url = new URL(`${this.#url}/transactions`);
    url.searchParams.set('page[size]', '100');
    if (since !== null)
      url.searchParams.set('filter[since]', new Date(since).toISOString());
    return url.toString();
  }

  async #followHeld(seq: number): Promise<void> {
    for (const p of this.#store.heldNotSeenIn(seq)) {
      try {
        const { data } = await getJson<{ data: Resource }>(
          `${this.#url}/transactions/${encodeURIComponent(p.id)}`,
          this.#clock,
          this.#stopping.signal,
        );
        this.#store.savePayments([payment(data)], seq);
      } catch (e) {
        if (!(e instanceof HttpError) || e.status !== 404) throw e;
        this.#store.savePayments([{ ...p, status: 'withdrawn' }], null);
      }
    }
  }

  #linkReplacements(): void {
    for (const gone of this.#store.withdrawnAlone()) {
      const candidates = this.#store
        .paymentsFirstSeenAfter(gone.lastSeen)
        .filter(
          (p) =>
            p.description === gone.description &&
            Math.abs(p.createdAt - gone.createdAt) <=
              REPLACED_WITHIN_DAYS * DAY &&
            Math.abs(p.cents - gone.cents) <=
              Math.abs(gone.cents) * REPLACED_WITHIN,
        );
      if (candidates.length === 1)
        this.#store.savePayments(
          [{ ...gone.payment, replacedBy: candidates[0]!.id }],
          null,
        );
    }
  }
}

function payment(r: Resource): Payment {
  const a = r.attributes;
  return {
    id: r.id,
    status: a.status === 'HELD' ? 'held' : 'settled',
    cents: a.amount.valueInBaseUnits,
    heldCents: a.holdInfo?.amount.valueInBaseUnits ?? null,
    description: a.description,
    createdAt: Date.parse(a.createdAt),
    settledAt: a.settledAt === null ? null : Date.parse(a.settledAt),
    replacedBy: null,
    cardSuffix: a.cardPurchaseMethod?.cardNumberSuffix ?? null,
    foreign: a.foreignAmount ? sum(a.foreignAmount) : null,
  };
}

const sum = (m: Money): Sum => ({
  cents: m.valueInBaseUnits,
  currency: m.currencyCode,
});
