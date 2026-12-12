import { ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from 'electron';
import {
  IPC_CHANNELS,
  type IpcContractMap,
  type IpcInvokeChannel
} from '@shared/ipc';
import type { WorkbenchDatabase } from '../db';
import { AiService } from '../services/aiService';
import { HealthService } from '../services/healthService';
import { IngestService } from '../services/ingestService';
import { SearchService } from '../services/searchService';
import { SnapshotService } from '../services/snapshotService';
import { SystemService } from '../services/systemService';
import { WatchService } from '../services/watchService';

export interface IpcRegistrationContext {
  db: WorkbenchDatabase;
  userDataDir: string;
  getMainWindow: () => BrowserWindow | null;
}

type IpcHandlerTable = {
  [K in IpcInvokeChannel]: IpcContractMap[K]['req'] extends void
    ? (event: IpcMainInvokeEvent) => Promise<IpcContractMap[K]['res']> | IpcContractMap[K]['res']
    : (
        event: IpcMainInvokeEvent,
        payload: IpcContractMap[K]['req']
      ) => Promise<IpcContractMap[K]['res']> | IpcContractMap[K]['res'];
};

export interface WorkbenchServices {
  searchService: SearchService;
  ingestService: IngestService;
  healthService: HealthService;
  systemService: SystemService;
  watchService: WatchService;
  snapshotService: SnapshotService;
  aiService: AiService;
}

export function createWorkbenchServices(ctx: IpcRegistrationContext): WorkbenchServices {
  const { db, userDataDir, getMainWindow } = ctx;

  const searchService = new SearchService(db);
  const indexDoc = async (documentId: string): Promise<void> => {
    await searchService.indexDocument(documentId);
  };

  const ingestService = new IngestService(db, userDataDir, indexDoc);
  const healthService = new HealthService(db, indexDoc);
  const systemService = new SystemService(db);
  const snapshotService = new SnapshotService(db);
  const aiService = new AiService(db);

  const watchService = new WatchService({
    db,
    ingestService,
    healthService,
    onWatchEvent: (payload) => {
      const win = getMainWindow();
      if (win && !win.isDestroyed()) {
        win.webContents.send(IPC_CHANNELS.EVENT_WATCH_UPDATE, payload);
      }
    }
  });

  return {
    searchService,
    ingestService,
    healthService,
    systemService,
    watchService,
    snapshotService,
    aiService
  };
}

/**
 * Central registration hook for all main-process IPC handlers.
 * Registers all invoke channels defined in IpcContractMap and starts folder watchers.
 */
export function registerIpcHandlers(ctx: IpcRegistrationContext): () => void {
  const { db, getMainWindow } = ctx;
  const services = createWorkbenchServices(ctx);
  const {
    searchService,
    ingestService,
    healthService,
    systemService,
    watchService,
    snapshotService,
    aiService
  } = services;

  const handlers: IpcHandlerTable = {
    // Documents CRUD & lifecycle
    [IPC_CHANNELS.DOCS_LIST]: (_event, filter) => db.documents.list(filter ?? {}),
    [IPC_CHANNELS.DOCS_GET]: (_event, id) => db.documents.getById(id),
    [IPC_CHANNELS.DOCS_UPDATE]: async (_event, { id, patch }) => {
      const updated = db.documents.update(id, patch);
      if (updated) {
        await searchService.indexDocument(updated.id);
      }
      return updated;
    },
    [IPC_CHANNELS.DOCS_UPDATE_STATUS]: (_event, { id, status }) =>
      db.documents.updateStatus(id, status),
    [IPC_CHANNELS.DOCS_UPDATE_CATEGORY]: (_event, { ids, category }) =>
      db.documents.updateCategoryBatch(ids, category),
    [IPC_CHANNELS.DOCS_UPDATE_PROGRESS]: (
      _event,
      { documentId, progressType, progress, autoMarkReading }
    ) => db.documents.updateProgress(documentId, progressType, progress, autoMarkReading),
    [IPC_CHANNELS.DOCS_DELETE]: (_event, { id, deleteManagedFile }) =>
      ingestService.deleteDocument(id, deleteManagedFile),
    [IPC_CHANNELS.DOCS_DELETE_BATCH]: (_event, { ids, deleteManagedFiles }) =>
      ingestService.deleteDocumentBatch(ids, deleteManagedFiles),
    [IPC_CHANNELS.DOCS_MOVE_TO_MANAGED]: (_event, { id }) =>
      ingestService.adoptToManagedStorage(id),
    [IPC_CHANNELS.DOCS_DIRECTORIES]: () => db.documents.listDirectories(),
    [IPC_CHANNELS.DOCS_READ_CONTENT]: (_event, { id, includeBinary }) =>
      ingestService.readDocumentContent(id, includeBinary),

    // Drag-and-drop & folder ingestion
    [IPC_CHANNELS.INGEST_PATHS]: (_event, req) => ingestService.ingestPaths(req),
    [IPC_CHANNELS.INGEST_SCAN_FOLDER]: (_event, { dirPath, recursive }) =>
      ingestService.scanFolder(dirPath, recursive),
    [IPC_CHANNELS.INGEST_CONFIRM_FOLDER]: (_event, req) =>
      ingestService.confirmFolderIngest(req),
    [IPC_CHANNELS.INGEST_UNDO_BATCH]: (_event, { documentIds }) =>
      ingestService.undoBatch(documentIds),
    [IPC_CHANNELS.INGEST_PICK_FILES]: async (_event, req) => {
      const picked = await systemService.pickFiles(getMainWindow());
      if (!picked || picked.length === 0) return null;
      return ingestService.ingestPaths({
        paths: picked,
        category: req?.category
      });
    },
    [IPC_CHANNELS.INGEST_PICK_FOLDER]: async () => {
      const pickedDir = await systemService.pickFolder(getMainWindow());
      if (!pickedDir) return null;
      return ingestService.scanFolder(pickedDir, true);
    },

    // Health checks, relocation & external OS actions
    [IPC_CHANNELS.HEALTH_CHECK_ALL]: () => healthService.checkAll(),
    [IPC_CHANNELS.HEALTH_CHECK_ONE]: (_event, { id }) => healthService.checkOne(id),
    [IPC_CHANNELS.HEALTH_ACKNOWLEDGE_MODIFIED]: (_event, { id, markUnread }) =>
      healthService.acknowledgeModified(id, markUnread),
    [IPC_CHANNELS.HEALTH_RELOCATE_ONE]: async (_event, req) => {
      let targetPath = req.newFilePath;
      if (!targetPath) {
        const doc = db.documents.getById(req.documentId);
        targetPath =
          (await systemService.pickSingleFile(getMainWindow(), doc?.dirPath)) ?? undefined;
        if (!targetPath) {
          return { updated: [], failed: [] };
        }
      }
      return healthService.relinkSingle(req.documentId, targetPath);
    },
    [IPC_CHANNELS.HEALTH_RELOCATE_DIR]: async (_event, req) => {
      let newDirPath = req.newDirPath;
      if (!newDirPath) {
        newDirPath =
          (await systemService.pickFolder(getMainWindow(), req.oldDirPath)) ?? undefined;
        if (!newDirPath) {
          return { updated: [], failed: [] };
        }
      }
      return healthService.relinkBatchByDir(req.oldDirPath, newDirPath);
    },
    [IPC_CHANNELS.HEALTH_AUTO_FIND]: async (_event, req) => {
      let searchRootDir = req.searchRootDir;
      if (!searchRootDir) {
        searchRootDir = (await systemService.pickFolder(getMainWindow())) ?? undefined;
        if (!searchRootDir) {
          return { updated: [], failed: [] };
        }
      }
      return healthService.recoverByFingerprint(searchRootDir, req.documentIds);
    },
    [IPC_CHANNELS.SYSTEM_REVEAL_IN_EXPLORER]: (_event, { filePath }) =>
      systemService.showInExplorer(filePath),
    [IPC_CHANNELS.SYSTEM_OPEN_EXTERNAL]: (_event, { filePath }) =>
      systemService.openExternal(filePath),
    [IPC_CHANNELS.SYSTEM_OPEN_IN_EDITOR]: (_event, { filePath }) =>
      systemService.openInEditor(filePath),
    [IPC_CHANNELS.SYSTEM_COPY_PATH]: (_event, { filePath }) =>
      systemService.copyPath(filePath),

    // Tags
    [IPC_CHANNELS.TAGS_LIST]: () => db.tags.list(),
    [IPC_CHANNELS.TAGS_CREATE]: (_event, { name, color }) => db.tags.create(name, color),
    [IPC_CHANNELS.TAGS_UPDATE]: async (_event, { id, name, color }) => {
      const updated = db.tags.update(id, { name, color });
      if (updated) {
        const affectedDocs = db.documents.list({ tagIds: [id] });
        for (const doc of affectedDocs) {
          await searchService.indexDocument(doc.id);
        }
      }
      return updated;
    },
    [IPC_CHANNELS.TAGS_DELETE]: async (_event, { id }) => {
      const affectedDocs = db.documents.list({ tagIds: [id] });
      const ok = db.tags.delete(id);
      if (ok) {
        for (const doc of affectedDocs) {
          await searchService.indexDocument(doc.id);
        }
      }
      return { ok };
    },
    [IPC_CHANNELS.TAGS_SET_FOR_DOC]: async (_event, { documentId, tagIds }) => {
      const existing = db.documents.getById(documentId);
      if (!existing) return null;
      db.tags.setTagsForDocument(documentId, tagIds);
      await searchService.indexDocument(documentId);
      return db.documents.getById(documentId);
    },

    // Notes & anchored excerpts
    [IPC_CHANNELS.NOTES_LIST]: (_event, { documentId }) =>
      db.notes.listByDocument(documentId),
    [IPC_CHANNELS.NOTES_LIST_ALL]: (_event, filter) =>
      db.notes.listAll(filter ?? {}),
    [IPC_CHANNELS.NOTES_CREATE]: async (_event, req) => {
      const created = db.notes.create(req);
      await searchService.indexDocument(req.documentId);
      return created;
    },
    [IPC_CHANNELS.NOTES_UPDATE]: async (_event, req) => {
      const updated = db.notes.update(req);
      if (updated) {
        await searchService.indexDocument(updated.documentId);
      }
      return updated;
    },
    [IPC_CHANNELS.NOTES_DELETE]: async (_event, { id }) => {
      const existing = db.notes.getById(id);
      const ok = db.notes.delete(id);
      if (ok && existing) {
        await searchService.indexDocument(existing.documentId);
      }
      return { ok };
    },

    // Full-text search (FTS5)
    [IPC_CHANNELS.SEARCH_QUERY]: (_event, query) => searchService.search(query),
    [IPC_CHANNELS.SEARCH_REINDEX_ALL]: () => searchService.reindexAll(),
    [IPC_CHANNELS.SEARCH_REINDEX_ONE]: async (_event, { documentId }) => ({
      ok: await searchService.indexDocument(documentId)
    }),

    // Watch folders
    [IPC_CHANNELS.WATCH_LIST]: () => watchService.list(),
    [IPC_CHANNELS.WATCH_ADD]: async (_event, req) => {
      let dirPath = req.dirPath;
      if (!dirPath) {
        dirPath = (await systemService.pickFolder(getMainWindow())) ?? undefined;
        if (!dirPath) return null;
      }
      return watchService.add({
        dirPath,
        defaultCategory: req.defaultCategory,
        defaultTagIds: req.defaultTagIds,
        recursive: req.recursive,
        enabled: req.enabled
      });
    },
    [IPC_CHANNELS.WATCH_UPDATE]: (_event, req) => watchService.update(req),
    [IPC_CHANNELS.WATCH_DELETE]: async (_event, { id }) => ({
      ok: await watchService.remove(id)
    }),
    [IPC_CHANNELS.WATCH_SCAN_NOW]: (_event, { id }) => watchService.scanNow(id),

    // Document links
    [IPC_CHANNELS.LINKS_LIST_FOR_DOC]: (_event, { documentId }) =>
      db.links.listForDocument(documentId),
    [IPC_CHANNELS.LINKS_CREATE]: (_event, req) => db.links.create(req),
    [IPC_CHANNELS.LINKS_DELETE]: (_event, { id }) => ({ ok: db.links.delete(id) }),

    // Snapshots & Diff
    [IPC_CHANNELS.SNAPSHOTS_LIST]: (_event, { documentId }) =>
      snapshotService.list(documentId),
    [IPC_CHANNELS.SNAPSHOTS_CREATE]: (_event, { documentId, label }) =>
      snapshotService.create(documentId, label),
    [IPC_CHANNELS.SNAPSHOTS_DELETE]: (_event, { id }) => ({
      ok: snapshotService.delete(id)
    }),
    [IPC_CHANNELS.SNAPSHOTS_DIFF]: (_event, req) => snapshotService.diff(req),

    // Settings & session restore
    [IPC_CHANNELS.SETTINGS_GET_ALL]: () => db.settings.getAll(),
    [IPC_CHANNELS.SETTINGS_UPDATE]: (_event, patch) => db.settings.update(patch),
    [IPC_CHANNELS.SETTINGS_GET_SESSION]: () => db.settings.getSession(),
    [IPC_CHANNELS.SETTINGS_SAVE_SESSION]: (_event, session) =>
      db.settings.saveSession(session),

    // Optional AI assistant
    [IPC_CHANNELS.AI_SUMMARIZE]: (_event, { documentId }) =>
      aiService.summarizeAndTriage(documentId),
    [IPC_CHANNELS.AI_QA]: (_event, req) => aiService.askDocument(req),
    [IPC_CHANNELS.AI_TEST_CONNECTION]: (_event, req) =>
      aiService.testConnection(req?.config)
  };

  const registeredChannels = Object.keys(handlers) as IpcInvokeChannel[];
  for (const channel of registeredChannels) {
    ipcMain.removeHandler(channel);
    const handler = handlers[channel] as (
      event: IpcMainInvokeEvent,
      ...args: unknown[]
    ) => unknown;
    ipcMain.handle(channel, handler);
  }

  void watchService.syncWatchers();

  return () => {
    void watchService.dispose();
    for (const channel of registeredChannels) {
      ipcMain.removeHandler(channel);
    }
  };
}
