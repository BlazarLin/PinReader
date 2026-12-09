import { contextBridge, ipcRenderer, webUtils } from 'electron';
import {
  IPC_CHANNELS,
  type IpcInvokeChannel,
  type WorkbenchBridge,
  type WorkbenchShortcutAction
} from '../shared/ipc';
import type { WatchEventPayload } from '../shared/types';

const ALLOWED_INVOKE_CHANNELS = new Set<string>(
  Object.values(IPC_CHANNELS).filter((ch) => !ch.startsWith('event:'))
);

const workbenchApi: WorkbenchBridge = {
  invoke<K extends IpcInvokeChannel>(channel: K, ...args: unknown[]) {
    if (!ALLOWED_INVOKE_CHANNELS.has(channel)) {
      return Promise.reject(new Error(`Blocked unauthorized IPC channel: ${String(channel)}`));
    }
    return ipcRenderer.invoke(channel, ...args);
  },

  getPathForFile(file: File): string {
    return webUtils.getPathForFile(file);
  },

  onWatchEvent(listener: (event: WatchEventPayload) => void): () => void {
    const handler = (_ipcEvent: Electron.IpcRendererEvent, payload: WatchEventPayload) => {
      listener(payload);
    };
    ipcRenderer.on(IPC_CHANNELS.EVENT_WATCH_UPDATE, handler);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.EVENT_WATCH_UPDATE, handler);
    };
  },

  onShortcutEvent(listener: (action: WorkbenchShortcutAction) => void): () => void {
    const handler = (
      _ipcEvent: Electron.IpcRendererEvent,
      action: WorkbenchShortcutAction
    ) => {
      listener(action);
    };
    ipcRenderer.on(IPC_CHANNELS.EVENT_SHORTCUT, handler);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.EVENT_SHORTCUT, handler);
    };
  },

  platform: process.platform
};

contextBridge.exposeInMainWorld('workbench', workbenchApi);
