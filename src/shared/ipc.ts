import type {
  AiConfig,
  AiQaRequest,
  AiQaResult,
  AiSummaryResult,
  AppSettings,
  DiffResult,
  DirectorySummary,
  DocumentCategory,
  DocumentContentPayload,
  DocumentLink,
  DocumentLinkRelation,
  DocumentListFilter,
  DocumentRecord,
  DocumentSnapshot,
  DocumentStatus,
  DocumentUpdateInput,
  FolderScanEntry,
  HealthReport,
  IngestResult,
  NoteAnchor,
  NotesListAllFilter,
  NoteWithDocument,
  ProgressType,
  ReadingNote,
  ReadingProgress,
  RelocateResult,
  SearchHit,
  SearchQuery,
  SessionState,
  Tag,
  WatchEventPayload,
  WatchFolder
} from './types';

export const IPC_CHANNELS = {
  // Documents CRUD & lifecycle
  DOCS_LIST: 'docs:list',
  DOCS_GET: 'docs:get',
  DOCS_UPDATE: 'docs:update',
  DOCS_UPDATE_STATUS: 'docs:update-status',
  DOCS_UPDATE_CATEGORY: 'docs:update-category',
  DOCS_UPDATE_PROGRESS: 'docs:update-progress',
  DOCS_DELETE: 'docs:delete',
  DOCS_DELETE_BATCH: 'docs:delete-batch',
  DOCS_MOVE_TO_MANAGED: 'docs:move-to-managed',
  DOCS_DIRECTORIES: 'docs:directories',
  DOCS_READ_CONTENT: 'docs:read-content',

  // Drag-and-drop & folder ingestion
  INGEST_PATHS: 'ingest:paths',
  INGEST_SCAN_FOLDER: 'ingest:scan-folder',
  INGEST_CONFIRM_FOLDER: 'ingest:confirm-folder',
  INGEST_UNDO_BATCH: 'ingest:undo-batch',
  INGEST_PICK_FILES: 'ingest:pick-files',
  INGEST_PICK_FOLDER: 'ingest:pick-folder',

  // Health checks, relocation & external OS actions
  HEALTH_CHECK_ALL: 'health:check-all',
  HEALTH_CHECK_ONE: 'health:check-one',
  HEALTH_ACKNOWLEDGE_MODIFIED: 'health:acknowledge-modified',
  HEALTH_RELOCATE_ONE: 'health:relocate-one',
  HEALTH_RELOCATE_DIR: 'health:relocate-dir',
  HEALTH_AUTO_FIND: 'health:auto-find',
  SYSTEM_REVEAL_IN_EXPLORER: 'system:reveal-in-explorer',
  SYSTEM_OPEN_EXTERNAL: 'system:open-external',
  SYSTEM_OPEN_IN_EDITOR: 'system:open-in-editor',
  SYSTEM_COPY_PATH: 'system:copy-path',

  // Tags
  TAGS_LIST: 'tags:list',
  TAGS_CREATE: 'tags:create',
  TAGS_UPDATE: 'tags:update',
  TAGS_DELETE: 'tags:delete',
  TAGS_SET_FOR_DOC: 'tags:set-for-doc',

  // Notes & anchored excerpts
  NOTES_LIST: 'notes:list',
  NOTES_LIST_ALL: 'notes:listAll',
  NOTES_CREATE: 'notes:create',
  NOTES_UPDATE: 'notes:update',
  NOTES_DELETE: 'notes:delete',

  // Full-text search (FTS5)
  SEARCH_QUERY: 'search:query',
  SEARCH_REINDEX_ALL: 'search:reindex-all',
  SEARCH_REINDEX_ONE: 'search:reindex-one',

  // Watch folders & push events
  WATCH_LIST: 'watch:list',
  WATCH_ADD: 'watch:add',
  WATCH_UPDATE: 'watch:update',
  WATCH_DELETE: 'watch:delete',
  WATCH_SCAN_NOW: 'watch:scan-now',
  EVENT_WATCH_UPDATE: 'event:watch-update',
  EVENT_SHORTCUT: 'event:shortcut',

  // Document links (requirement <-> design <-> dev)
  LINKS_LIST_FOR_DOC: 'links:list-for-doc',
  LINKS_CREATE: 'links:create',
  LINKS_DELETE: 'links:delete',

  // Snapshots & Diff
  SNAPSHOTS_LIST: 'snapshots:list',
  SNAPSHOTS_CREATE: 'snapshots:create',
  SNAPSHOTS_DELETE: 'snapshots:delete',
  SNAPSHOTS_DIFF: 'snapshots:diff',

  // Settings & session restore
  SETTINGS_GET_ALL: 'settings:get-all',
  SETTINGS_UPDATE: 'settings:update',
  SETTINGS_GET_SESSION: 'settings:get-session',
  SETTINGS_SAVE_SESSION: 'settings:save-session',

  // Optional AI assistant
  AI_SUMMARIZE: 'ai:summarize',
  AI_QA: 'ai:qa',
  AI_TEST_CONNECTION: 'ai:test-connection'
} as const;

