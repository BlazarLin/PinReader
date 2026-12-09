import { app, BrowserWindow, shell } from 'electron';
import { join } from 'path';
import { WorkbenchDatabase } from './db';
import { registerDocProtocol, registerDocSchemePrivileges } from './protocol';
import { registerIpcHandlers } from './ipc';

registerDocSchemePrivileges();

let mainWindow: BrowserWindow | null = null;
let database: WorkbenchDatabase | null = null;
let disposeIpc: (() => void) | null = null;

function createMainWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1024,
    minHeight: 680,
    show: false,
    autoHideMenuBar: true,
    title: 'DocWorkbench — 文档管理工作台',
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

  if (process.env.ELECTRON_RENDERER_URL) {
    void win.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'));
  }

  return win;
}

app.whenReady().then(() => {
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
