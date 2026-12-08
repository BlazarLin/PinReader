import type { BrowserWindow } from 'electron';
import type { WorkbenchDatabase } from '../db';

export interface IpcRegistrationContext {
  db: WorkbenchDatabase;
  userDataDir: string;
  getMainWindow: () => BrowserWindow | null;
}

/**
 * Central registration hook for all main-process IPC handlers.
 * Backend service stream wires concrete services and handlers here.
 */
export function registerIpcHandlers(_ctx: IpcRegistrationContext): () => void {
  return () => {
    // Cleanup hook for watchers/subscriptions on app shutdown
  };
}