export type IpcChannel = (typeof IPC_CHANNELS)[keyof typeof IPC_CHANNELS];

export type WorkbenchShortcutAction =
  | 'escape'
  | 'toggle-focus-mode'
  | 'toggle-sidebar'
  | 'toggle-search'
  | 'activate-home';

export interface IngestPathsRequest {
  paths: string[];
  category?: DocumentCategory;
  tagIds?: string[];
  resetDuplicateToUnread?: boolean;
}

export interface ConfirmFolderIngestRequest {
  filePaths: string[];
  category?: DocumentCategory;
  tagIds?: string[];
}

export interface UpdateProgressRequest {
  documentId: string;
  progressType: ProgressType;
  progress: ReadingProgress;
  autoMarkReading?: boolean;
}

export interface RelocateOneRequest {
  documentId: string;
  newFilePath?: string; // if omitted, main process opens a native file picker
}

export interface RelocateDirRequest {
  oldDirPath: string;
  newDirPath?: string; // if omitted, main process opens a native folder picker
}

export interface AutoFindRequest {
  documentIds?: string[]; // if omitted, searches all missing docs
  searchRootDir?: string; // if omitted, main process opens a native folder picker
}

export interface CreateNoteRequest {
  documentId: string;
  title?: string;
  content: string;
  anchor?: NoteAnchor | null;
}

export interface UpdateNoteRequest {
  id: string;
  title?: string;
  content?: string;
  anchor?: NoteAnchor | null;
}

export interface WatchFolderCreateRequest {
  dirPath?: string; // if omitted, main process opens a native folder picker
  defaultCategory?: DocumentCategory;
  defaultTagIds?: string[];
  recursive?: boolean;
  enabled?: boolean;
}

export interface WatchFolderUpdateRequest {
  id: string;
  defaultCategory?: DocumentCategory;
  defaultTagIds?: string[];
  recursive?: boolean;
  enabled?: boolean;
}

export interface CreateDocLinkRequest {
  sourceDocId: string;
  targetDocId: string;
  relation: DocumentLinkRelation;
  note?: string;
}

export interface CreateSnapshotRequest {
  documentId: string;
  label?: string;
}

export interface DiffSnapshotRequest {
  documentId: string;
  baseSnapshotId: string;
  targetSnapshotId: string | 'current';
}

export interface IpcContractMap {
  // Documents
  [IPC_CHANNELS.DOCS_LIST]: {
    req: DocumentListFilter | undefined;
    res: DocumentRecord[];
  };
  [IPC_CHANNELS.DOCS_GET]: {
    req: string;
    res: DocumentRecord | null;
  };
  [IPC_CHANNELS.DOCS_UPDATE]: {
    req: { id: string; patch: DocumentUpdateInput };
    res: DocumentRecord | null;
  };
  [IPC_CHANNELS.DOCS_UPDATE_STATUS]: {
    req: { id: string; status: DocumentStatus };
    res: DocumentRecord | null;
  };
  [IPC_CHANNELS.DOCS_UPDATE_CATEGORY]: {
    req: { ids: string[]; category: DocumentCategory };
    res: DocumentRecord[];
  };
  [IPC_CHANNELS.DOCS_UPDATE_PROGRESS]: {
    req: UpdateProgressRequest;
    res: DocumentRecord | null;
  };
  [IPC_CHANNELS.DOCS_DELETE]: {
    req: { id: string; deleteManagedFile?: boolean };
    res: { ok: boolean };
  };
  [IPC_CHANNELS.DOCS_DELETE_BATCH]: {
    req: { ids: string[]; deleteManagedFiles?: boolean };
    res: { deletedCount: number };
  };
  [IPC_CHANNELS.DOCS_MOVE_TO_MANAGED]: {
    req: { id: string };
    res: DocumentRecord | null;
  };
  [IPC_CHANNELS.DOCS_DIRECTORIES]: {
    req: void;
    res: DirectorySummary[];
  };
  [IPC_CHANNELS.DOCS_READ_CONTENT]: {
    req: { id: string; includeBinary?: boolean };
    res: DocumentContentPayload;
  };

