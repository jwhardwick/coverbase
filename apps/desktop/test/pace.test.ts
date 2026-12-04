import { expect, test } from 'vitest';
import { pace } from '../src/core/pace.ts';

function handClock() {
  let now = 0;
  const waits: { at: number; done: () => void }[] = [];
  return {
    clock: {
      delay: (ms: number) =>
        new Promise<void>((done) => {
          waits.push({ at: now + ms, done });
        }),
    },
    async pass(ms: number) {
      for (const end = now + ms; now < end; ) {
        now = Math.min(
          end,
          ...waits.map((w) => w.at).filter((at) => at > now),
          end,
        );
        for (const w of waits.filter((x) => x.at <= now)) {
          waits.splice(waits.indexOf(w), 1);
          w.done();
        }
        for (let i = 0; i < 5; i++) await Promise.resolve();
      }
    },
  };
}

test('a burst while reading is sent at most a few times, and the last change is always sent', async () => {
  const { clock, pass } = handClock();
  let [sent, unsent] = [0, 0];
  const p = pace(clock, () => {
    sent++;
    unsent = 0;
  });
  for (let i = 0; i < 100; i++) {
    p.change(true);
    unsent++;
    await pass(9);
  }
  expect(sent).toBeLessThanOrEqual(3);
  expect(unsent).toBeGreaterThan(0);
  await pass(500);
  expect(unsent).toBe(0);
  const after = sent;
  await pass(2_000);
  expect(sent).toBe(after);
});

test('a change made by the person is sent at once, whatever is being read', async () => {
  const { clock, pass } = handClock();
  let sent = 0;
  const p = pace(clock, () => {
    sent++;
  });
  p.change(true);
  p.change(true);
  expect(sent).toBe(1);
  p.now();
  expect(sent).toBe(2);
  await pass(1_000);
  expect(sent).toBe(2);
});

test('when nothing is being read, each change is one send, and going idle is sent at once', async () => {
  const { clock, pass } = handClock();
  let sent = 0;
  const p = pace(clock, () => {
    sent++;
  });
  for (let i = 0; i < 5; i++) p.change(false);
  expect(sent).toBe(5);
  p.change(true);
  p.change(true);
  p.change(false);
  expect(sent).toBe(7);
  await pass(1_000);
  expect(sent).toBe(7);
});
