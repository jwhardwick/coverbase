import { expect, test } from 'vitest';
import { createEngine, seedFrom } from '../../simulator/src/stories/engine.ts';
import { insurance } from '../../simulator/src/stories/insurance.ts';
import { sydney } from '../../simulator/src/time.ts';
import { createApp } from '../src/core/app.ts';
import type { Reader } from '../src/core/queue.ts';
import { agent, later, setup } from './kit.ts';

test('play from 4 to 28 March with nobody acting', async () => {
  const seed = seedFrom([insurance]);
  const k = await setup(seed, createEngine([insurance]), [insurance]);
  const reader: Reader = {
    read: async (i) => ({
      kind: /renewal/i.test(i.title) ? 'renewal' : 'other',
      deadline: null,
      needsUser: /offer/.test(i.title),
      fields: {},
    }),
  };
  k.store.close();
  const app = createApp(k.config, {
    clock: k.appClock,
    reader,
    chat: agent,
    notify: () => {},
  });
  later(() => app.stop());
  await app.start();
  await k.skip(sydney('2026-03-04', '09:00'));
  await expect
    .poll(() => k.clock.lastCaughtUp, { timeout: 4000 })
    .toBe(sydney('2026-03-04', '09:00'));

  const ahead: number[] = [];
  let last = k.clock.lastCaughtUp!;
  k.clock.on((s) => {
    if (s.now > last && k.clock.lastCaughtUp! < last) ahead.push(s.now);
    last = s.now;
  });
  k.clock.stopAtMoments = false;
  k.clock.play();
  await expect
    .poll(() => k.clock.now() >= sydney('2026-03-28', '00:00'), {
      timeout: 60_000,
      interval: 50,
    })
    .toBe(true);
  k.clock.pause();
  await expect
    .poll(() => k.clock.lastCaughtUp! >= k.clock.now(), { timeout: 4000 })
    .toBe(true);

  expect(ahead).toEqual([]);
  const offer = app.store
    .recent(50)
    .find(
      (i) =>
        i.title.includes('renewal offer') &&
        i.occurredAt > sydney('2026-03-01'),
    )!;
  expect([offer.state, app.store.reading(offer.id)?.kind]).toEqual([
    'waiting_user',
    'renewal',
  ]);
  expect(
    app.store
      .payments()
      .filter(
        (p) =>
          p.description === 'Tallowwood Insurance' &&
          p.createdAt > sydney('2026-03-01'),
      ),
  ).toEqual([]);
}, 90_000);
