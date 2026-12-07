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
  await k.ui.everything();
  await k.ui.page.locator('[data-card]').waitFor();
});
afterEach(() => expect(k.broken).toEqual([]));

test('it opens on the first thing that needs the person, with everything listed in order', async () => {
  const rows = await k.ui.rows();
  expect(await k.ui.open()).toBe('Northbank City Council');
  expect(rows[0]).toBe('Northbank City Council');
  expect(rows).toEqual(
    expect.arrayContaining([
      'Marlo Office',
      'Tallowwood Insurance',
      'Fernlink',
      'Pebble Mobile',
      'Waveform Music',
    ]),
  );
  expect(await k.ui.lit()).toEqual(['Northbank City Council']);
});

test('arrows go through every row one at a time, and stop at the end', async () => {
  const rows = await k.ui.rows();
  for (const company of rows.slice(1)) {
    await k.ui.press('ArrowDown');
    expect(await k.ui.open()).toBe(company);
    expect(await k.ui.lit()).toEqual([company]);
  }
  await k.ui.press('ArrowDown');
  expect(await k.ui.open()).toBe(rows.at(-1));
});

test('going up past the first bill goes into what was paid, and back', async () => {
  const rows = await k.ui.rows();
  const past = await k.ui
    .paid()
    .evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.company!));
  const days = await k.ui
    .paid()
    .evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.day!));
  expect(days).toEqual([...days].sort());
  expect(await k.ui.paid().last().innerText()).toMatch(/PAID/i);
  await k.ui.press('ArrowUp');
  expect(await k.ui.open()).toBe(past.at(-1));
  expect(await k.ui.lit()).toEqual([past.at(-1)]);
  expect(await k.ui.card().locator('[data-headline]').textContent()).toMatch(
    /^Paid on /,
  );
  expect(await k.ui.card().locator('[data-actions]').count()).toBe(0);
  expect(await k.ui.page.locator('[data-step]').count()).toBe(0);
  expect(await k.ui.page.locator('[data-key="hint"]').innerText()).toBe(
    'Scroll up for paid history',
  );
  expect(await k.ui.page.locator('kbd').count()).toBe(0);
  await k.ui.press('ArrowUp', 'ArrowUp');
  expect(await k.ui.open()).toBe(past.at(-3));
  await k.ui.press('ArrowDown', 'ArrowDown', 'ArrowDown');
  expect(await k.ui.open()).toBe(rows[0]);
});

const focused = () =>
  k.ui.page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    return el === null || el === document.body
      ? null
      : (el.dataset.company ?? el.textContent);
  });
const stops = () =>
  k.ui.page
    .locator('[data-bill]:not([data-kind="rest"])')
    .evaluateAll((els) =>
      els
        .filter((e) => (e as HTMLElement).tabIndex === 0)
        .map((e) => (e as HTMLElement).dataset.company!),
    );

const animated = () =>
  k.ui.page.evaluate(() =>
    document.getAnimations().flatMap((a) => {
      const effect = a.effect as KeyframeEffect;
      const target = effect.target as HTMLElement | null;
      if (
        !target?.closest('[data-timeline]') ||
        a.timeline !== document.timeline
      )
        return [];
      const first = effect.getKeyframes()[0]!;
      return [
        [
          target.dataset.company ?? target.dataset.key ?? target.className,
          first.transform !== undefined ? 'move' : 'fade',
        ],
      ];
    }),
  );

test('showing only what needs the person hides the rest, and arrows go through what is left', async () => {
  const all = await k.ui.rows();
  await k.ui.page
    .locator('[data-pick] button', { hasText: 'Needs you' })
    .click();
  const rows = await k.ui.rows();
  expect(rows).toHaveLength(await k.ui.waiting());
  expect(rows.length).toBeLessThan(all.length);
  expect(rows).not.toContain('Brightgrid Energy');
  await k.ui.press('ArrowDown');
  expect(await k.ui.open()).toBe(rows[1]);
});

