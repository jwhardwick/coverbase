import { release } from 'node:os';
import { join, resolve } from 'node:path';
import {
  app,
  BrowserWindow,
  type BrowserWindowConstructorOptions,
  ipcMain,
  Menu,
  type MenuItemConstructorOptions,
  Notification,
  nativeImage,
  nativeTheme,
  shell,
  Tray,
} from 'electron';
import {
  APPEARANCES,
  type Appearance,
  readAppearance,
  saveAppearance,
} from '../core/appearance.ts';
import { createClock } from '../core/clock.ts';
import type { ChoiceInput } from '../core/commitments/actions.ts';
import type { LogoPick } from '../core/commitments/logos.ts';
import { loadConfig } from '../core/config.ts';
import { createHost } from '../core/host.ts';
import { type Entry, menuOf } from '../core/menu.ts';
import type { Note } from '../core/notify.ts';
import { pace } from '../core/pace.ts';
import type { Letter, NotOpened } from '../core/types.ts';
import type { Board, View } from '../core/view.ts';
import { appearance, menuBar } from '../present/copy.ts';
import { IPC } from '../shared/ipc.ts';
import { windowBackground } from '../tokens/tokens.ts';

const env = loadConfig(process.env);
const config = {
  ...env,
  documentsDir: resolve(env.documentsDir),
  dataDir: resolve(env.dataDir),
};
const clock = createClock(config);
const host = createHost(config, { clock, notify: tell });
let window: BrowserWindow | null = null;
let tray: Tray | null = null;
let hidden = false;
let closing = false;
const inMenuBar = !process.argv.includes('--no-menu-bar');
const TOLD = 'told of the menu bar';
const told = new Set<Notification>();

const waiting: View = {
  time: null,
  connected: false,
  lastChecked: null,
  modelReachable: true,
  progress: null,
  mail: { address: null, messages: 0, lastChecked: null, failing: false },
  bank: { payments: 0, lastChecked: null, failing: false },
  signer: null,
  firstRead: { done: false, mail: 0, money: 0, commitments: 0, reading: null },
};
const viewNow = (): View => host.app()?.view() ?? waiting;
const boardNow = (): Board | null => {
  const running = host.app();
  return running && clock.reachable() ? running.board() : null;
};
const show = () => {
  if (!hidden) window?.webContents.send(IPC.view, viewNow());
};
const showBoard = () => {
  const board = hidden ? null : boardNow();
  if (board) window?.webContents.send(IPC.board, board);
};

const itemOf = (e: Entry): MenuItemConstructorOptions => {
  switch (e.kind) {
    case 'line':
      return { type: 'separator' };
    case 'say':
      return { label: e.label, enabled: false };
    case 'quit':
      return { label: e.label, click: () => app.quit() };
    case 'open':
      return { label: e.label, click: () => void reveal(e.id) };
  }
};
let listed = '';
const list = (board: Board | null, view: View) => {
  const bar = menuOf(board, view);
  const now = JSON.stringify(bar);
  if (now === listed) return;
  listed = now;
  const menu = Menu.buildFromTemplate(bar.entries.map(itemOf));
  tray?.setContextMenu(menu);
  tray?.setToolTip(bar.first);
  tray?.setTitle(bar.count > 0 ? String(bar.count) : '', {
    fontType: 'monospacedDigit',
  });
};

const calm = pace(clock, () => {
  const [view, board] = [viewNow(), boardNow()];
  if (!hidden) {
    window?.webContents.send(IPC.view, view);
    if (board) window?.webContents.send(IPC.board, board);
  }
  list(board, view);
});
const changed = () => calm.change(!(host.app()?.queue.idle() ?? true));

const CLEAR = '#00000000';
const ACRYLIC_BUILD = 22621;
const GLASS: BrowserWindowConstructorOptions | null =
  process.platform === 'darwin'
    ? {
        titleBarStyle: 'hiddenInset',
        trafficLightPosition: { x: 18, y: 18 },
        vibrancy: 'fullscreen-ui',
        visualEffectState: 'active',
      }
    : process.platform === 'win32' &&
        Number(release().split('.')[2]) >= ACRYLIC_BUILD
      ? { backgroundMaterial: 'acrylic' }
      : null;

const RESOURCES = join(import.meta.dirname, '../../resources');
const APP_ICON = join(RESOURCES, 'CoverBase.iconset/icon_512x512@2x.png');
const appearanceFile = () => join(app.getPath('userData'), 'appearance.json');
const background = () =>
  GLASS ? CLEAR : windowBackground(nativeTheme.shouldUseDarkColors);
const setAppearance = (to: Appearance) => {
  nativeTheme.themeSource = to;
  saveAppearance(appearanceFile(), to);
};

