import { afterEach, expect, test } from 'vitest';
import { createEngine, seedFrom } from '../src/stories/engine.ts';
import { insurance } from '../src/stories/insurance.ts';
import { sydney } from '../src/time.ts';
import { serve } from './serve.ts';

const open: { close(): Promise<unknown> }[] = [];
afterEach(async () => {
  for (const s of open.splice(0)) await s.close();
});
async function up() {
  const s = await serve(seedFrom([insurance]), createEngine([insurance]), [
    insurance,
  ]);
  open.push(s);
  s.clock.skip(sydney('2026-03-06', '10:00'));
  const html = async (path = '/pages/tallowwood') =>
    (await fetch(s.base + path)).text();
  const version = async () =>
    /name="formVersion" value="(\d+)"/.exec(await html())![1]!;
  const press = (button: string, formVersion: string) =>
    fetch(`${s.base}/pages/tallowwood/${button}`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: `formVersion=${formVersion}`,
    });
  const cancellations = () =>
    s.world.mails().filter((m) => /cancelled/i.test(m.subject)).length;
  return { ...s, html, version, press, cancellations };
}

test('the page shows the plan and its buttons, and keeps whatever path the link had', async () => {
  const s = await up();
  const page = await s.html('/pages/tallowwood/policy?ref=1');
  expect(page).toContain('Tallowwood Insurance');
  expect(page).toContain('$495.10');
  expect(page).toContain('4417');
  expect((await fetch(`${s.base}/pages/nobody`)).status).toBe(404);
});

test('pressing Cancel twice, or from a stale tab, cancels once', async () => {
  const s = await up();
  const v = await s.version();
  expect(await (await s.press('cancel', v)).text()).toContain('cancelled');
  const second = await s.press('cancel', v);
  expect([second.status, await second.text()]).toEqual([
    409,
    expect.stringContaining('This page is out of date'),
  ]);
  expect(s.cancellations()).toBe(1);
  expect(s.world.actions.filter((a) => a.type === 'page')).toHaveLength(1);
});

test('a tab opened before another change is stale', async () => {
  const s = await up();
  const v = await s.version();
  await s.press('card', v);
  expect((await s.press('cancel', v)).status).toBe(409);
  expect(s.cancellations()).toBe(0);
});

test('an unknown button does nothing', async () => {
  const s = await up();
  expect((await s.press('explode', await s.version())).status).toBe(409);
});

test('links map each company host to its page', async () => {
  const s = await up();
  expect((await s.get('/links')).body).toEqual({
    'account.tallowwood.example': `${s.base}/pages/tallowwood`,
  });
});
