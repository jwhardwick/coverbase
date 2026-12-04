import { headlineOf, needing } from './menu.ts';
import type { Board } from './view.ts';

export type Note = { title?: string; body: string; open: string | null };

const MANY = 20;

export class Notifier {
  #show: (note: Note) => void;
  #backlog = false;
  #seen: Set<string> | null = null;
  #waiting = new Map<string, Note>();

  constructor(show: (note: Note) => void) {
    this.#show = show;
  }

  arrived(count: number): void {
    if (this.#backlog || count <= MANY) return;
    this.#backlog = true;
    this.#show({
      body: `${count} new items. I'll tell you what needs you.`,
      open: null,
    });
  }

  quietly(): void {
    this.#backlog = true;
  }

  saw(board: Board): void {
    const keys = board.commitments.flatMap((c) =>
      c.happened.map((h) => `${c.id} ${h.key}`),
    );
    const seen = this.#seen;
    this.#seen = new Set([...(seen ?? []), ...keys]);
    if (!seen) return;
    for (const c of needing(board).filter((x) =>
      x.happened.some((h) => !seen.has(`${x.id} ${h.key}`)),
    )) {
      const note = { title: c.company, body: headlineOf(c, board), open: c.id };
      if (this.#backlog) this.#waiting.set(c.id, note);
      else this.#show(note);
    }
  }

  settled(): void {
    const [first] = this.#waiting.values();
    if (first)
      this.#show(
        this.#waiting.size === 1
          ? first
          : {
              body: `${this.#waiting.size} things need you.`,
              open: first.open,
            },
      );
    this.#backlog = false;
    this.#waiting.clear();
  }
}
