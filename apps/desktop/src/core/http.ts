import type { AppClock } from './clock.ts';

export class HttpError extends Error {
  readonly status: number;
  constructor(status: number, url: string) {
    super(`${status} from ${new URL(url).pathname}`);
    this.status = status;
  }
}

const TIMEOUT_MS = 20_000;
const BUSY_TRIES = 6;

export async function fetchOk(
  url: string,
  clock: AppClock,
  init: RequestInit = {},
  timeoutMs = TIMEOUT_MS,
): Promise<Response> {
  const stop = init.signal ? [init.signal] : [];
  for (let attempt = 0; ; attempt++) {
    const r = await fetch(url, {
      ...init,
      signal: AbortSignal.any([...stop, AbortSignal.timeout(timeoutMs)]),
    });
    if (r.ok) return r;
    await r.body?.cancel();
    if (r.status !== 429 || attempt >= BUSY_TRIES)
      throw new HttpError(r.status, url);
    await clock.delay(Math.min(8_000, 250 * 2 ** attempt));
  }
}

export async function getJson<T>(
  url: string,
  clock: AppClock,
  signal?: AbortSignal,
  timeoutMs?: number,
): Promise<T> {
  return (await (await fetchOk(url, clock, { signal }, timeoutMs)).json()) as T;
}
