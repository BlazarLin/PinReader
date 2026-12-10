import { spawn } from 'child_process';
import { clipboard, dialog, shell, type BrowserWindow, type OpenDialogOptions } from 'electron';
import { resolve } from 'path';
import { IMAGE_EXTENSIONS, SUPPORTED_EXTENSIONS } from '@shared/types';
import type { WorkbenchDatabase } from '../db';

const ALL_DIALOG_EXTENSIONS = SUPPORTED_EXTENSIONS.map((ext) => ext.replace(/^\./, ''));
const IMAGE_DIALOG_EXTENSIONS = IMAGE_EXTENSIONS.map((ext) => ext.replace(/^\./, ''));

export function parseEditorCommand(rawCommand: string): { command: string; args: string[] } {
  const trimmed = rawCommand.trim();
  if (!trimmed) {
    return { command: 'code', args: [] };
  }

  const tokens: string[] = [];
  let current = '';
  let inQuotes: '"' | "'" | null = null;

  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (inQuotes) {
      if (ch === inQuotes) {
        inQuotes = null;
      } else {
        current += ch;
      }
    } else if (ch === '"' || ch === "'") {
      inQuotes = ch;
    } else if (/\s/.test(ch)) {
      if (current.length > 0) {
        tokens.push(current);
        current = '';
      }
    } else {
      current += ch;
    }
  }

  if (current.length > 0) {
    tokens.push(current);
  }

  if (tokens.length === 0) {
    return { command: 'code', args: [] };
  }

  return {
    command: tokens[0],
    args: tokens.slice(1)
  };
}

export class SystemService {
  constructor(private readonly db: WorkbenchDatabase) {}

  showInExplorer(filePath: string): { ok: boolean } {
    const resolved = resolve(filePath);
    shell.showItemInFolder(resolved);
    return { ok: true };
  }

  async openExternal(filePath: string): Promise<{ ok: boolean; error?: string }> {
    const resolved = resolve(filePath);
    const errorMessage = await shell.openPath(resolved);
    if (errorMessage) {
      return { ok: false, error: errorMessage };
    }
    return { ok: true };
  }

  async openInEditor(filePath: string): Promise<{ ok: boolean; error?: string }> {
    const resolved = resolve(filePath);
    const settings = this.db.settings.getAll();
    const rawCommand = settings.externalEditorCommand?.trim() || 'code';
    const { command, args } = parseEditorCommand(rawCommand);

    return new Promise<{ ok: boolean; error?: string }>((resolvePromise) => {
      let settled = false;
      const finish = (result: { ok: boolean; error?: string }): void => {
        if (!settled) {
          settled = true;
          resolvePromise(result);
        }
      };

      try {
        const useShell =
          process.platform === 'win32' && !command.includes('\\') && !command.includes('/');
        const child = spawn(command, [...args, resolved], {
          detached: true,
          stdio: 'ignore',
          shell: useShell
        });

        child.once('error', (err) => {
          finish({ ok: false, error: err.message });
        });

        child.once('spawn', () => {
          child.unref();
          finish({ ok: true });
        });
      } catch (err) {
        finish({
          ok: false,
          error: err instanceof Error ? err.message : 'Failed to launch external editor'
        });
      }
    });
  }

  copyPath(filePath: string): { ok: boolean } {
    clipboard.writeText(filePath);
    return { ok: true };
  }

  async pickFiles(win?: BrowserWindow | null): Promise<string[] | null> {
    const options: OpenDialogOptions = {
      title: '选择要导入的文档',
      properties: ['openFile', 'multiSelections'],
      filters: [
        {
          name: '支持的文档与图片 (MD, HTML, PDF, TXT, 图片)',
          extensions: ALL_DIALOG_EXTENSIONS
        },
        { name: 'Markdown', extensions: ['md', 'markdown'] },
        { name: 'HTML', extensions: ['html', 'htm'] },
        { name: 'PDF', extensions: ['pdf'] },
        { name: '纯文本', extensions: ['txt'] },
        { name: '图片 (PNG, BMP, SVG, JPG 等)', extensions: IMAGE_DIALOG_EXTENSIONS }
      ]
    };

    const result = win
      ? await dialog.showOpenDialog(win, options)
      : await dialog.showOpenDialog(options);

    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }
    return result.filePaths;
  }

  async pickSingleFile(
    win?: BrowserWindow | null,
    defaultPath?: string
  ): Promise<string | null> {
    const options: OpenDialogOptions = {
      title: '重新定位文档文件',
      ...(defaultPath ? { defaultPath } : {}),
      properties: ['openFile'],
      filters: [
        {
          name: '支持的文档与图片 (MD, HTML, PDF, TXT, 图片)',
          extensions: ALL_DIALOG_EXTENSIONS
        },
        { name: '所有文件', extensions: ['*'] }
      ]
    };

    const result = win
      ? await dialog.showOpenDialog(win, options)
      : await dialog.showOpenDialog(options);

    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }
    return result.filePaths[0];
  }

  async pickFolder(
    win?: BrowserWindow | null,
    defaultPath?: string
  ): Promise<string | null> {
    const options: OpenDialogOptions = {
      title: '选择目录',
      ...(defaultPath ? { defaultPath } : {}),
      properties: ['openDirectory']
    };

    const result = win
      ? await dialog.showOpenDialog(win, options)
      : await dialog.showOpenDialog(options);

    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }
    return result.filePaths[0];
  }
}
