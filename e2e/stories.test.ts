import { afterEach, expect, test } from 'vitest';
import { type Running, start } from './kit.ts';

let k: Running;
afterEach(async () => {
  const broken = k?.broken ?? [];
  await k?.stop();
  expect(broken).toEqual([]);
});

const headline = () => k.ui.card().locator('[data-headline]').textContent();
const text = () => k.ui.card().innerText();
const title = () => k.ui.page.locator('[data-page] h1').allInnerTexts();
const look = (company: string) => k.ui.row(company).getAttribute('data-look');
const button = (name: string | RegExp) =>
  k.ui.card().locator('button', { hasText: name }).first();
const see = async (company: string) => {
  if ((await k.ui.open()) !== company) await k.ui.row(company).click();
  await expect.poll(() => k.ui.open()).toBe(company);
};

test('Marlo: a trial is cancelled on their page, confirmed, and no charge lands', async () => {
  k = await start('2026-03-19');
  await see('Marlo Office');
  expect(await headline()).toBe('Free trial ends Sun 22 Mar');
  expect(await text()).toMatch(
    /Then \$169\.00 a year\. Cancel by Fri,? 20 Mar,? 11:00\s*am/,
  );

  await k.ui.card().locator('[data-kind="cancel"]').click();
  await button('Open their page').click();
  await expect
    .poll(() => k.ui.opened())
    .toEqual([expect.stringContaining('/pages/marlo')]);
  await button('I cancelled it').click();
  await expect.poll(() => look('Marlo Office')).toBe('quiet');
  expect(await k.ui.open()).not.toBe('Marlo Office');
  await see('Marlo Office');
  expect(await headline()).toBe('Watching that no charge lands');
  expect(await text()).toContain('You cancelled it, they have not confirmed');

  await k.site('marlo', 'cancel');
  await k.skip('2026-03-20');
  await expect.poll(text).toContain('Cancelled. One would land Sun 22 Mar');
  await k.skip('2026-03-29');
  await expect.poll(() => k.ui.rows()).not.toContain('Marlo Office');
  expect(await k.ui.page.locator('[data-rest]').last().innerText()).toMatch(
    /^Finished[\s\S]*Marlo Office/i,
  );
});

const TALLOWWOOD = 'Tallowwood Insurance';
const mine = () =>
  k.session
    .world()
    .mails()
    .filter((m) => m.from.includes('robin.ellery'));
const letter = () => k.ui.card().locator('textarea');
const sign = (name: string) =>
  k.ui.card().getByLabel('Your full name').fill(name);
const kinds = () =>
  k.ui
    .card()
    .locator('[data-buttons] button')
    .evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.kind));
const challenged = async () => {
  k = await start('2026-03-04');
  expect(await look(TALLOWWOOD)).toBe('review');
  await k.skip('2026-03-06');
  await expect.poll(() => look(TALLOWWOOD)).toBe('needs');
  await see(TALLOWWOOD);
  expect(await headline()).toBe('Up $82.50 this year');
  expect(await text()).toMatch(
    /From \$412\.60 last year to \$495\.10, up 20\.0%/,
  );
  await k.ui.card().locator('[data-kind="challenge"]').click();
  expect(await letter().inputValue()).toMatch(
    /TW-4471902.*\$412\.60 to \$495\.10/s,
  );
  expect(
    await k.ui.card().locator('[data-panel] [data-leaves]').innerText(),
  ).toBe(
    'Only this letter leaves your computer, to service@tallowwood.example.',
  );
  await sign('Robin Ellery');
};
const approved = async (send = () => button('Approve and send').click()) => {
  const sent = mine().length;
  await send();
  await expect.poll(() => look(TALLOWWOOD)).toBe('quiet');
  expect(mine().length).toBe(sent + 1);
};

