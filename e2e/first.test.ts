import { afterAll, expect, test } from 'vitest';
import { type First, type Running, start } from './kit.ts';

const OPENING =
  'Reading your mail for the first time. This takes about half a minute and only happens once.';
const CLOSING =
  /^Read \d+ emails\. Found \d+ commitments\. (Nothing needs you|\d+ needs? you), \d+ (is|are) new\.$/;

let k: Running | undefined;
afterAll(() => k?.stop());

const said = (page: First['page']) =>
  page.locator('[data-first-read] [role="status"]');

test('from an empty start the first read has its own screen, with nothing to press, then the timeline opens on a card', async () => {
  let closing = '';
  k = await start('2026-03-04', {
    held: true,
    first: async ({ page, release }) => {
      await expect
        .poll(() => said(page).textContent(), { timeout: 30_000 })
        .toBe(OPENING);
      await expect
        .poll(() => page.locator('[data-first-read] dt').allTextContents())
        .toEqual(['Mail checked', 'About money', 'Commitments found']);
      expect(
        await page
          .locator('[data-first-read] [data-does] li')
          .allTextContents(),
      ).toEqual([
        'I find what you pay for, in your mail and your bank.',
        'I tell you when something changes, or a deadline is close.',
        'I never pay anything, and never send anything without your approval.',
      ]);
      expect(
        await page
          .locator(
            '[data-first-read] button, [data-first-read] a, [data-first-read] input',
          )
          .count(),
      ).toBe(0);
      expect(
        await page
          .locator('[data-bill], [data-card], [data-timeline-page]')
          .count(),
      ).toBe(0);
      expect(
        await page
          .locator(
            '[data-first-read] [data-changing] > p:not([data-trouble="true"])',
          )
          .evaluateAll((ps) =>
            ps.every((p) => p.getAttribute('aria-hidden') === 'true'),
          ),
      ).toBe(true);
      release();
      await expect
        .poll(async () => (closing = (await said(page).textContent()) ?? ''), {
          timeout: 60_000,
          interval: 20,
        })
        .toMatch(CLOSING);
      expect(await page.locator('[data-bill], [data-card]').count()).toBe(0);
      await page.locator('[data-timeline-page]').waitFor({ timeout: 10_000 });
      await page.locator('[data-card]').waitFor();
    },
  });
  const [, mail, found] = /^Read (\d+) emails\. Found (\d+) commitments/.exec(
    closing,
  )!;
  expect(Number(mail)).toBeGreaterThan(0);
  expect(Number(found)).toBeGreaterThan(0);
  expect(await k.ui.page.getByText('Waiting for a connection').count()).toBe(0);
  expect(k.broken).toEqual([]);
});

test('when mail is not answering from the start, the first-read screen says so and shows no timeline', async () => {
  k = await start('2026-03-04', {
    faults: ['mailDown'],
    first: async ({ page, post }) => {
      await expect
        .poll(
          () =>
            page
              .locator(
                '[data-first-read] [data-changing] > [data-phase="now"][data-trouble="true"]',
              )
              .textContent(),
          { timeout: 30_000 },
        )
        .toMatch(/^Mail isn't answering · not answered yet$/);
      expect(await said(page).textContent()).toBe(OPENING);
      expect(
        await page
          .locator('[data-bill], [data-card], [data-timeline-page]')
          .count(),
      ).toBe(0);
      await post('/panel/fault', { name: 'mailDown', on: false });
    },
  });
  expect(await k.ui.page.locator('[data-first-read]').count()).toBe(0);
  expect(k.broken).toEqual([]);
});
