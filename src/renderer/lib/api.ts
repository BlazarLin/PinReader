import {
  IPC_CHANNELS,
  type AutoFindRequest,
  type ConfirmFolderIngestRequest,
  type CreateDocLinkRequest,
  type CreateNoteRequest,
  type CreateSnapshotRequest,
  type DiffSnapshotRequest,
  type IngestPathsRequest,
  type RelocateDirRequest,
  type RelocateOneRequest,
  type UpdateNoteRequest,
  type UpdateProgressRequest,
  type WatchFolderCreateRequest,
  type WatchFolderUpdateRequest,
  type WorkbenchShortcutAction
} from '@shared/ipc';
import type {
  AiConfig,
  AiQaRequest,
  AppSettings,
  DocumentCategory,
  DocumentListFilter,
  DocumentStatus,
  DocumentUpdateInput,
  NotesListAllFilter,
  SearchQuery,
  SessionState,
  WatchEventPayload
} from '@shared/types';

function bridge() {
  if (!window.workbench) {
    throw new Error('Electron preload bridge (window.workbench) is not available.');
  }
  return window.workbench;
}

export const api = {
  platform: () => window.workbench?.platform ?? 'win32',

  getPathForFile: (file: File): string => bridge().getPathForFile(file),

  onWatchEvent: (listener: (event: WatchEventPayload) => void): (() => void) =>
    bridge().onWatchEvent(listener),

  onShortcutEvent: (listener: (action: WorkbenchShortcutAction) => void): (() => void) =>
    bridge().onShortcutEvent(listener),

  docs: {
    list: (filter?: DocumentListFilter) => bridge().invoke(IPC_CHANNELS.DOCS_LIST, filter),
    get: (id: string) => bridge().invoke(IPC_CHANNELS.DOCS_GET, id),
    update: (id: string, patch: DocumentUpdateInput) =>
      bridge().invoke(IPC_CHANNELS.DOCS_UPDATE, { id, patch }),
    updateStatus: (id: string, status: DocumentStatus) =>
      bridge().invoke(IPC_CHANNELS.DOCS_UPDATE_STATUS, { id, status }),
    updateCategory: (ids: string[], category: DocumentCategory) =>
      bridge().invoke(IPC_CHANNELS.DOCS_UPDATE_CATEGORY, { ids, category }),
    updateProgress: (payload: UpdateProgressRequest) =>
      bridge().invoke(IPC_CHANNELS.DOCS_UPDATE_PROGRESS, payload),
    delete: (id: string, deleteManagedFile = false) =>
      bridge().invoke(IPC_CHANNELS.DOCS_DELETE, { id, deleteManagedFile }),
    deleteBatch: (ids: string[], deleteManagedFiles = false) =>
      bridge().invoke(IPC_CHANNELS.DOCS_DELETE_BATCH, { ids, deleteManagedFiles }),
    moveToManaged: (id: string) => bridge().invoke(IPC_CHANNELS.DOCS_MOVE_TO_MANAGED, { id }),
    directories: () => bridge().invoke(IPC_CHANNELS.DOCS_DIRECTORIES),
    readContent: (id: string, includeBinary = false) =>
      bridge().invoke(IPC_CHANNELS.DOCS_READ_CONTENT, { id, includeBinary })
  },

  ingest: {
    paths: (payload: IngestPathsRequest) => bridge().invoke(IPC_CHANNELS.INGEST_PATHS, payload),
    scanFolder: (dirPath: string, recursive = true) =>
      bridge().invoke(IPC_CHANNELS.INGEST_SCAN_FOLDER, { dirPath, recursive }),
    confirmFolder: (payload: ConfirmFolderIngestRequest) =>
      bridge().invoke(IPC_CHANNELS.INGEST_CONFIRM_FOLDER, payload),
    undoBatch: (documentIds: string[]) =>
      bridge().invoke(IPC_CHANNELS.INGEST_UNDO_BATCH, { documentIds }),
    pickFiles: (category?: DocumentCategory) =>
      bridge().invoke(IPC_CHANNELS.INGEST_PICK_FILES, category ? { category } : undefined),
    pickFolder: () => bridge().invoke(IPC_CHANNELS.INGEST_PICK_FOLDER)
  },

  health: {
    checkAll: () => bridge().invoke(IPC_CHANNELS.HEALTH_CHECK_ALL),
    checkOne: (id: string) => bridge().invoke(IPC_CHANNELS.HEALTH_CHECK_ONE, { id }),
    acknowledgeModified: (id: string, markUnread = false) =>
      bridge().invoke(IPC_CHANNELS.HEALTH_ACKNOWLEDGE_MODIFIED, { id, markUnread }),
    relocateOne: (payload: RelocateOneRequest) =>
      bridge().invoke(IPC_CHANNELS.HEALTH_RELOCATE_ONE, payload),
    relocateDir: (payload: RelocateDirRequest) =>
      bridge().invoke(IPC_CHANNELS.HEALTH_RELOCATE_DIR, payload),
    autoFind: (payload: AutoFindRequest) => bridge().invoke(IPC_CHANNELS.HEALTH_AUTO_FIND, payload)
  },

  system: {
    revealInExplorer: (filePath: string) =>
      bridge().invoke(IPC_CHANNELS.SYSTEM_REVEAL_IN_EXPLORER, { filePath }),
    openExternal: (filePath: string) =>
      bridge().invoke(IPC_CHANNELS.SYSTEM_OPEN_EXTERNAL, { filePath }),
    openInEditor: (filePath: string) =>
      bridge().invoke(IPC_CHANNELS.SYSTEM_OPEN_IN_EDITOR, { filePath }),
    copyPath: (filePath: string) => bridge().invoke(IPC_CHANNELS.SYSTEM_COPY_PATH, { filePath })
  },

  tags: {
    list: () => bridge().invoke(IPC_CHANNELS.TAGS_LIST),
    create: (name: string, color?: string) =>
      bridge().invoke(IPC_CHANNELS.TAGS_CREATE, { name, color }),
    update: (id: string, patch: { name?: string; color?: string }) =>
      bridge().invoke(IPC_CHANNELS.TAGS_UPDATE, { id, ...patch }),
    delete: (id: string) => bridge().invoke(IPC_CHANNELS.TAGS_DELETE, { id }),
    setForDoc: (documentId: string, tagIds: string[]) =>
      bridge().invoke(IPC_CHANNELS.TAGS_SET_FOR_DOC, { documentId, tagIds })
  },

  notes: {
    list: (documentId: string) => bridge().invoke(IPC_CHANNELS.NOTES_LIST, { documentId }),
    listAll: (filter?: NotesListAllFilter) =>
      bridge().invoke(IPC_CHANNELS.NOTES_LIST_ALL, filter),
    create: (payload: CreateNoteRequest) => bridge().invoke(IPC_CHANNELS.NOTES_CREATE, payload),
    update: (payload: UpdateNoteRequest) => bridge().invoke(IPC_CHANNELS.NOTES_UPDATE, payload),
    delete: (id: string) => bridge().invoke(IPC_CHANNELS.NOTES_DELETE, { id })
  },

  search: {
    query: (payload: SearchQuery) => bridge().invoke(IPC_CHANNELS.SEARCH_QUERY, payload),
    reindexAll: () => bridge().invoke(IPC_CHANNELS.SEARCH_REINDEX_ALL),
    reindexOne: (documentId: string) =>
      bridge().invoke(IPC_CHANNELS.SEARCH_REINDEX_ONE, { documentId })
  },

  watch: {
    list: () => bridge().invoke(IPC_CHANNELS.WATCH_LIST),
    add: (payload: WatchFolderCreateRequest) => bridge().invoke(IPC_CHANNELS.WATCH_ADD, payload),
    update: (payload: WatchFolderUpdateRequest) =>
      bridge().invoke(IPC_CHANNELS.WATCH_UPDATE, payload),
    delete: (id: string) => bridge().invoke(IPC_CHANNELS.WATCH_DELETE, { id }),
    scanNow: (id: string) => bridge().invoke(IPC_CHANNELS.WATCH_SCAN_NOW, { id })
  },

  links: {
    listForDoc: (documentId: string) =>
      bridge().invoke(IPC_CHANNELS.LINKS_LIST_FOR_DOC, { documentId }),
    create: (payload: CreateDocLinkRequest) => bridge().invoke(IPC_CHANNELS.LINKS_CREATE, payload),
    delete: (id: string) => bridge().invoke(IPC_CHANNELS.LINKS_DELETE, { id })
  },

  snapshots: {
    list: (documentId: string) => bridge().invoke(IPC_CHANNELS.SNAPSHOTS_LIST, { documentId }),
    create: (payload: CreateSnapshotRequest) =>
      bridge().invoke(IPC_CHANNELS.SNAPSHOTS_CREATE, payload),
    delete: (id: string) => bridge().invoke(IPC_CHANNELS.SNAPSHOTS_DELETE, { id }),
    diff: (payload: DiffSnapshotRequest) => bridge().invoke(IPC_CHANNELS.SNAPSHOTS_DIFF, payload)
  },

  settings: {
    getAll: () => bridge().invoke(IPC_CHANNELS.SETTINGS_GET_ALL),
    update: (patch: Partial<AppSettings>) => bridge().invoke(IPC_CHANNELS.SETTINGS_UPDATE, patch),
    getSession: () => bridge().invoke(IPC_CHANNELS.SETTINGS_GET_SESSION),
    saveSession: (session: SessionState) =>
      bridge().invoke(IPC_CHANNELS.SETTINGS_SAVE_SESSION, session)
  },

  ai: {
    summarize: (documentId: string) => bridge().invoke(IPC_CHANNELS.AI_SUMMARIZE, { documentId }),
    qa: (payload: AiQaRequest) => bridge().invoke(IPC_CHANNELS.AI_QA, payload),
    testConnection: (config?: AiConfig) =>
      bridge().invoke(IPC_CHANNELS.AI_TEST_CONNECTION, config ? { config } : undefined)
  }
};
