import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  _electron,
  type ElectronApplication,
  type Page,
} from 'playwright-core';
import { expect, vi } from 'vitest';
import { buildServer } from '../apps/simulator/src/server.ts';
import { createSession } from '../apps/simulator/src/session.ts';
import { sydney } from '../apps/simulator/src/time.ts';
import { startReader } from './reader.ts';

const DESKTOP = resolve(import.meta.dirname, '../apps/desktop');
const electron = createRequire(import.meta.url)('electron') as string;
const SLOW = { timeout: 120_000, interval: 50 };

type Seen = {
  opened: string[];
  menu: (Electron.MenuItemConstructorOptions | Electron.MenuItem)[];
  told: Electron.Notification[];
  dockIcon?: Electron.Size;
};
export type First = {
  page: Page;
  release: () => void;
  post: (path: string, body: object) => Promise<void>;
};

export async function start(
  date: string,
  {
    held = false,
    faults = [],
    first,
  }: {
    held?: boolean;
    faults?: string[];
    first?: (f: First) => Promise<void>;
  } = {},
) {
  const dir = mkdtempSync(join(tmpdir(), 'e2e-'));
  mkdirSync(join(dir, 'documents'));
  const session = createSession({
    preparedDir: join(dir, 'none'),
    documentsDir: join(dir, 'documents'),
  });
  const server = buildServer({
    world: session.world,
    clock: session.clock,
    stories: session.stories,
    session,
    slowMs: 50,
  });
  const base = await server.listen({ port: 0, host: '127.0.0.1' });
  const reader = await startReader(session.world);
  let app!: ElectronApplication;
  let page!: Page;
  const broken: string[] = [];

  const open = async (look?: (f: First) => Promise<void>) => {
    const { ELECTRON_RUN_AS_NODE: _, ...env } = process.env as Record<
      string,
      string
    >;
    app = await _electron.launch({
      executablePath: electron,
      cwd: DESKTOP,
      colorScheme: null,
      args: [
        '-r',
        resolve(import.meta.dirname, 'dock.cjs'),
        ...(process.env.SHOW
          ? []
          : ['-r', resolve(import.meta.dirname, 'quiet.cjs')]),
        '.',
        `--user-data-dir=${join(dir, 'user')}`,
        '--no-menu-bar',
      ],
      env: {
        ...env,
        MAIL_URL: `${base}/mail`,
        BANK_URL: `${base}/bank`,
        CLOCK_URL: `${base}/clock`,
        LINK_MAP_URL: `${base}/links`,
        MODEL_URL: reader.url,
        BASECOMPUTE_API_KEY: 'none',
        DOCUMENTS_DIR: join(dir, 'documents'),
        DATA_DIR: join(dir, 'app'),
      },
    });
    await app.evaluate(({ shell, Notification, Menu }) => {
      const seen = globalThis as unknown as Seen;
      seen.opened = [];
      seen.menu = [];
      seen.told = [];
      shell.openExternal = async (url: string) => {
        seen.opened.push(url);
      };
      shell.openPath = async (path: string) => {
        seen.opened.push(path);
        return '';
      };
      Notification.prototype.show = function (this: Electron.Notification) {
        seen.told.push(this);
      };
      const build = Menu.buildFromTemplate.bind(Menu);
      Menu.buildFromTemplate = (template) => {
        seen.menu = template;
        return build(template);
      };
    });
    page = await app.firstWindow();
    page.on('pageerror', (e) => broken.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') broken.push(m.text());
    });
    await look?.({ page, release: reader.release, post });
    await page.locator('[data-timeline-page]').waitFor({ timeout: 60_000 });
    await page.locator('[data-pick] button', { hasText: 'Everything' }).click();
    await page
      .locator('[data-pick] button[aria-pressed="true"]', {
        hasText: 'Everything',
      })
      .waitFor();
  };
  const caughtUp = () =>
    vi.waitFor(
      () => expect(session.clock.lastCaughtUp).toBe(session.clock.now()),
      SLOW,
    );
  const skip = async (to: string, time?: string) => {
    session.clock.skip(sydney(to, time));
    await caughtUp();
  };
  const post = async (path: string, body: object) => {
    const r = await fetch(base + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`);
  };

  const answers = async (company: string, option: string) => {
    const { replies } = (await (await fetch(`${base}/panel/state`)).json()) as {
      replies: { id: string; company: string }[];
    };
    await post('/panel/reply', {
      id: replies.find((r) => r.company === company)!.id,
      option,
    });
  };

  for (const name of faults) await post('/panel/fault', { name, on: true });
  if (held) reader.hold();
  await open(first);
  await caughtUp();
  await skip(date, '09:00');

  const card = () => page.locator('[data-card]');
  const ui = {
    get page() {
      return page;
    },
    card,
    open: async (): Promise<string | null> =>
      (await card().count())
        ? card().locator('[data-who] strong').textContent()
        : null,
    rows: () =>
      page
        .locator('[data-bill][data-kind="due"]')
        .evaluateAll((els) =>
          els.map((e) => (e as HTMLElement).dataset.company!),
        ),
    row: (company: string) =>
      page.locator(`[data-bill][data-kind="due"][data-company="${company}"]`),
    paid: () => page.locator('[data-bill][data-kind="paid"]'),
    lit: () =>
      page
        .locator('[data-bill]')
        .evaluateAll((els) =>
          els
            .filter(
              (e) =>
                (e as HTMLElement).dataset.open === 'true' ||
                e.matches(':focus-visible'),
            )
            .map((e) => (e as HTMLElement).dataset.company!),
        ),
    press: async (...keys: string[]) => {
      for (const k of keys) await page.keyboard.press(k);
    },
    waiting: async (): Promise<number> =>
      Number(
        /\((\d+)\)/.exec(
          await page
            .locator('[data-pick] button', { hasText: 'Needs you' })
            .innerText(),
        )![1],
      ),
    everything: async () => {
      await page.locator('[data-timeline-page]').waitFor();
      await page
        .locator('[data-pick] button', { hasText: 'Everything' })
        .click();
      await page
        .locator('[data-pick] button[aria-pressed="true"]', {
          hasText: 'Everything',
        })
        .waitFor();
      await page.waitForFunction(() =>
        document
          .querySelector('[data-timeline]')
          ?.getAnimations({ subtree: true })
          .every((a) => a instanceof CSSAnimation),
      );
    },
    commitment: async (company: string) => {
      await page
        .locator('[data-pick] button', { hasText: 'Everything' })
        .click();
      const row = page.locator(
        `[data-bill][data-kind="due"][data-company="${company}"]`,
      );
      if (await row.count()) {
        await row.click();
        await page.keyboard.press('ArrowRight');
      } else
        await page
          .locator(`[data-bill][data-kind="rest"][data-company="${company}"]`)
          .click();
      await page.locator('[data-page] h1', { hasText: company }).waitFor();
    },
    connections: async () => {
      await page.locator('[data-status-bar]').click();
      await page
        .locator('[data-page] h1', { hasText: 'Connections' })
        .waitFor();
    },
    home: async () => {
      await page.getByRole('button', { name: 'Back to the timeline' }).click();
      await page.locator('[data-timeline-page]').waitFor();
    },
    opened: () => app.evaluate(() => (globalThis as unknown as Seen).opened),
    dockIcon: () =>
      app.evaluate(() => (globalThis as unknown as Seen).dockIcon ?? null),
    told: () =>
      app.evaluate(() =>
        (globalThis as unknown as Seen).told.map((n) => ({
          title: n.title,
          body: n.body,
        })),
      ),
    tap: (at: number) =>
      app.evaluate((_e, at) => {
        (globalThis as unknown as Seen).told[at]!.emit('click');
      }, at),
    close: () =>
      app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0]!.close(),
      ),
    menu: () =>
      app.evaluate(() =>
        (globalThis as unknown as Seen).menu.map((e) =>
          e.type === 'separator'
            ? '—'
            : `${e.label}${e.enabled === false ? '' : ' ›'}`,
        ),
      ),
    appearance: (label?: string) =>
      app.evaluate(({ Menu }, label) => {
        const view = Menu.getApplicationMenu()!.items.find(
          (i) => i.label === 'View',
        )!.submenu!;
        const items = view.items.find((i) => i.label === 'Appearance')!.submenu!
          .items;
        items.find((i) => i.label === label)?.click();
        return items.find((i) => i.checked)!.label;
      }, label),
    pick: (label: string) =>
      app.evaluate((_e, label) => {
        const entry = (globalThis as unknown as Seen).menu.find(
          (e) => e.label === label,
        );
        if (!entry?.click) throw new Error(`no entry "${label}"`);
        (entry.click as () => void)();
      }, label),
  };
  return {
    session,
    base,
    post,
    answers,
    skip,
    caughtUp,
    ui,
    broken,
    async site(company: string, button: string) {
      const html = await (await fetch(`${base}/pages/${company}`)).text();
      const formVersion = /name="formVersion" value="(\d+)"/.exec(html)![1]!;
      const r = await fetch(`${base}/pages/${company}/${button}`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: `formVersion=${formVersion}`,
      });
      if (!r.ok) throw new Error(`${company}/${button}: ${r.status}`);
    },
    async relaunch(look?: (f: First) => Promise<void>) {
      await app.close();
      await open(look);
      await caughtUp();
    },
    async stop() {
      await app.close().catch(() => {});
      await server.close();
      await reader.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

export type Running = Awaited<ReturnType<typeof start>>;
