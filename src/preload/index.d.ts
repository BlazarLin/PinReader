import type { WorkbenchBridge } from '../shared/ipc';

declare global {
  interface Window {
    workbench: WorkbenchBridge;
  }
}

export {};