test('upcoming lists the next payment of each commitment, without what was paid or what is finished', async () => {
  const all = await k.ui.rows();
  await k.ui.page
    .locator('[data-pick] button', { hasText: 'Upcoming' })
    .click();
  expect(
    await k.ui.page
      .locator('[data-pick] button[aria-pressed="true"]')
      .innerText(),
  ).toBe('Upcoming');
  const rows = await k.ui.rows();
  expect(rows.length).toBeGreaterThan(0);
  expect(all.filter((r) => rows.includes(r))).toEqual(rows);
  expect(new Set(rows).size).toBe(rows.length);
  expect(await k.ui.paid().count()).toBe(0);
  expect(await k.ui.page.locator('[data-rest]').count()).toBe(0);
  const at = rows.indexOf((await k.ui.open())!);
  expect(at).toBeGreaterThanOrEqual(0);
  await k.ui.press('ArrowDown');
  expect(await k.ui.open()).toBe(rows[Math.min(at + 1, rows.length - 1)]);
  await k.ui.page
    .locator('[data-pick] button', { hasText: 'Everything' })
    .click();
  await expect.poll(() => k.ui.rows()).toEqual(all);
});

async function moved(act: () => Promise<void>): Promise<string[]> {
  const seen = k.ui.page.evaluate(async () => {
    const parts = new Set<string>();
    for (const until = performance.now() + 900; performance.now() < until; ) {
      for (const a of document.getAnimations()) {
        const part =
          /^::view-transition-group\((mark|name|headline|actions)-/.exec(
            (a.effect as KeyframeEffect).pseudoElement ?? '',
          );
        if (part) parts.add(part[1]!);
      }
      await new Promise(requestAnimationFrame);
    }
    return [...parts].sort();
  });
  await act();
  return seen;
}
const title = () => k.ui.page.locator('[data-page] h1').allInnerTexts();
const back = () =>
  k.ui.page.getByRole('button', { name: 'Back to the timeline' });

test('the card header opens the commitment with moving parts, no footer, and keyboard access', async () => {
  const all = ['actions', 'headline', 'mark', 'name'];
  await k.ui.row('Fernlink').click();
  await k.ui.open();
  const head = k.ui.card().locator('[data-card-head]');
  expect(await head.getAttribute('title')).toBe('Open Fernlink');
  expect(await k.ui.card().locator('footer').count()).toBe(0);
  expect(await k.ui.card().locator('[aria-haspopup="menu"]').count()).toBe(0);
  expect(await moved(() => head.click())).toEqual(all);
  expect(await title()).toEqual(['Fernlink']);
  expect(await k.ui.page.locator('kbd').count()).toBe(0);
  expect(
    await k.ui.page.locator('[data-page] [aria-haspopup="menu"]').count(),
  ).toBe(1);
  const parts = await moved(async () => {
    await back().click();
    await k.ui.card().waitFor();
  });
  expect(parts).toEqual(all);
  expect(await k.ui.open()).toBe('Fernlink');
  expect(await k.ui.lit()).toEqual(['Fernlink']);

  await head.focus();
  await k.ui.press('Enter');
  await expect.poll(title).toEqual(['Fernlink']);
  await k.ui.press('Escape');
  await k.ui.card().waitFor();
});

test('a snooze is opened, navigated with arrows, backed out with Esc, picked with Enter, and undone', async () => {
  await k.ui.row('Northbank City Council').click();
  await k.ui.card().locator('[data-kind="snooze"]').click();
  const options = k.ui.card().locator('[data-lengths] button');
  await options.first().waitFor();
  expect(await k.ui.card().locator('kbd').count()).toBe(0);
  expect(
    await options.evaluateAll((els) =>
      els.map((e) => [
        (e.children[0] as HTMLElement).innerText,
        (e.children[1] as HTMLElement).innerText,
      ]),
    ),
  ).toEqual([
    ['Tomorrow', 'Fri 20 Mar'],
    ['3 days', 'Sun 22 Mar'],
    ['1 week', 'Thu 26 Mar'],
  ]);
  expect(
    await options.evaluateAll((els) =>
      els.map((e) => (e as HTMLElement).tabIndex),
    ),
  ).toEqual([0, -1, -1]);
  await k.ui.press('ArrowDown');
  expect(await k.ui.open()).toBe('Northbank City Council');
  expect(
    await options.evaluateAll((els) =>
      els.map((e) => (e as HTMLElement).tabIndex),
    ),
  ).toEqual([-1, 0, -1]);
  await k.ui.press('Escape');
  expect(await k.ui.card().locator('[data-panel]').count()).toBe(0);

  await k.ui.row('Waveform Music').click();
  const note = () =>
    k.ui.row('Waveform Music').locator('[data-note]').allInnerTexts();
  await k.ui.card().locator('[data-kind="snooze"]').click();
  await k.ui.card().locator('[data-lengths]').waitFor();
  await k.ui.press('End', 'Enter');
  await expect.poll(note).toEqual(['· snoozed']);
  await k.ui.page.locator('[data-toast] button').click();
  await expect.poll(note).toEqual(['· new']);
});

test('archiving takes a commitment off the list for good, the rows below slide up, the next one opens, and Undo puts it back', async () => {
  const rows = await k.ui.rows();
  const [second, third] = [rows[1]!, rows[2]!];
  await k.ui.row(second).click();
  await expect.poll(() => k.ui.open()).toBe(second);
  await k.ui.card().locator('[data-kind="archive"]').click();
  await expect.poll(animated, { interval: 20 }).toContainEqual([third, 'move']);
  expect(await k.ui.rows()).toEqual(rows.filter((r) => r !== second));
  expect(await k.ui.open()).toBe(third);
  expect(await k.ui.page.locator('[data-toast]').innerText()).toMatch(
    /: archived\s*Undo$/,
  );
  await k.ui.page.locator('[data-toast] button').click();
  await expect.poll(() => k.ui.rows()).toEqual(rows);
  await expect
    .poll(() =>
      k.ui.page.evaluate(() => {
        const row = document.querySelector<HTMLElement>(
          '[data-bill][data-open="true"]',
        );
        const glide = document.querySelector<HTMLElement>(
          '[data-glide]:not([hidden])',
        );
        if (!row || !glide) return null;
        return Math.abs(
          glide.getBoundingClientRect().top - row.getBoundingClientRect().top,
        );
      }),
    )
    .toBeLessThan(0.5);
});

test('archiving the last row opens the one before it, not the first', async () => {
  const rows = await k.ui.rows();
  await k.ui.row(rows.at(-1)!).click();
  await expect.poll(() => k.ui.open()).toBe(rows.at(-1));
  await k.ui.card().locator('[data-kind="archive"]').click();
  await expect.poll(() => k.ui.rows()).toEqual(rows.slice(0, -1));
  expect(await k.ui.open()).toBe(rows.at(-2));
  await k.ui.page.locator('[data-toast] button').click();
  await expect.poll(() => k.ui.rows()).toEqual(rows);
  await expect
    .poll(() =>
      k.ui.page.evaluate(() => {
        const row = document.querySelector<HTMLElement>(
          '[data-bill][data-open="true"]',
        );
        const glide = document.querySelector<HTMLElement>(
          '[data-glide]:not([hidden])',
        );
        if (!row || !glide) return null;
        return Math.abs(
          glide.getBoundingClientRect().top - row.getBoundingClientRect().top,
        );
      }),
    )
    .toBeLessThan(0.5);
});

test('when nothing is left that needs the person, it says they are caught up', async () => {
  for (let left = await k.ui.waiting(); left > 0; left--) {
    const was = await k.ui.open();
    const paidButton = k.ui
      .card()
      .locator('[data-buttons] button', { hasText: 'Mark as paid' });
    if (await paidButton.count()) {
      await paidButton.click();
    } else {
      await k.ui.card().locator('[data-kind="snooze"]').click();
      await k.ui.card().locator('[data-lengths] button').last().click();
    }
    await expect.poll(() => k.ui.waiting()).toBe(left - 1);
    await expect.poll(() => k.ui.open()).not.toBe(was);
  }
  await expect
    .poll(() => k.ui.page.locator('[data-caught-up]').innerText())
    .toMatch(
      /Nothing needs you[\s\S]*Next up is [\s\S]*\d+ new, nothing unusual\.\s*Keep them quiet\s*Look through them/,
    );
  expect(await k.ui.open()).toBe(null);
  expect(await k.ui.page.locator('[data-bill][data-open="true"]').count()).toBe(
    0,
  );
  expect(await k.ui.page.locator('[data-glide]').isVisible()).toBe(false);
  expect(await stops()).toEqual([await focused()]);
  const kept = await focused();
  await k.ui.press('Enter');
  expect(await k.ui.open()).toBe(kept);
  await k.ui.row('Framewell').click();
  expect(await k.ui.open()).toBe('Framewell');
  await k.ui.page
    .locator('[data-pick] button', { hasText: 'Needs you' })
    .click();
  await k.ui.page.locator('[data-caught-up]').waitFor();
  expect(await k.ui.rows()).toEqual([]);
  await k.ui.page
    .locator('[data-caught-up] button', { hasText: 'Look through them' })
    .click();
  expect(
    await k.ui.page
      .locator('[data-pick] button[aria-pressed="true"]')
      .innerText(),
  ).toBe('Everything');
  expect(await k.ui.row((await k.ui.open())!).getAttribute('data-look')).toBe(
    'review',
  );
});