const appMenu = (chosen: Appearance) =>
  Menu.buildFromTemplate([
    ...(process.platform === 'darwin' ? [{ role: 'appMenu' } as const] : []),
    { role: 'fileMenu' },
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'forceReload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        {
          label: appearance.label,
          submenu: APPEARANCES.map((to) => ({
            label: appearance[to],
            type: 'radio' as const,
            checked: to === chosen,
            click: () => setAppearance(to),
          })),
        },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    { role: 'windowMenu' },
  ]);

const showIcon = () => app.dock?.setIcon(nativeImage.createFromPath(APP_ICON));

function createWindow(): void {
  window = new BrowserWindow({
    width: 1240,
    height: 760,
    minWidth: 1040,
    minHeight: 560,
    show: false,
    ...GLASS,
    backgroundColor: background(),
    icon: APP_ICON,
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  window.once('ready-to-show', () => window?.show());
  if (process.argv.includes('--devtools'))
    window.webContents.openDevTools({ mode: 'detach' });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (e) => e.preventDefault());
  window.on('close', (e) => {
    if (closing) return;
    e.preventDefault();
    hide();
  });
  window.on('closed', () => {
    window = null;
  });
  void window.loadFile(join(import.meta.dirname, '../renderer/index.html'), {
    query: {
      ...(GLASS && { glass: '1' }),
    },
  });
}

function tell({ title, body, open }: Note): void {
  if (!hidden && window?.isVisible() && window.isFocused()) return;
  const note = new Notification({ title: title ?? menuBar.name, body });
  told.add(note);
  note.on('click', () => {
    told.delete(note);
    void reveal(open);
  });
  note.on('close', () => told.delete(note));
  note.show();
}

function hide(): void {
  if (!window || hidden) return;
  hidden = true;
  if (window.isFullScreen()) {
    window.once('leave-full-screen', () => window?.hide());
    window.setFullScreen(false);
  } else window.hide();
  if (inMenuBar) app.dock?.hide();
  const store = host.app()?.store;
  if (store && store.cursor(TOLD) === null) {
    store.savePage([], TOLD, String(clock.now()));
    tell({ body: menuBar.watching, open: null });
  }
}

async function reveal(commitmentId: string | null): Promise<void> {
  if (!window) createWindow();
  if (inMenuBar) {
    await app.dock?.show();
    showIcon();
  }
  hidden = false;
  window!.show();
  window!.focus();
  app.focus({ steal: true });
  calm.now();
  if (commitmentId) window!.webContents.send(IPC.open, commitmentId);
}

ipcMain.on(IPC.viewReady, show);
ipcMain.on(IPC.boardReady, showBoard);
ipcMain.on(IPC.choose, (_e, commitmentId: string, choice: ChoiceInput) => {
  host.app()?.choose(commitmentId, choice);
  calm.now();
});
ipcMain.handle(
  IPC.send,
  async (_e, commitmentId: string, text: string): Promise<boolean> => {
    const running = host.app();
    if (!running) return false;
    return running.send(commitmentId, text).then(
      () => {
        calm.now();
        return true;
      },
      () => false,
    );
  },
);
ipcMain.on(IPC.check, () => void host.app()?.sync.now());
ipcMain.on(IPC.mark, (_e, commitmentId: string, pick: LogoPick) => {
  host.app()?.mark(commitmentId, pick);
  calm.now();
});
ipcMain.on(IPC.sign, (_e, name: string) => {
  host.app()?.sign(name);
  calm.now();
});
ipcMain.on(IPC.link, async (_e, url: string) => {
  const target = await host.app()?.link(url);
  if (target) await shell.openExternal(target);
});
ipcMain.handle(
  IPC.letter,
  async (_e, itemId: string): Promise<Letter> =>
    (await host.app()?.letter(itemId)) ?? {
      text: '',
      files: [],
      missing: 'unreachable',
    },
);
ipcMain.handle(
  IPC.file,
  async (_e, itemId: string, fileId: string): Promise<NotOpened | null> => {
    const file = (await host.app()?.file(itemId, fileId)) ?? {
      failed: 'unreachable' as const,
    };
    if ('failed' in file) return file.failed;
    return (await shell.openPath(file.path)) === '' ? null : 'no_viewer';
  },
);
clock.onChange(changed);
host.onChange(changed);

void app.whenReady().then(() => {
  const chosen = readAppearance(appearanceFile());
  nativeTheme.themeSource = chosen;
  nativeTheme.on('updated', () => window?.setBackgroundColor(background()));
  Menu.setApplicationMenu(appMenu(chosen));
  showIcon();
  createWindow();
  if (inMenuBar)
    tray = new Tray(
      nativeImage.createFromPath(join(RESOURCES, 'menuBarTemplate.png')),
    );
  list(null, waiting);
  void host.start();
  app.on('activate', () => {
    if (hidden || !window) void reveal(null);
  });
});
app.on('window-all-closed', () => app.quit());
app.on('before-quit', (e) => {
  if (closing) return;
  e.preventDefault();
  closing = true;
  void Promise.race([host.stop(), clock.delay(3_000)]).finally(() => {
    clock.close();
    app.quit();
  });
});
