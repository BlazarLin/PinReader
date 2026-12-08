import chokidar, { type FSWatcher } from 'chokidar';
import { existsSync } from 'fs';
import { resolve } from 'path';
import type { WatchFolderUpdateRequest } from '@shared/ipc';
import type {
  DocumentCategory,
  IngestResult,
  WatchEventPayload,
  WatchFolder
} from '@shared/types';
import type { WorkbenchDatabase } from '../db';
import { isSupportedDocumentFile, shouldIgnoreRelativePath } from './fileUtils';
import type { HealthService } from './healthService';
import type { IngestService } from './ingestService';

export interface WatchServiceOptions {
  db: WorkbenchDatabase;
  ingestService: IngestService;
  healthService: HealthService;
  onWatchEvent?: (payload: WatchEventPayload) => void;
}

interface ActiveWatcherEntry {
  folder: WatchFolder;
  watcher: FSWatcher;
  readyPromise: Promise<void>;
}

export class WatchService {
  private readonly db: WorkbenchDatabase;
  private readonly ingestService: IngestService;
  private readonly healthService: HealthService;
  private readonly onWatchEvent?: (payload: WatchEventPayload) => void;
  private readonly watchers = new Map<string, ActiveWatcherEntry>();
  private disposed = false;

  constructor(options: WatchServiceOptions) {
    this.db = options.db;
    this.ingestService = options.ingestService;
    this.healthService = options.healthService;
    this.onWatchEvent = options.onWatchEvent;
  }

  list(): WatchFolder[] {
    return this.db.watchFolders.list();
  }

  async add(input: {
    dirPath: string;
    defaultCategory?: DocumentCategory;
    defaultTagIds?: string[];
    recursive?: boolean;
    enabled?: boolean;
  }): Promise<WatchFolder> {
    const folder = this.db.watchFolders.create({
      dirPath: resolve(input.dirPath),
      defaultCategory: input.defaultCategory,
      defaultTagIds: input.defaultTagIds,
      recursive: input.recursive,
      enabled: input.enabled
    });
    await this.syncWatchers();
    return folder;
  }

  async update(input: WatchFolderUpdateRequest): Promise<WatchFolder | null> {
    const updated = this.db.watchFolders.update(input);
    if (!updated) return null;
    await this.syncWatchers();
    return updated;
  }

  async remove(id: string): Promise<boolean> {
    const deleted = this.db.watchFolders.delete(id);
    await this.stopWatcher(id);
    return deleted;
  }

  async scanNow(id: string): Promise<IngestResult> {
    const folder = this.db.watchFolders.getById(id);
    if (!folder) {
      throw new Error(`Watch folder not found: ${id}`);
    }

    const scanned = this.ingestService.scanFolder(folder.dirPath, folder.recursive);
    const result = await this.ingestService.ingestPaths({
      paths: scanned.entries.map((entry) => entry.filePath),
      category: folder.defaultCategory,
      tagIds: folder.defaultTagIds
    });

    this.db.watchFolders.update({
      id: folder.id,
      lastScanAt: Date.now()
    });

    for (const addedDoc of result.added) {
      this.emit({
        watchFolderId: folder.id,
        eventType: 'added',
        filePath: addedDoc.filePath,
        document: addedDoc
      });
    }

    return result;
  }

  async syncWatchers(): Promise<void> {
    if (this.disposed) return;

    const folders = this.db.watchFolders.list();
    const desiredIds = new Set<string>();

    for (const folder of folders) {
      if (!folder.enabled) {
        await this.stopWatcher(folder.id);
        continue;
      }

      desiredIds.add(folder.id);
      const existing = this.watchers.get(folder.id);

      if (existing) {
        const needsRestart =
          existing.folder.dirPath !== folder.dirPath ||
          existing.folder.recursive !== folder.recursive;
        if (!needsRestart) {
          existing.folder = folder;
          continue;
        }
        await this.stopWatcher(folder.id);
      }

      this.startWatcher(folder);
    }

    for (const activeId of Array.from(this.watchers.keys())) {
      if (!desiredIds.has(activeId)) {
        await this.stopWatcher(activeId);
      }
    }
  }

