import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  expect,
  test,
} from 'vitest';
import { type Running, start } from './kit.ts';

let k: Running;
beforeAll(async () => {
  k = await start('2026-03-19');
});
afterAll(() => k?.stop());
beforeEach(async () => {
  await k.ui.page.reload();
  await k.ui.page.locator('[data-card]').waitFor();
  await k.ui.commitment('Fernlink');
  await k.ui.page.locator('[data-everything] summary').click();
});
afterEach(() => expect(k.broken).toEqual([]));

const row = (title: string) =>
  k.ui.page.locator('[data-log] li', { hasText: title }).first();
const letter = (title: string) => row(title).locator('[data-letter]');

test('a mail opens in place, in its own words, and closes again', async () => {
  const title = 'Your Fernlink plan has been renewed';
  expect(await letter(title).count()).toBe(0);
  await row(title).locator('[data-mail-toggle]').click();
  await expect
    .poll(() => letter(title).innerText())
    .toContain(
      'Your Home Fast plan has been renewed for another month. Your bill is attached.',
    );
  expect(await letter(title).innerText()).toContain('help@fernlink.example');
  expect(await letter(title).innerText()).not.toContain('Lorem');
  await row(title).locator('[data-mail-toggle]').click();
  expect(await letter(title).count()).toBe(0);
});
