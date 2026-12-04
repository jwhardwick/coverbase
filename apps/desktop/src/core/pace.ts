import type { AppClock } from './clock.ts';

export function pace(
  clock: Pick<AppClock, 'delay'>,
  send: () => void,
  ms = 500,
) {
  let resting = false;
  let owed = false;
  const now = () => {
    owed = false;
    send();
  };
  const rest = () => {
    resting = true;
    void clock.delay(ms).then(() => {
      resting = false;
      if (!owed) return;
      now();
      rest();
    });
  };
  return {
    now,
    change(busy: boolean): void {
      if (!busy) {
        now();
        return;
      }
      if (resting) {
        owed = true;
        return;
      }
      now();
      rest();
    },
  };
}
