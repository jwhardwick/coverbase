import { contextBridge, type IpcRendererEvent, ipcRenderer } from 'electron';
import type { ChoiceInput } from '../core/commitments/actions.ts';
import type { LogoPick } from '../core/commitments/logos.ts';
import type { Letter, NotOpened } from '../core/types.ts';
import type { Board, View } from '../core/view.ts';
import { type Bridge, IPC, type Unsubscribe } from '../shared/ipc.ts';

function listen<T>(channel: string, fn: (value: T) => void): Unsubscribe {
  const handler = (_e: IpcRendererEvent, value: T) => fn(value);
  ipcRenderer.on(channel, handler);
  return () => {
    ipcRenderer.removeListener(channel, handler);
  };
}

const bridge: Bridge = {
  onView: (fn) => {
    const off = listen<View>(IPC.view, fn);
    ipcRenderer.send(IPC.viewReady);
    return off;
  },
  onBoard: (fn) => {
    const off = listen<Board>(IPC.board, fn);
    ipcRenderer.send(IPC.boardReady);
    return off;
  },
  onOpen: (fn) => listen<string>(IPC.open, fn),
  choose: (commitmentId: string, choice: ChoiceInput) =>
    ipcRenderer.send(IPC.choose, commitmentId, choice),
  send: (commitmentId: string, text: string): Promise<boolean> =>
    ipcRenderer.invoke(IPC.send, commitmentId, text),
  check: () => ipcRenderer.send(IPC.check),
  mark: (commitmentId: string, pick: LogoPick) =>
    ipcRenderer.send(IPC.mark, commitmentId, pick),
  sign: (name: string) => ipcRenderer.send(IPC.sign, name),
  letter: (itemId: string): Promise<Letter> =>
    ipcRenderer.invoke(IPC.letter, itemId),
  openFile: (itemId: string, fileId: string): Promise<NotOpened | null> =>
    ipcRenderer.invoke(IPC.file, itemId, fileId),
  openLink: (url: string) => ipcRenderer.send(IPC.link, url),
};

contextBridge.exposeInMainWorld('app', bridge);