  // Ingest
  [IPC_CHANNELS.INGEST_PATHS]: {
    req: IngestPathsRequest;
    res: IngestResult;
  };
  [IPC_CHANNELS.INGEST_SCAN_FOLDER]: {
    req: { dirPath: string; recursive?: boolean };
    res: { dirPath: string; entries: FolderScanEntry[] };
  };
  [IPC_CHANNELS.INGEST_CONFIRM_FOLDER]: {
    req: ConfirmFolderIngestRequest;
    res: IngestResult;
  };
  [IPC_CHANNELS.INGEST_UNDO_BATCH]: {
    req: { documentIds: string[] };
    res: { removedCount: number };
  };
  [IPC_CHANNELS.INGEST_PICK_FILES]: {
    req: { category?: DocumentCategory } | undefined;
    res: IngestResult | null;
  };
  [IPC_CHANNELS.INGEST_PICK_FOLDER]: {
    req: void;
    res: { dirPath: string; entries: FolderScanEntry[] } | null;
  };

  // Health & system actions
  [IPC_CHANNELS.HEALTH_CHECK_ALL]: {
    req: void;
    res: HealthReport;
  };
  [IPC_CHANNELS.HEALTH_CHECK_ONE]: {
    req: { id: string };
    res: DocumentRecord | null;
  };
  [IPC_CHANNELS.HEALTH_ACKNOWLEDGE_MODIFIED]: {
    req: { id: string; markUnread?: boolean };
    res: DocumentRecord | null;
  };
  [IPC_CHANNELS.HEALTH_RELOCATE_ONE]: {
    req: RelocateOneRequest;
    res: RelocateResult;
  };
  [IPC_CHANNELS.HEALTH_RELOCATE_DIR]: {
    req: RelocateDirRequest;
    res: RelocateResult;
  };
  [IPC_CHANNELS.HEALTH_AUTO_FIND]: {
    req: AutoFindRequest;
    res: RelocateResult;
  };
  [IPC_CHANNELS.SYSTEM_REVEAL_IN_EXPLORER]: {
    req: { filePath: string };
    res: { ok: boolean };
  };
  [IPC_CHANNELS.SYSTEM_OPEN_EXTERNAL]: {
    req: { filePath: string };
    res: { ok: boolean; error?: string };
  };
  [IPC_CHANNELS.SYSTEM_OPEN_IN_EDITOR]: {
    req: { filePath: string };
    res: { ok: boolean; error?: string };
  };
  [IPC_CHANNELS.SYSTEM_COPY_PATH]: {
    req: { filePath: string };
    res: { ok: boolean };
  };

  // Tags
  [IPC_CHANNELS.TAGS_LIST]: {
    req: void;
    res: Tag[];
  };
  [IPC_CHANNELS.TAGS_CREATE]: {
    req: { name: string; color?: string };
    res: Tag;
  };
  [IPC_CHANNELS.TAGS_UPDATE]: {
    req: { id: string; name?: string; color?: string };
    res: Tag | null;
  };
  [IPC_CHANNELS.TAGS_DELETE]: {
    req: { id: string };
    res: { ok: boolean };
  };
  [IPC_CHANNELS.TAGS_SET_FOR_DOC]: {
    req: { documentId: string; tagIds: string[] };
    res: DocumentRecord | null;
  };