  async waitForWatcherReady(folderId: string): Promise<void> {
    const active = this.watchers.get(folderId);
    if (active) {
      await active.readyPromise;
    }
  }

  async dispose(): Promise<void> {
    this.disposed = true;
    const ids = Array.from(this.watchers.keys());
    await Promise.all(ids.map((id) => this.stopWatcher(id)));
  }

  private emit(payload: WatchEventPayload): void {
    try {
      this.onWatchEvent?.(payload);
    } catch {
      // Never let listener errors crash background watcher
    }
  }

  private startWatcher(folder: WatchFolder): void {
    if (!existsSync(folder.dirPath)) {
      return;
    }

    const rootDir = resolve(folder.dirPath);
    const watcher = chokidar.watch(rootDir, {
      ignoreInitial: true,
      persistent: true,
      depth: folder.recursive ? undefined : 0,
      awaitWriteFinish: {
        stabilityThreshold: 150,
        pollInterval: 40
      },
      ignored: (targetPath: string) => shouldIgnoreRelativePath(rootDir, targetPath)
    });

    let resolveReady!: () => void;
    const readyPromise = new Promise<void>((res) => {
      resolveReady = res;
    });

    const entry: ActiveWatcherEntry = {
      folder,
      watcher,
      readyPromise
    };
    this.watchers.set(folder.id, entry);

    watcher.on('ready', () => {
      resolveReady();
    });

    watcher.on('error', () => {
      resolveReady();
    });

    watcher.on('add', (filePath: string) => {
      if (this.disposed) return;
      if (!isSupportedDocumentFile(filePath)) return;
      void this.handleFileAdded(entry, filePath);
    });

    watcher.on('change', (filePath: string) => {
      if (this.disposed) return;
      if (!isSupportedDocumentFile(filePath)) return;
      this.handleFileChanged(entry, filePath);
    });

    watcher.on('unlink', (filePath: string) => {
      if (this.disposed) return;
      if (!isSupportedDocumentFile(filePath)) return;
      this.handleFileRemoved(entry, filePath);
    });
  }

  private async handleFileAdded(entry: ActiveWatcherEntry, filePath: string): Promise<void> {
    try {
      const currentFolder = entry.folder;
      const result = await this.ingestService.ingestPaths({
        paths: [filePath],
        category: currentFolder.defaultCategory,
        tagIds: currentFolder.defaultTagIds
      });

      this.db.watchFolders.update({
        id: currentFolder.id,
        lastScanAt: Date.now()
      });

      const addedDoc = result.added[0];
      if (addedDoc) {
        this.emit({
          watchFolderId: currentFolder.id,
          eventType: 'added',
          filePath: addedDoc.filePath,
          document: addedDoc
        });
      }
    } catch {
      // Swallow transient filesystem race errors during watching
    }
  }

  private handleFileChanged(entry: ActiveWatcherEntry, filePath: string): void {
    try {
      const existing = this.db.documents.getByPath(filePath);
      if (!existing) return;
      const checked = this.healthService.checkOne(existing.id) ?? existing;
      this.emit({
        watchFolderId: entry.folder.id,
        eventType: 'changed',
        filePath: checked.filePath,
        document: checked
      });
    } catch {
      // Swallow transient watcher errors
    }
  }

  private handleFileRemoved(entry: ActiveWatcherEntry, filePath: string): void {
    try {
      const existing = this.db.documents.getByPath(filePath);
      if (!existing) return;
      const updated =
        this.db.documents.update(existing.id, { linkStatus: 'missing' }) ?? existing;
      this.emit({
        watchFolderId: entry.folder.id,
        eventType: 'removed',
        filePath: updated.filePath,
        document: updated
      });
    } catch {
      // Swallow transient watcher errors
    }
  }

  private async stopWatcher(folderId: string): Promise<void> {
    const existing = this.watchers.get(folderId);
    if (!existing) return;
    this.watchers.delete(folderId);
    try {
      await existing.watcher.close();
    } catch {
      // Ignore close errors
    }
  }
}
