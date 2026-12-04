import { afterEach, expect, test } from 'vitest';
import { type Running, start } from './kit.ts';

let k: Running;
afterEach(async () => {
  const broken = k?.broken ?? [];
  await k?.stop();
  expect(broken).toEqual([]);
});

const today = () =>
  k.ui.page
    .locator('[data-marker][data-today="true"]')
    .getAttribute('data-day');

test('closed, the app keeps reading, and the menu opens the window on a bill', async () => {
  k = await start('2026-03-04');
  await expect.poll(() => k.ui.open()).not.toBe('Tallowwood Insurance');
  await k.ui.close();
  const watching = {
    title: 'CoverBase',
    body: 'CoverBase is still watching. Find it in the menu bar.',
  };
  await expect
    .poll(() => k.ui.told())
    .toEqual(expect.arrayContaining([watching]));
  await k.skip('2026-03-11');
  expect(await today()).toBe('2026-03-04');
  await expect
    .poll(() => k.ui.menu())
    .toEqual(
      expect.arrayContaining([
        'Tallowwood Insurance: Up $82.50 this year ›',
        '—',
        'Open CoverBase ›',
        'Quit ›',
      ]),
    );
  const menu = await k.ui.menu();
  expect(menu[0]).toMatch(/^\d+ need you$/);
  expect(menu.indexOf('—')).toBeLessThanOrEqual(7);
  await k.ui.pick('Tallowwood Insurance: Up $82.50 this year');
  await expect.poll(() => today()).toBe('2026-03-11');
  await expect.poll(() => k.ui.open()).toBe('Tallowwood Insurance');
  await k.ui.close();
  await k.ui.pick('Open CoverBase');
  expect(
    (await k.ui.told()).filter((n) => n.body === watching.body),
  ).toHaveLength(1);
});