  // Notes
  [IPC_CHANNELS.NOTES_LIST]: {
    req: { documentId: string };
    res: ReadingNote[];
  };
  [IPC_CHANNELS.NOTES_LIST_ALL]: {
    req: NotesListAllFilter | undefined;
    res: NoteWithDocument[];
  };
  [IPC_CHANNELS.NOTES_CREATE]: {
    req: CreateNoteRequest;
    res: ReadingNote;
  };
  [IPC_CHANNELS.NOTES_UPDATE]: {
    req: UpdateNoteRequest;
    res: ReadingNote | null;
  };
  [IPC_CHANNELS.NOTES_DELETE]: {
    req: { id: string };
    res: { ok: boolean };
  };

  // Search
  [IPC_CHANNELS.SEARCH_QUERY]: {
    req: SearchQuery;
    res: SearchHit[];
  };
  [IPC_CHANNELS.SEARCH_REINDEX_ALL]: {
    req: void;
    res: { indexedCount: number; failedCount: number };
  };
  [IPC_CHANNELS.SEARCH_REINDEX_ONE]: {
    req: { documentId: string };
    res: { ok: boolean };
  };

  // Watch folders
  [IPC_CHANNELS.WATCH_LIST]: {
    req: void;
    res: WatchFolder[];
  };
  [IPC_CHANNELS.WATCH_ADD]: {
    req: WatchFolderCreateRequest;
    res: WatchFolder | null;
  };
  [IPC_CHANNELS.WATCH_UPDATE]: {
    req: WatchFolderUpdateRequest;
    res: WatchFolder | null;
  };
  [IPC_CHANNELS.WATCH_DELETE]: {
    req: { id: string };
    res: { ok: boolean };
  };
  [IPC_CHANNELS.WATCH_SCAN_NOW]: {
    req: { id: string };
    res: IngestResult;
  };

  // Links
  [IPC_CHANNELS.LINKS_LIST_FOR_DOC]: {
    req: { documentId: string };
    res: DocumentLink[];
  };
  [IPC_CHANNELS.LINKS_CREATE]: {
    req: CreateDocLinkRequest;
    res: DocumentLink;
  };
  [IPC_CHANNELS.LINKS_DELETE]: {
    req: { id: string };
    res: { ok: boolean };
  };

  // Snapshots & Diff
  [IPC_CHANNELS.SNAPSHOTS_LIST]: {
    req: { documentId: string };
    res: DocumentSnapshot[];
  };
  [IPC_CHANNELS.SNAPSHOTS_CREATE]: {
    req: CreateSnapshotRequest;
    res: DocumentSnapshot;
  };
  [IPC_CHANNELS.SNAPSHOTS_DELETE]: {
    req: { id: string };
    res: { ok: boolean };
  };
  [IPC_CHANNELS.SNAPSHOTS_DIFF]: {
    req: DiffSnapshotRequest;
    res: DiffResult;
  };

  // Settings & Session
  [IPC_CHANNELS.SETTINGS_GET_ALL]: {
    req: void;
    res: AppSettings;
  };
  [IPC_CHANNELS.SETTINGS_UPDATE]: {
    req: Partial<AppSettings>;
    res: AppSettings;
  };
  [IPC_CHANNELS.SETTINGS_GET_SESSION]: {
    req: void;
    res: SessionState;
  };
  [IPC_CHANNELS.SETTINGS_SAVE_SESSION]: {
    req: SessionState;
    res: SessionState;
  };

  // AI
  [IPC_CHANNELS.AI_SUMMARIZE]: {
    req: { documentId: string };
    res: AiSummaryResult;
  };
  [IPC_CHANNELS.AI_QA]: {
    req: AiQaRequest;
    res: AiQaResult;
  };
  [IPC_CHANNELS.AI_TEST_CONNECTION]: {
    req: { config?: AiConfig } | undefined;
    res: { ok: boolean; message: string };
  };
}

export type IpcInvokeChannel = keyof IpcContractMap;

export interface WorkbenchBridge {
  invoke<K extends IpcInvokeChannel>(
    channel: K,
    ...args: IpcContractMap[K]['req'] extends void ? [] : [payload: IpcContractMap[K]['req']]
  ): Promise<IpcContractMap[K]['res']>;
  getPathForFile(file: File): string;
  onWatchEvent(listener: (event: WatchEventPayload) => void): () => void;
  onShortcutEvent(listener: (action: WorkbenchShortcutAction) => void): () => void;
  platform: string;
}