test('Tallowwood: a letter is sent once it is approved, waits, and is answered with a lower price', async () => {
  await challenged();
  const sent = mine().length;
  await k.ui.row(TALLOWWOOD).click();
  await k.ui.press('Enter');
  expect(await title()).toEqual([]);
  expect(await letter().count()).toBe(1);
  await approved(() => k.ui.press('Meta+Enter'));
  const offer = k.session
    .world()
    .mails()
    .find(
      (m) =>
        m.subject === 'Your Tallowwood contents insurance renewal offer' &&
        m.at > Date.parse('2026-03-01'),
    )!;
  expect(
    mine()
      .slice(sent)
      .map((m) => [m.to, m.threadId, m.subject]),
  ).toEqual([
    [
      ['service@tallowwood.example'],
      offer.threadId,
      'Re: Your Tallowwood contents insurance renewal offer',
    ],
  ]);
  expect(mine().at(-1)!.text).toMatch(/TW-4471902[\s\S]*Robin Ellery$/);
  await k.relaunch();
  expect(await look(TALLOWWOOD)).toBe('quiet');
  expect(mine().length).toBe(sent + 1);
  await see(TALLOWWOOD);
  expect(await headline()).toBe('Asked for a better price');
  expect(await text()).toContain(
    "Sent Fri 6 Mar. I'll bring this back when they answer, or on Fri 13 Mar if they haven't.",
  );
  expect(await kinds()).toEqual(['snooze', 'cancel', 'archive']);

  await k.answers(TALLOWWOOD, 'offer');
  await k.skip('2026-03-10');
  await k.ui.row((await k.ui.rows()).find((c) => c !== TALLOWWOOD)!).click();
  const told = (await k.ui.told()).length;
  await k.skip('2026-03-11');
  await expect.poll(() => look(TALLOWWOOD)).toBe('needs');
  const fresh = (await k.ui.told()).slice(told);
  expect(fresh.filter((n) => n.title === TALLOWWOOD)).toEqual([
    { title: TALLOWWOOD, body: '$44.10 less' },
  ]);
  expect(await k.ui.open()).not.toBe(TALLOWWOOD);
  await k.ui.tap(told + fresh.findIndex((n) => n.title === TALLOWWOOD));
  await expect.poll(() => k.ui.open()).toBe(TALLOWWOOD);
  await k.skip('2026-03-13');
  await see(TALLOWWOOD);
  expect(await headline()).toBe('$44.10 less');
  expect(await text()).toMatch(
    /Down to \$451\.00 from \$495\.10\s+Still \$38\.40 more than last year/,
  );
  expect(await k.ui.card().locator('[data-quote]').innerText()).toMatch(
    /^“reduced your renewal to \$451\.00”\s+Tallowwood Insurance · Re: Your Tallowwood .* · Wed 11 Mar$/,
  );
  expect(await k.ui.card().locator('[data-amount]').innerText()).toMatch(
    /^\$451\.00\s+\$495\.10$/,
  );
  expect(
    await k.ui.card().locator('[data-buttons] button').first().innerText(),
  ).toBe('Accept $451.00');
  expect(await kinds()).toEqual(['snooze', 'reply', 'cancel', 'archive']);

  await k.ui.press('ArrowRight');
  const story = k.ui.page.locator('[data-case]');
  await expect
    .poll(() =>
      story.locator('[data-letter] [data-letter-words]').allInnerTexts(),
    )
    .toEqual([
      expect.stringContaining(
        'We have reviewed your policy and reduced your renewal to $451.00.',
      ),
    ]);
  expect(await story.locator('[data-case-step] b').allInnerTexts()).toEqual([
    'Found a rise of $82.50',
    'You asked for a better price',
    'Tallowwood Insurance replied',
    'Down to $451.00',
  ]);
  expect(await story.innerText()).toMatch(
    /Found a rise of \$82\.50[\s\S]*“[^”]*\$495\.10[^”]*”[\s\S]*To service@tallowwood\.example[\s\S]*From service@tallowwood\.example[\s\S]*Down to \$451\.00\s+worked out from their reply/,
  );
  await story.locator('[data-mail-toggle]').first().click();
  await expect
    .poll(() => story.locator('[data-letter]').first().innerText())
    .toMatch(/TW-4471902[\s\S]*Robin Ellery/);
  await k.ui.page.locator('[data-everything] summary').click();
  expect(
    await k.ui.page
      .locator('[data-everything] [data-log] [data-what]')
      .allInnerTexts(),
  ).toEqual(expect.arrayContaining(['Sent', 'Reply', 'Mail', 'Paid']));
  expect(
    await k.ui.page
      .locator('[data-everything] [data-log] li', { hasText: 'Sent' })
      .count(),
  ).toBe(1);

  await k.ui.press('ArrowLeft');
  await see(TALLOWWOOD);
  await k.ui.card().locator('[data-kind="snooze"]').click();
  await expect.poll(() => look(TALLOWWOOD)).toBe('fine');
  await see(TALLOWWOOD);
  await k.ui.press('ArrowRight');
  await expect
    .poll(() => story.locator('[data-case-next]').innerText())
    .toMatch(/^Next\s+\$451\.00 should be charged on Fri 27 Mar\.$/);
});

test('Council rates: exact payment details, marked paid, then shown by the bank', async () => {
  k = await start('2026-02-26');
  const rates = 'Northbank City Council';
  await see(rates);
  expect(await headline()).toBe('Due Sat 28 Feb · in 2 days');
  expect(await k.ui.card().locator('[data-facts]').innerText()).toMatch(
    /\$328\.40[\s\S]*9900118842[\s\S]*4100 7731 08/,
  );
  expect(await button('Cancel').count()).toBe(0);

  await k.skip('2026-03-05');
  await expect.poll(() => look(rates)).toBe('late');
  await see(rates);
  expect(await headline()).toBe('5 days overdue');
  await k.ui.card().locator('[data-kind="paid"]').click();
  await expect.poll(() => look(rates)).toBe('quiet');
  expect(await k.ui.rows()).toContain(rates);
  await see(rates);
  expect(await headline()).toBe('You marked this paid');
  await k.relaunch();
  expect(await look(rates)).toBe('quiet');

  await see(rates);
  await k.post('/panel/pay', { id: 'rates-q3' });
  await k.skip('2026-03-06');
  await expect
    .poll(
      async () =>
        (await k.ui.row(rates).getAttribute('data-day'))! > '2026-04-30',
    )
    .toBe(true);
  expect(await k.ui.open()).toBe(rates);
  expect(await k.ui.lit()).toEqual([rates]);
  expect(await k.ui.paid().last().getAttribute('data-company')).toBe(rates);
  expect(await headline()).toMatch(/^Paid on /);
  expect(await text()).toMatch(
    /NORTHBANK CITY COUNCIL\s+328\.40\s+Bank · paid/,
  );
  expect(await text()).not.toContain('You marked this paid');
  await k.skip('2026-03-14');
  await expect
    .poll(() =>
      k.ui
        .paid()
        .evaluateAll((els) =>
          els.map((e) => (e as HTMLElement).dataset.company),
        ),
    )
    .toContain(rates);
  await k.ui.commitment(rates);
  await k.ui.page.locator('[data-everything] summary').click();
  await expect
    .poll(() => k.ui.page.locator('[data-log]').innerText())
    .toMatch(/Mar 2026\s+Paid\s+Bank · paid by hand\s+\$328\.40/);
});
