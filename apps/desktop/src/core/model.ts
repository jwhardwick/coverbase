import type { Config } from './config.ts';
import type { Chat, Turn } from './loop/agent.ts';
import { MODELS } from './models.ts';
import { ModelUnreachable } from './queue.ts';

export { MODELS };

export type Part =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } };
export type Message = {
  role: 'system' | 'user' | 'assistant';
  content: string | Part[];
};

const TIMEOUT_MS = 90_000;
const CHAT_ROOM = 2000;

export class ModelClient {
  #url: string;
  #key: string;

  constructor(config: Pick<Config, 'modelUrl' | 'apiKey'>) {
    this.#url = config.modelUrl;
    this.#key = config.apiKey;
  }

  async json(
    model: string,
    messages: Message[],
    schema: object,
    signal: AbortSignal,
    maxTokens = 600,
  ): Promise<unknown> {
    const body = (await this.#post(
      {
        model,
        messages,
        temperature: 0,
        max_tokens: maxTokens,
        response_format: {
          type: 'json_schema',
          json_schema: { name: 'answer', schema, strict: true },
        },
        reasoning_effort: 'none',
      },
      signal,
    )) as { choices?: { message?: { content?: string } }[] };
    return parse(body.choices?.[0]?.message?.content ?? '');
  }

  async chat(request: Parameters<Chat>[0], signal: AbortSignal): Promise<Turn> {
    const body = (await this.#post(
      {
        model: MODELS.planner,
        temperature: 0,
        max_tokens: CHAT_ROOM,
        reasoning_effort: 'low',
        ...request,
      },
      signal,
    )) as { choices?: { message?: Turn }[] };
    const message = body.choices?.[0]?.message;
    if (!message) throw new ModelUnreachable('the model gave no answer');
    return message;
  }

  async #post(body: object, signal: AbortSignal): Promise<unknown> {
    let r: Response;
    try {
      r = await fetch(`${this.#url}/chat/completions`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json; charset=utf-8',
          authorization: `Bearer ${this.#key}`,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]),
      });
    } catch (e) {
      throw new ModelUnreachable((e as Error).message);
    }
    if (!r.ok) {
      await r.body?.cancel();
      if (r.status === 401 || r.status === 403)
        throw new ModelUnreachable('the model endpoint refused the API key');
      throw new ModelUnreachable(`the model endpoint answered ${r.status}`);
    }
    return r.json();
  }
}

function parse(text: string): unknown {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end < start) return undefined;
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return undefined;
  }
}
