import { app, BrowserWindow, shell } from 'electron';
import { existsSync } from 'fs';
import { join } from 'path';
import { IPC_CHANNELS, type WorkbenchShortcutAction } from '@shared/ipc';
import { WorkbenchDatabase } from './db';
import { registerDocProtocol, registerDocSchemePrivileges } from './protocol';
import { registerIpcHandlers } from './ipc';

registerDocSchemePrivileges();

// Keep legacy `doc-workbench` userData directory for zero-migration compatibility
// with existing user databases (workbench.db) and managed-docs/ after renaming to PinReader.
if (!app.commandLine.hasSwitch('user-data-dir')) {
  app.setPath('userData', join(app.getPath('appData'), 'doc-workbench'));
}

let mainWindow: BrowserWindow | null = null;
let database: WorkbenchDatabase | null = null;
let disposeIpc: (() => void) | null = null;

function resolveWindowIconPath(): string | undefined {
  const preferredNames =
    process.platform === 'win32' ? ['icon.ico', 'icon.png'] : ['icon.png', 'icon.ico'];
  const baseDirs = app.isPackaged
    ? [process.resourcesPath, join(process.resourcesPath, 'build'), join(app.getAppPath(), 'build')]
    : [join(app.getAppPath(), 'build'), join(__dirname, '../../build')];

  for (const dir of baseDirs) {
    for (const fileName of preferredNames) {
      const candidate = join(dir, fileName);
      if (existsSync(candidate)) {
        return candidate;
      }
    }
  }
  return undefined;
}

function createMainWindow(): BrowserWindow {
  const iconPath = resolveWindowIconPath();
  const win = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1024,
    minHeight: 680,
    show: false,
    autoHideMenuBar: true,
    title: 'PinReader — 本地文档管理与阅读工作台',
    ...(iconPath ? { icon: iconPath } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  win.on('ready-to-show', () => {
    win.show();
  });

  win.on('closed', () => {
    if (mainWindow === win) {
      mainWindow = null;
    }
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://') || url.startsWith('https://')) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  // Forward global workbench shortcuts from before-input-event so OOPIF HTML iframes cannot swallow them
  win.webContents.on('before-input-event', (_event, input) => {
    if (input.type !== 'keyDown' || input.isAutoRepeat) return;
    const mod = input.control || input.meta;
    const key = input.key.toLowerCase();

    let action: WorkbenchShortcutAction | null = null;
    if (input.key === 'Escape' && !mod && !input.alt && !input.shift) {
      action = 'escape';
    } else if (
      (input.key === 'F11' && !mod && !input.alt && !input.shift) ||
      (mod && input.shift && !input.alt && key === 'f')
    ) {
      action = 'toggle-focus-mode';
    } else if (mod && !input.shift && !input.alt && key === 'b') {
      action = 'toggle-sidebar';
    } else if (mod && !input.shift && !input.alt && key === 'k') {
      action = 'toggle-search';
    } else if (mod && !input.shift && !input.alt && key === '1') {
      action = 'activate-home';
    }

    if (action && !win.isDestroyed()) {
      win.webContents.send(IPC_CHANNELS.EVENT_SHORTCUT, action);
    }
  });

  if (process.env.ELECTRON_RENDERER_URL) {
    void win.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'));
  }

  return win;
}

app.whenReady().then(() => {
  if (process.platform === 'win32') {
    app.setAppUserModelId('com.pinreader.app');
  }

  const userDataDir = app.getPath('userData');
  database = new WorkbenchDatabase(join(userDataDir, 'workbench.db'));

  registerDocProtocol(database);
  disposeIpc = registerIpcHandlers({
    db: database,
    userDataDir,
    getMainWindow: () => mainWindow
  });

  mainWindow = createMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      mainWindow = createMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('before-quit', () => {
  if (disposeIpc) {
    disposeIpc();
    disposeIpc = null;
  }
  if (database) {
    database.close();
    database = null;
  }
});
