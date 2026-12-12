import { create } from 'zustand';
import { api } from '@renderer/lib/api';
import type { WatchFolderCreateRequest, WatchFolderUpdateRequest } from '@shared/ipc';
import {
  DEFAULT_APP_SETTINGS,
  type AppSettings,
  type DirectorySummary,
  type DocumentCategory,
  type DocumentFileType,
  type DocumentRecord,
  type DocumentStatus,
  type DocumentUpdateInput,
  type FolderScanEntry,
  type HealthReport,
  type IngestResult,
  type NoteAnchor,
  type ReaderTabState,
  type SessionState,
  type Tag,
  type WatchEventPayload,
  type WatchFolder
} from '@shared/types';

export type SidebarView = 'home' | 'all' | 'pinned' | 'done' | 'archived' | 'missing' | 'notes';

export interface WorkbenchFilters {
  category: DocumentCategory | 'all';
  fileType: DocumentFileType | 'all';
  tagId: string | null;
  dirPath: string | null;
  query: string;
}

export interface FocusAnchorState {
  docId: string;
  anchor: NoteAnchor;
  nonce: number;
}

export interface FolderImportState {
  dirPath: string;
  entries: FolderScanEntry[];
}

export type ToastTone = 'info' | 'success' | 'warning' | 'error';

export interface ToastAction {
  label: string;
  variant?: 'primary' | 'secondary' | 'danger' | 'chip';
  onClick: () => void | Promise<void>;
}

export interface WorkbenchToast {
  id: string;
  tone: ToastTone;
  title: string;
  description?: string;
  durationMs?: number;
  actions?: ToastAction[];
  createdAt: number;
}

const DEFAULT_FILTERS: WorkbenchFilters = {
  category: 'all',
  fileType: 'all',
  tagId: null,
  dirPath: null,
  query: ''
};

let sessionSaveTimer: ReturnType<typeof setTimeout> | null = null;
let watchUnsubscribe: (() => void) | null = null;
const toastTimers = new Map<string, ReturnType<typeof setTimeout>>();

function createToastId(): string {
  return `toast_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function buildDirectoriesFromDocuments(docs: DocumentRecord[]): DirectorySummary[] {
  const map = new Map<string, { count: number; unreadCount: number }>();
  for (const doc of docs) {
    if (!doc.dirPath) continue;
    const prev = map.get(doc.dirPath) ?? { count: 0, unreadCount: 0 };
    prev.count += 1;
    if (doc.status === 'unread') prev.unreadCount += 1;
    map.set(doc.dirPath, prev);
  }
  return Array.from(map.entries())
    .map(([dirPath, counts]) => ({ dirPath, ...counts }))
    .sort((a, b) => b.count - a.count || a.dirPath.localeCompare(b.dirPath));
}

function upsertDocInList(list: DocumentRecord[], next: DocumentRecord): DocumentRecord[] {
  const index = list.findIndex((item) => item.id === next.id);
  if (index === -1) {
    return [next, ...list];
  }
  const copy = list.slice();
  copy[index] = next;
  return copy;
}

function clampSplitRatio(ratio: number): number {
  return Math.max(25, Math.min(75, Math.round(ratio)));
}

function resolveNextLastActiveDocTabId(
  currentLast: string | null,
  activeTabId: 'home' | string,
  tabs: ReaderTabState[],
  preferredFallback?: string | null
): string | null {
  if (activeTabId !== 'home') {
    return activeTabId;
  }
  if (currentLast && tabs.some((t) => t.documentId === currentLast)) {
    return currentLast;
  }
  if (preferredFallback && tabs.some((t) => t.documentId === preferredFallback)) {
    return preferredFallback;
  }
  return tabs[tabs.length - 1]?.documentId ?? null;
}

export interface WorkbenchStoreState {
  // Core domain data
  documents: DocumentRecord[];
  tags: Tag[];
  directories: DirectorySummary[];
  watchFolders: WatchFolder[];
  settings: AppSettings;
  healthReport: HealthReport | null;
  notesRevision: number;
  totalNotesCount: number;

  // Lifecycle flags
  loading: boolean;
  initialized: boolean;
  healthChecking: boolean;

  // Navigation & filters
  sidebarView: SidebarView;
  sidebarCollapsed: boolean;
  readingSidebarOpen: boolean;
  readerFocusMode: boolean;
  filters: WorkbenchFilters;

  // Multi-tab & split pane state
  tabs: ReaderTabState[];
  activeTabId: 'home' | string;
  lastActiveDocTabId: string | null;
  splitDocId: string | null;
  splitRatio: number;
  focusAnchor: FocusAnchorState | null;

  // Modals & transient UI
  searchModalOpen: boolean;
  healthModalOpen: boolean;
  healthModalFocusDocId: string | null;
  watchModalOpen: boolean;
  settingsModalOpen: boolean;
  folderImportState: FolderImportState | null;
  toasts: WorkbenchToast[];

  // Initialization & persistence
  initialize: () => Promise<void>;
  dispose: () => void;
  scheduleSessionPersist: () => void;

  // Data refresh
  refreshDocuments: () => Promise<void>;
  refreshTags: () => Promise<void>;
  refreshWatchFolders: () => Promise<void>;
  refreshDirectories: () => Promise<void>;
  refreshNotesCount: () => Promise<void>;
  bumpNotesRevision: () => void;

  // Navigation & filtering
  setSidebarView: (view: SidebarView) => void;
  toggleSidebar: () => void;
  setReadingSidebarOpen: (open: boolean) => void;
  toggleReadingSidebar: () => void;
  toggleReaderFocusMode: () => void;
  setReaderFocusMode: (value: boolean) => void;
  setFilter: (patch: Partial<WorkbenchFilters>) => void;
  resetFilters: () => void;

  // Document actions
  upsertDocument: (doc: DocumentRecord) => void;
  updateDocumentStatus: (id: string, status: DocumentStatus) => Promise<DocumentRecord | null>;
  updateDocumentCategory: (ids: string[], category: DocumentCategory) => Promise<DocumentRecord[]>;
  updateDocumentMeta: (id: string, patch: DocumentUpdateInput) => Promise<DocumentRecord | null>;
  moveDocumentToManaged: (id: string) => Promise<DocumentRecord | null>;
  deleteDocument: (id: string, deleteManagedFile?: boolean) => Promise<boolean>;
  setDocumentTags: (documentId: string, tagIds: string[]) => Promise<DocumentRecord | null>;

  // Tag actions
  createTag: (name: string, color?: string) => Promise<Tag | null>;
  deleteTag: (id: string) => Promise<boolean>;

  // Ingest actions
  handleIngestResult: (result: IngestResult, sourceLabel?: string) => void;
  ingestPaths: (
    paths: string[],
    options?: {
      category?: DocumentCategory;
      tagIds?: string[];
      resetDuplicateToUnread?: boolean;
    }
  ) => Promise<IngestResult | null>;
  openFolderImportForPath: (dirPath: string) => Promise<void>;
  pickAndIngestFiles: () => Promise<void>;
  pickAndScanFolder: () => Promise<void>;
  confirmFolderImport: (
    filePaths: string[],
    category: DocumentCategory,
    tagIds: string[]
  ) => Promise<IngestResult | null>;
  closeFolderImportModal: () => void;
  undoIngestBatch: (documentIds: string[]) => Promise<void>;

  // Tabs & split pane actions
  openDocument: (docId: string, anchor?: NoteAnchor | null) => void;
  openSplitDocument: (docId: string) => void;
  activateTab: (tabId: 'home' | string) => void;
  closeTab: (docId: string) => void;
  closeActiveTab: () => void;
  closeSplit: () => void;
  swapSplitPanes: () => void;
  setSplitRatio: (ratio: number) => void;
  clearFocusAnchor: () => void;

  // Health & relink actions
  runHealthCheck: (options?: { silent?: boolean }) => Promise<HealthReport | null>;
  acknowledgeModified: (id: string, markUnread?: boolean) => Promise<DocumentRecord | null>;
  relocateOne: (documentId: string, newFilePath?: string) => Promise<number>;
  relocateDir: (oldDirPath: string, newDirPath?: string) => Promise<number>;
  autoFindMissing: (documentIds?: string[], searchRootDir?: string) => Promise<number>;

  // Watch folder actions
  addWatchFolder: (payload: WatchFolderCreateRequest) => Promise<WatchFolder | null>;
  updateWatchFolder: (payload: WatchFolderUpdateRequest) => Promise<WatchFolder | null>;
  deleteWatchFolder: (id: string) => Promise<boolean>;
  scanWatchFolderNow: (id: string) => Promise<IngestResult | null>;

  // Settings actions
  updateSettings: (patch: Partial<AppSettings>) => Promise<AppSettings | null>;

  // Modal controls
  setSearchModalOpen: (open: boolean) => void;
  openHealthModal: (focusDocId?: string | null) => void;
  closeHealthModal: () => void;
  setWatchModalOpen: (open: boolean) => void;
  setSettingsModalOpen: (open: boolean) => void;
  closeTopModal: () => boolean;

  // Toasts
  pushToast: (toast: Omit<WorkbenchToast, 'id' | 'createdAt'>) => string;
  dismissToast: (id: string) => void;
}

export const useWorkbenchStore = create<WorkbenchStoreState>((set, get) => ({
  documents: [],
  tags: [],
  directories: [],
  watchFolders: [],
  settings: DEFAULT_APP_SETTINGS,
  healthReport: null,
  notesRevision: 0,
  totalNotesCount: 0,

  loading: false,
  initialized: false,
  healthChecking: false,

  sidebarView: 'home',
  sidebarCollapsed: false,
  readingSidebarOpen: false,
  readerFocusMode: false,
  filters: { ...DEFAULT_FILTERS },

  tabs: [],
  activeTabId: 'home',
  lastActiveDocTabId: null,
  splitDocId: null,
  splitRatio: 50,
  focusAnchor: null,

  searchModalOpen: false,
  healthModalOpen: false,
  healthModalFocusDocId: null,
  watchModalOpen: false,
  settingsModalOpen: false,
  folderImportState: null,
  toasts: [],

  initialize: async () => {
    if (get().loading) return;
    set({ loading: true });

    try {
      const [docsRes, tagsRes, watchRes, settingsRes, dirsRes, notesRes] = await Promise.allSettled([
        api.docs.list(),
        api.tags.list(),
        api.watch.list(),
        api.settings.getAll(),
        api.docs.directories(),
        api.notes.listAll()
      ]);

      const documents = docsRes.status === 'fulfilled' ? docsRes.value : [];
      const tags = tagsRes.status === 'fulfilled' ? tagsRes.value : [];
      const watchFolders = watchRes.status === 'fulfilled' ? watchRes.value : [];
      const totalNotesCount = notesRes.status === 'fulfilled' ? notesRes.value.length : 0;
      const rawSettings =
        settingsRes.status === 'fulfilled' ? settingsRes.value : DEFAULT_APP_SETTINGS;
      const settings: AppSettings = {
        ...DEFAULT_APP_SETTINGS,
        ...rawSettings,
        autoCollapseSidebarOnRead:
          typeof rawSettings.autoCollapseSidebarOnRead === 'boolean'
            ? rawSettings.autoCollapseSidebarOnRead
            : DEFAULT_APP_SETTINGS.autoCollapseSidebarOnRead
      };
      const directories =
        dirsRes.status === 'fulfilled' && dirsRes.value.length > 0
          ? dirsRes.value
          : buildDirectoriesFromDocuments(documents);

      const docIdSet = new Set(documents.map((doc) => doc.id));
      const session = settings.session ?? DEFAULT_APP_SETTINGS.session;
      const validTabs = (session.tabs ?? []).filter((tab) => docIdSet.has(tab.documentId));

      let restoredActiveTabId: 'home' | string = 'home';
      if (
        session.activeView === 'reader' &&
        session.activeTabDocId &&
        docIdSet.has(session.activeTabDocId)
      ) {
        restoredActiveTabId = session.activeTabDocId;
        if (!validTabs.some((t) => t.documentId === session.activeTabDocId)) {
          validTabs.push({ documentId: session.activeTabDocId, openedAt: Date.now() });
        }
      }

      const restoredSplitDocId =
        session.splitEnabled &&
        session.secondaryTabDocId &&
        docIdSet.has(session.secondaryTabDocId) &&
        session.secondaryTabDocId !== restoredActiveTabId
          ? session.secondaryTabDocId
          : null;

      set({
        documents,
        tags,
        watchFolders,
        settings,
        directories,
        totalNotesCount,
        tabs: validTabs,
        activeTabId: restoredActiveTabId,
        lastActiveDocTabId: restoredActiveTabId !== 'home' ? restoredActiveTabId : null,
        splitDocId: restoredSplitDocId,
        sidebarCollapsed: Boolean(session.sidebarCollapsed),
        sidebarView: session.activeView === 'library' ? 'all' : 'home',
        loading: false,
        initialized: true
      });

      // Subscribe to watch folder push events once
      if (watchUnsubscribe) {
        watchUnsubscribe();
        watchUnsubscribe = null;
      }
      try {
        watchUnsubscribe = api.onWatchEvent((event: WatchEventPayload) => {
          const state = get();
          if (event.eventType === 'added' && event.document) {
            const addedDoc = event.document;
            state.upsertDocument(addedDoc);
            state.pushToast({
              tone: 'info',
              title: '监听目录自动入库',
              description: `《${addedDoc.title}》已加入待读队列`,
              durationMs: 7000,
              actions: [
                {
                  label: '立即阅读',
                  variant: 'primary',
                  onClick: () => get().openDocument(addedDoc.id)
                }
              ]
            });
          } else if (event.eventType === 'changed' && event.document) {
            state.upsertDocument(event.document);
            state.pushToast({
              tone: 'warning',
              title: '监听文档已更新',
              description: `《${event.document.title}》磁盘源文件发生变化`,
              durationMs: 6000,
              actions: [
                {
                  label: '查看文档',
                  variant: 'secondary',
                  onClick: () => get().openDocument(event.document!.id)
                }
              ]
            });
          } else if (event.eventType === 'removed') {
            void state.refreshDocuments();
          }
        });
      } catch {
        // Preload bridge unavailable in non-Electron preview
      }

      // Run a quiet health check in background when library is non-empty
      if (documents.length > 0) {
        void get().runHealthCheck({ silent: true });
      }
    } catch (error) {
      set({ loading: false, initialized: true });
      get().pushToast({
        tone: 'error',
        title: '初始化工作台失败',
        description: error instanceof Error ? error.message : '请检查主进程服务连接状态'
      });
    }
  },

  dispose: () => {
    if (watchUnsubscribe) {
      watchUnsubscribe();
      watchUnsubscribe = null;
    }
    if (sessionSaveTimer) {
      clearTimeout(sessionSaveTimer);
      sessionSaveTimer = null;
    }
    for (const timer of toastTimers.values()) {
      clearTimeout(timer);
    }
    toastTimers.clear();
  },

  scheduleSessionPersist: () => {
    if (!get().initialized) return;
    if (sessionSaveTimer) {
      clearTimeout(sessionSaveTimer);
    }
    sessionSaveTimer = setTimeout(() => {
      sessionSaveTimer = null;
      const state = get();
      const nextSession: SessionState = {
        activeView:
          state.activeTabId !== 'home'
            ? 'reader'
            : state.sidebarView === 'home'
              ? 'home'
              : 'library',
        tabs: state.tabs,
        activeTabDocId: state.activeTabId === 'home' ? null : state.activeTabId,
        splitEnabled: Boolean(state.splitDocId),
        secondaryTabDocId: state.splitDocId,
        sidebarCollapsed: state.sidebarCollapsed,
        notesPanelOpen: state.settings.session?.notesPanelOpen ?? false
      };
      void api.settings.saveSession(nextSession).catch(() => {
        // Ignore transient session save failures
      });
    }, 350);
  },

  refreshDocuments: async () => {
    try {
      const documents = await api.docs.list();
      set({
        documents,
        directories: buildDirectoriesFromDocuments(documents)
      });
    } catch (error) {
      get().pushToast({
        tone: 'error',
        title: '刷新文档列表失败',
        description: error instanceof Error ? error.message : String(error)
      });
    }
  },

  refreshTags: async () => {
    try {
      const tags = await api.tags.list();
      set({ tags });
    } catch {
      // ignore
    }
  },

  refreshWatchFolders: async () => {
    try {
      const watchFolders = await api.watch.list();
      set({ watchFolders });
    } catch {
      // ignore
    }
  },

  refreshDirectories: async () => {
    try {
      const directories = await api.docs.directories();
      set({ directories });
    } catch {
      set((state) => ({ directories: buildDirectoriesFromDocuments(state.documents) }));
    }
  },

  refreshNotesCount: async () => {
    try {
      const allNotes = await api.notes.listAll();
      set({ totalNotesCount: allNotes.length });
    } catch {
      // ignore
    }
  },

  bumpNotesRevision: () => {
    set((state) => ({ notesRevision: state.notesRevision + 1 }));
    void get().refreshNotesCount();
  },

  setSidebarView: (view) => {
    set((state) => ({
      sidebarView: view,
      activeTabId: 'home',
      lastActiveDocTabId:
        state.activeTabId !== 'home' ? state.activeTabId : state.lastActiveDocTabId,
      readerFocusMode: false,
      readingSidebarOpen: false
    }));
    get().scheduleSessionPersist();
  },

  toggleSidebar: () => {
    set((state) => ({ sidebarCollapsed: !state.sidebarCollapsed }));
    get().scheduleSessionPersist();
  },

  setReadingSidebarOpen: (open) => {
    set({ readingSidebarOpen: open });
  },

  toggleReadingSidebar: () => {
    set((state) => ({ readingSidebarOpen: !state.readingSidebarOpen }));
  },

  toggleReaderFocusMode: () => {
    set((state) => {
      if (state.activeTabId === 'home') {
        return { readerFocusMode: false };
      }
      const next = !state.readerFocusMode;
      return {
        readerFocusMode: next,
        readingSidebarOpen: next ? false : state.readingSidebarOpen
      };
    });
  },

  setReaderFocusMode: (value) => {
    set((state) => {
      const next = state.activeTabId === 'home' ? false : value;
      return {
        readerFocusMode: next,
        readingSidebarOpen: next ? false : state.readingSidebarOpen
      };
    });
  },

  setFilter: (patch) => {
    set((state) => ({
      filters: { ...state.filters, ...patch }
    }));
  },

  resetFilters: () => {
    set({ filters: { ...DEFAULT_FILTERS } });
  },

  upsertDocument: (doc) => {
    set((state) => {
      const documents = upsertDocInList(state.documents, doc);
      return {
        documents,
        directories: buildDirectoriesFromDocuments(documents)
      };
    });
  },

  updateDocumentStatus: async (id, status) => {
    try {
      const updated = await api.docs.updateStatus(id, status);
      if (updated) {
        get().upsertDocument(updated);
      }
      return updated;
    } catch (error) {
      get().pushToast({
        tone: 'error',
        title: '更新状态失败',
        description: error instanceof Error ? error.message : String(error)
      });
      return null;
    }
  },

  updateDocumentCategory: async (ids, category) => {
    if (ids.length === 0) return [];
    try {
      const updatedList = await api.docs.updateCategory(ids, category);
      set((state) => {
        let docs = state.documents;
        for (const updated of updatedList) {
          docs = upsertDocInList(docs, updated);
        }
        return {
          documents: docs,
          directories: buildDirectoriesFromDocuments(docs)
        };
      });
      return updatedList;
    } catch (error) {
      get().pushToast({
        tone: 'error',
        title: '更新分类失败',
        description: error instanceof Error ? error.message : String(error)
      });
      return [];
    }
  },

  updateDocumentMeta: async (id, patch) => {
    try {
      const updated = await api.docs.update(id, patch);
      if (updated) {
        get().upsertDocument(updated);
      }
      return updated;
    } catch (error) {
      get().pushToast({
        tone: 'error',
        title: '更新文档信息失败',
        description: error instanceof Error ? error.message : String(error)
      });
      return null;
    }
  },

  moveDocumentToManaged: async (id) => {
    try {
      const updated = await api.docs.moveToManaged(id);
      if (updated) {
        get().upsertDocument(updated);
        get().pushToast({
          tone: 'success',
          title: '已收纳至托管库',
          description: `《${updated.title}》已复制到本地工作台托管目录`
        });
      }
      return updated;
    } catch (error) {
      get().pushToast({
        tone: 'error',
        title: '收纳托管失败',
        description: error instanceof Error ? error.message : String(error)
      });
      return null;
    }
  },

  deleteDocument: async (id, deleteManagedFile = false) => {
    try {
      const res = await api.docs.delete(id, deleteManagedFile);
      if (res.ok) {
        set((state) => {
          const documents = state.documents.filter((doc) => doc.id !== id);
          const tabs = state.tabs.filter((t) => t.documentId !== id);
          const activeTabId =
            state.activeTabId === id
              ? (tabs[tabs.length - 1]?.documentId ?? 'home')
              : state.activeTabId;
          const lastActiveDocTabId = resolveNextLastActiveDocTabId(
            state.lastActiveDocTabId === id ? null : state.lastActiveDocTabId,
            activeTabId,
            tabs
          );
          const splitDocId = state.splitDocId === id ? null : state.splitDocId;
          return {
            documents,
            directories: buildDirectoriesFromDocuments(documents),
            tabs,
            activeTabId,
            lastActiveDocTabId,
            splitDocId,
            readerFocusMode: activeTabId === 'home' ? false : state.readerFocusMode,
            readingSidebarOpen: activeTabId === 'home' ? false : state.readingSidebarOpen
          };
        });
        get().scheduleSessionPersist();
        get().bumpNotesRevision();
        get().pushToast({
          tone: 'info',
          title: '已从工作台移除文档',
          description: deleteManagedFile ? '托管副本已一并删除' : '磁盘原始文件未受影响'
        });
        return true;
      }
      return false;
    } catch (error) {
      get().pushToast({
        tone: 'error',
        title: '移除文档失败',
        description: error instanceof Error ? error.message : String(error)
      });
      return false;
    }
  },

  setDocumentTags: async (documentId, tagIds) => {
    try {
      const updated = await api.tags.setForDoc(documentId, tagIds);
      if (updated) {
        get().upsertDocument(updated);
        void get().refreshTags();
      }
      return updated;
    } catch (error) {
      get().pushToast({
        tone: 'error',
        title: '设置标签失败',
        description: error instanceof Error ? error.message : String(error)
      });
      return null;
    }
  },

  createTag: async (name, color) => {
    const trimmed = name.trim();
    if (!trimmed) return null;
    try {
      const created = await api.tags.create(trimmed, color);
      set((state) => ({
        tags: [...state.tags.filter((t) => t.id !== created.id), created]
      }));
      return created;
    } catch (error) {
      get().pushToast({
        tone: 'error',
        title: '创建标签失败',
        description: error instanceof Error ? error.message : String(error)
      });
      return null;
    }
  },

  deleteTag: async (id) => {
    try {
      const res = await api.tags.delete(id);
      if (res.ok) {
        set((state) => ({
          tags: state.tags.filter((t) => t.id !== id),
          filters:
            state.filters.tagId === id ? { ...state.filters, tagId: null } : state.filters
        }));
        void get().refreshDocuments();
        return true;
      }
      return false;
    } catch (error) {
      get().pushToast({
        tone: 'error',
        title: '删除标签失败',
        description: error instanceof Error ? error.message : String(error)
      });
      return false;
    }
  },

  handleIngestResult: (result, sourceLabel) => {
    const { added, duplicates, skipped } = result;

    if (added.length > 0) {
      const addedIds = added.map((doc) => doc.id);
      const firstTitle = added[0].title;
      const titleText =
        added.length === 1
          ? `已入库《${firstTitle}》`
          : `已批量入库 ${added.length} 篇文档`;
      const descText = sourceLabel
        ? `${sourceLabel} · 默认放入待读队列，可一键归类：`
        : '默认放入待读队列，可一键归类或撤销：';

      const toastId = get().pushToast({
        tone: 'success',
        title: titleText,
        description: descText,
        durationMs: 10000,
        actions: [
          {
            label: '技术',
            variant: 'chip',
            onClick: async () => {
              await get().updateDocumentCategory(addedIds, 'tech');
              get().dismissToast(toastId);
              get().pushToast({ tone: 'info', title: '已归类为「技术」', durationMs: 2500 });
            }
          },
          {
            label: '需求',
            variant: 'chip',
            onClick: async () => {
              await get().updateDocumentCategory(addedIds, 'requirement');
              get().dismissToast(toastId);
              get().pushToast({ tone: 'info', title: '已归类为「需求」', durationMs: 2500 });
            }
          },
          {
            label: '开发',
            variant: 'chip',
            onClick: async () => {
              await get().updateDocumentCategory(addedIds, 'dev');
              get().dismissToast(toastId);
              get().pushToast({ tone: 'info', title: '已归类为「开发」', durationMs: 2500 });
            }
          },
          {
            label: '撤销',
            variant: 'danger',
            onClick: async () => {
              get().dismissToast(toastId);
              await get().undoIngestBatch(addedIds);
            }
          }
        ]
      });
    }

    if (duplicates.length > 0) {
      const firstDup = duplicates[0].existingDoc;
      const dupIds = duplicates.map((d) => d.existingDoc.id);
      const dupToastId = get().pushToast({
        tone: 'warning',
        title:
          duplicates.length === 1
            ? `《${firstDup.title}》已在工作台中`
            : `${duplicates.length} 篇文档已在工作台中`,
        description: '可直接打开续读，或重置为待读状态',
        durationMs: 9000,
        actions: [
          {
            label: '直接打开',
            variant: 'primary',
            onClick: () => {
              get().dismissToast(dupToastId);
              get().openDocument(firstDup.id);
            }
          },
          {
            label: '重置为待读',
            variant: 'secondary',
            onClick: async () => {
              get().dismissToast(dupToastId);
              await Promise.all(dupIds.map((docId) => get().updateDocumentStatus(docId, 'unread')));
              get().pushToast({
                tone: 'success',
                title: '已重置为待读',
                durationMs: 2500
              });
            }
          }
        ]
      });
    }

    const nonDirSkipped = skipped.filter((item) => item.reason !== 'directory');
    if (nonDirSkipped.length > 0 && added.length === 0 && duplicates.length === 0) {
      get().pushToast({
        tone: 'warning',
        title: `已跳过 ${nonDirSkipped.length} 个不支持或无效的文件`,
        description: '当前支持 MD / HTML / PDF / TXT / 图片（PNG/BMP/SVG/JPG 等）'
      });
    }
  },

  ingestPaths: async (paths, options) => {
    if (paths.length === 0) return null;
    try {
      const result = await api.ingest.paths({
        paths,
        category: options?.category,
        tagIds: options?.tagIds,
        resetDuplicateToUnread: options?.resetDuplicateToUnread
      });

      if (result.added.length > 0) {
        set((state) => {
          let docs = state.documents;
          for (const doc of result.added) {
            docs = upsertDocInList(docs, doc);
          }
          return {
            documents: docs,
            directories: buildDirectoriesFromDocuments(docs)
          };
        });
      }

      // If any dropped path turned out to be a directory, trigger folder scan modal for the first one
      const skippedDirs = result.skipped.filter((item) => item.reason === 'directory');
      if (skippedDirs.length > 0) {
        void get().openFolderImportForPath(skippedDirs[0].filePath);
      }

      get().handleIngestResult(result);
      return result;
    } catch (error) {
      get().pushToast({
        tone: 'error',
        title: '文件入库失败',
        description: error instanceof Error ? error.message : String(error)
      });
      return null;
    }
  },

  openFolderImportForPath: async (dirPath) => {
    try {
      const scanned = await api.ingest.scanFolder(dirPath, true);
      if (scanned.entries.length === 0) {
        get().pushToast({
          tone: 'warning',
          title: '未扫描到支持的文档或图片',
          description: `目录 ${dirPath} 中没有支持的 MD / HTML / PDF / TXT / 图片（PNG/BMP/SVG/JPG 等）文件`
        });
        return;
      }
      set({ folderImportState: scanned });
    } catch (error) {
      get().pushToast({
        tone: 'error',
        title: '扫描文件夹失败',
        description: error instanceof Error ? error.message : String(error)
      });
    }
  },

  pickAndIngestFiles: async () => {
    try {
      const result = await api.ingest.pickFiles();
      if (!result) return;
      if (result.added.length > 0) {
        await get().refreshDocuments();
      }
      get().handleIngestResult(result, '文件选择');
    } catch (error) {
      get().pushToast({
        tone: 'error',
        title: '选择文件入库失败',
        description: error instanceof Error ? error.message : String(error)
      });
    }
  },

  pickAndScanFolder: async () => {
    try {
      const scanned = await api.ingest.pickFolder();
      if (!scanned) return;
      if (scanned.entries.length === 0) {
        get().pushToast({
          tone: 'warning',
          title: '未扫描到支持的文档',
          description: `目录 ${scanned.dirPath} 中没有可导入的文档文件`
        });
        return;
      }
      set({ folderImportState: scanned });
    } catch (error) {
      get().pushToast({
        tone: 'error',
        title: '选择文件夹失败',
        description: error instanceof Error ? error.message : String(error)
      });
    }
  },

  confirmFolderImport: async (filePaths, category, tagIds) => {
    if (filePaths.length === 0) {
      set({ folderImportState: null });
      return null;
    }
    try {
      const result = await api.ingest.confirmFolder({ filePaths, category, tagIds });
      set({ folderImportState: null });
      await Promise.all([get().refreshDocuments(), get().refreshTags()]);
      get().handleIngestResult(result, '文件夹批量导入');
      return result;
    } catch (error) {
      get().pushToast({
        tone: 'error',
        title: '批量导入失败',
        description: error instanceof Error ? error.message : String(error)
      });
      return null;
    }
  },

  closeFolderImportModal: () => {
    set({ folderImportState: null });
  },

  undoIngestBatch: async (documentIds) => {
    if (documentIds.length === 0) return;
    try {
      const res = await api.ingest.undoBatch(documentIds);
      const idSet = new Set(documentIds);
      set((state) => {
        const documents = state.documents.filter((doc) => !idSet.has(doc.id));
        const tabs = state.tabs.filter((t) => !idSet.has(t.documentId));
        const activeTabId =
          state.activeTabId !== 'home' && idSet.has(state.activeTabId)
            ? (tabs[tabs.length - 1]?.documentId ?? 'home')
            : state.activeTabId;
        const lastActiveDocTabId = resolveNextLastActiveDocTabId(
          state.lastActiveDocTabId && idSet.has(state.lastActiveDocTabId)
            ? null
            : state.lastActiveDocTabId,
          activeTabId,
          tabs
        );
        const splitDocId =
          state.splitDocId && idSet.has(state.splitDocId) ? null : state.splitDocId;
        return {
          documents,
          directories: buildDirectoriesFromDocuments(documents),
          tabs,
          activeTabId,
          lastActiveDocTabId,
          splitDocId,
          readerFocusMode: activeTabId === 'home' ? false : state.readerFocusMode,
          readingSidebarOpen: activeTabId === 'home' ? false : state.readingSidebarOpen
        };
      });
      get().scheduleSessionPersist();
      get().bumpNotesRevision();
      get().pushToast({
        tone: 'info',
        title: `已撤销入库（移除 ${res.removedCount} 篇）`,
        durationMs: 3000
      });
    } catch (error) {
      get().pushToast({
        tone: 'error',
        title: '撤销入库失败',
        description: error instanceof Error ? error.message : String(error)
      });
    }
  },

  openDocument: (docId, anchor) => {
    const state = get();
    const exists = state.documents.some((doc) => doc.id === docId);
    if (!exists) return;

    const alreadyOpen = state.tabs.some((tab) => tab.documentId === docId);
    const tabs = alreadyOpen
      ? state.tabs
      : [...state.tabs, { documentId: docId, openedAt: Date.now() }];

    const splitDocId = state.splitDocId === docId ? null : state.splitDocId;

    set({
      tabs,
      activeTabId: docId,
      lastActiveDocTabId: docId,
      splitDocId,
      readingSidebarOpen: false,
      focusAnchor: anchor ? { docId, anchor: { ...anchor }, nonce: Date.now() } : state.focusAnchor
    });
    get().scheduleSessionPersist();
  },

  openSplitDocument: (docId) => {
    const state = get();
    const target = state.documents.find((doc) => doc.id === docId);
    if (!target) return;

    // If currently reading a different document, open target on the right split pane
    if (state.activeTabId !== 'home' && state.activeTabId !== docId) {
      set({ splitDocId: docId, readingSidebarOpen: false });
      get().scheduleSessionPersist();
      return;
    }

    // If triggered from the active reader's toolbar with the same docId, pair it with another doc on the right
    if (state.activeTabId === docId) {
      const peerTab = state.tabs.find((t) => t.documentId !== docId);
      const peerDoc =
        (peerTab && state.documents.find((d) => d.id === peerTab.documentId)) ||
        state.documents.find(
          (doc) => doc.id !== docId && (doc.status === 'reading' || doc.status === 'pinned')
        ) ||
        state.documents.find((doc) => doc.id !== docId);

      if (peerDoc) {
        set({ splitDocId: peerDoc.id });
        get().scheduleSessionPersist();
        return;
      }

      get().pushToast({
        tone: 'info',
        title: '暂无其他文档可供分屏对照',
        description: '拖入或添加第二篇文档后即可开启双栏对照阅读',
        durationMs: 3500
      });
      return;
    }

    // If currently on home, try pairing with an existing open tab or another reading doc
    const otherTab = state.tabs.find((t) => t.documentId !== docId);
    if (otherTab) {
      set({
        activeTabId: otherTab.documentId,
        lastActiveDocTabId: otherTab.documentId,
        splitDocId: docId
      });
      get().scheduleSessionPersist();
      return;
    }

    const otherReading = state.documents.find(
      (doc) => doc.id !== docId && (doc.status === 'reading' || doc.status === 'pinned')
    );
    if (otherReading) {
      const tabs = state.tabs.some((t) => t.documentId === otherReading.id)
        ? state.tabs
        : [...state.tabs, { documentId: otherReading.id, openedAt: Date.now() }];
      set({
        tabs,
        activeTabId: otherReading.id,
        lastActiveDocTabId: otherReading.id,
        splitDocId: docId
      });
      get().scheduleSessionPersist();
      return;
    }

    // Fallback: open in primary tab and inform user
    get().openDocument(docId);
    get().pushToast({
      tone: 'info',
      title: '已打开主阅读文档',
      description: '可再选择另一篇文档或使用顶部“分屏对比”开启双栏对照',
      durationMs: 3500
    });
  },

  activateTab: (tabId) => {
    const state = get();
    if (tabId === 'home') {
      set({
        activeTabId: 'home',
        lastActiveDocTabId:
          state.activeTabId !== 'home' ? state.activeTabId : state.lastActiveDocTabId,
        readerFocusMode: false,
        readingSidebarOpen: false
      });
      get().scheduleSessionPersist();
      return;
    }
    if (!state.tabs.some((t) => t.documentId === tabId)) return;
    const splitDocId = state.splitDocId === tabId ? null : state.splitDocId;
    set({
      activeTabId: tabId,
      lastActiveDocTabId: tabId,
      splitDocId,
      readingSidebarOpen: false
    });
    get().scheduleSessionPersist();
  },

  closeTab: (docId) => {
    set((state) => {
      const idx = state.tabs.findIndex((t) => t.documentId === docId);
      if (idx === -1) return state;

      const tabs = state.tabs.filter((t) => t.documentId !== docId);
      const nextNeighborId = tabs[idx]?.documentId ?? tabs[idx - 1]?.documentId ?? null;
      let activeTabId = state.activeTabId;
      if (state.activeTabId === docId) {
        activeTabId = nextNeighborId ?? 'home';
      }
      const lastActiveDocTabId = resolveNextLastActiveDocTabId(
        state.lastActiveDocTabId === docId ? null : state.lastActiveDocTabId,
        activeTabId,
        tabs,
        nextNeighborId
      );
      const splitDocId = state.splitDocId === docId ? null : state.splitDocId;
      return {
        tabs,
        activeTabId,
        lastActiveDocTabId,
        splitDocId,
        readerFocusMode: activeTabId === 'home' ? false : state.readerFocusMode,
        readingSidebarOpen: activeTabId === 'home' ? false : state.readingSidebarOpen
      };
    });
    get().scheduleSessionPersist();
  },

  closeActiveTab: () => {
    const active = get().activeTabId;
    if (active !== 'home') {
      get().closeTab(active);
    }
  },

  closeSplit: () => {
    set({ splitDocId: null });
    get().scheduleSessionPersist();
  },

  swapSplitPanes: () => {
    set((state) => {
      if (state.activeTabId === 'home' || !state.splitDocId) return state;
      const newPrimary = state.splitDocId;
      const newSecondary = state.activeTabId;
      const tabs = state.tabs.some((t) => t.documentId === newPrimary)
        ? state.tabs
        : [...state.tabs, { documentId: newPrimary, openedAt: Date.now() }];
      return {
        tabs,
        activeTabId: newPrimary,
        lastActiveDocTabId: newPrimary,
        splitDocId: newSecondary
      };
    });
    get().scheduleSessionPersist();
  },

  setSplitRatio: (ratio) => {
    set({ splitRatio: clampSplitRatio(ratio) });
  },

  clearFocusAnchor: () => {
    set({ focusAnchor: null });
  },

  runHealthCheck: async (options) => {
    if (get().healthChecking) return get().healthReport;
    set({ healthChecking: true });
    try {
      const report = await api.health.checkAll();
      await get().refreshDocuments();
      set({ healthReport: report, healthChecking: false });

      if (!options?.silent) {
        if (report.missingCount > 0 || report.modifiedCount > 0) {
          get().pushToast({
            tone: 'warning',
            title: `巡检完成：${report.missingCount} 篇失链，${report.modifiedCount} 篇已更新`,
            description: `共检查 ${report.totalChecked} 篇文档，可一键修复路径或确认更新`,
            durationMs: 7000,
            actions: [
              {
                label: '打开修复向导',
                variant: 'primary',
                onClick: () => get().openHealthModal()
              }
            ]
          });
        } else {
          get().pushToast({
            tone: 'success',
            title: '文档健康巡检通过',
            description: `全部 ${report.totalChecked} 篇文档链接正常`,
            durationMs: 3500
          });
        }
      }
      return report;
    } catch (error) {
      set({ healthChecking: false });
      if (!options?.silent) {
        get().pushToast({
          tone: 'error',
          title: '失链巡检失败',
          description: error instanceof Error ? error.message : String(error)
        });
      }
      return null;
    }
  },

  acknowledgeModified: async (id, markUnread = false) => {
    try {
      const updated = await api.health.acknowledgeModified(id, markUnread);
      if (updated) {
        get().upsertDocument(updated);
        get().pushToast({
          tone: 'success',
          title: markUnread ? '已重新标为待读' : '已确认文件更新',
          description: `《${updated.title}》`,
          durationMs: 3000
        });
      }
      return updated;
    } catch (error) {
      get().pushToast({
        tone: 'error',
        title: '操作失败',
        description: error instanceof Error ? error.message : String(error)
      });
      return null;
    }
  },

  relocateOne: async (documentId, newFilePath) => {
    try {
      const result = await api.health.relocateOne({ documentId, newFilePath });
      if (result.updated.length > 0) {
        for (const doc of result.updated) {
          get().upsertDocument(doc);
        }
        get().pushToast({
          tone: 'success',
          title: '文档重定位成功',
          description: `已恢复《${result.updated[0].title}》的磁盘链接`
        });
      } else if (result.failed.length > 0) {
        get().pushToast({
          tone: 'warning',
          title: '重定位未完成',
          description: result.failed[0].reason
        });
      }
      return result.updated.length;
    } catch (error) {
      get().pushToast({
        tone: 'error',
        title: '重定位失败',
        description: error instanceof Error ? error.message : String(error)
      });
      return 0;
    }
  },

  relocateDir: async (oldDirPath, newDirPath) => {
    try {
      const result = await api.health.relocateDir({ oldDirPath, newDirPath });
      if (result.updated.length > 0) {
        await get().refreshDocuments();
        get().pushToast({
          tone: 'success',
          title: `同目录批量重定位成功（恢复 ${result.updated.length} 篇）`,
          description: result.failed.length > 0 ? `另有 ${result.failed.length} 篇未能匹配` : undefined
        });
      } else if (result.failed.length > 0) {
        get().pushToast({
          tone: 'warning',
          title: '目录批量重定位未匹配到文件',
          description: result.failed[0].reason
        });
      }
      return result.updated.length;
    } catch (error) {
      get().pushToast({
        tone: 'error',
        title: '批量重定位失败',
        description: error instanceof Error ? error.message : String(error)
      });
      return 0;
    }
  },

  autoFindMissing: async (documentIds, searchRootDir) => {
    try {
      const result = await api.health.autoFind({ documentIds, searchRootDir });
      if (result.updated.length > 0) {
        await get().refreshDocuments();
        get().pushToast({
          tone: 'success',
          title: `指纹自动找回 ${result.updated.length} 篇失链文档`,
          description: result.failed.length > 0 ? `剩余 ${result.failed.length} 篇未在目标目录中找到` : undefined
        });
      } else {
        get().pushToast({
          tone: 'info',
          title: '未在所选根目录中匹配到失链文件',
          description: '可尝试选择上层目录或手动单文件重定位'
        });
      }
      return result.updated.length;
    } catch (error) {
      get().pushToast({
        tone: 'error',
        title: '自动找回失败',
        description: error instanceof Error ? error.message : String(error)
      });
      return 0;
    }
  },

  addWatchFolder: async (payload) => {
    try {
      const created = await api.watch.add(payload);
      if (created) {
        set((state) => ({
          watchFolders: [...state.watchFolders.filter((w) => w.id !== created.id), created]
        }));
        get().pushToast({
          tone: 'success',
          title: '已添加目录监听',
          description: created.dirPath
        });
      }
      return created;
    } catch (error) {
      get().pushToast({
        tone: 'error',
        title: '添加目录监听失败',
        description: error instanceof Error ? error.message : String(error)
      });
      return null;
    }
  },

  updateWatchFolder: async (payload) => {
    try {
      const updated = await api.watch.update(payload);
      if (updated) {
        set((state) => ({
          watchFolders: state.watchFolders.map((w) => (w.id === updated.id ? updated : w))
        }));
      }
      return updated;
    } catch (error) {
      get().pushToast({
        tone: 'error',
        title: '更新目录监听失败',
        description: error instanceof Error ? error.message : String(error)
      });
      return null;
    }
  },

  deleteWatchFolder: async (id) => {
    try {
      const res = await api.watch.delete(id);
      if (res.ok) {
        set((state) => ({
          watchFolders: state.watchFolders.filter((w) => w.id !== id)
        }));
        get().pushToast({ tone: 'info', title: '已移除目录监听', durationMs: 2500 });
        return true;
      }
      return false;
    } catch (error) {
      get().pushToast({
        tone: 'error',
        title: '移除目录监听失败',
        description: error instanceof Error ? error.message : String(error)
      });
      return false;
    }
  },

  scanWatchFolderNow: async (id) => {
    try {
      const result = await api.watch.scanNow(id);
      await Promise.all([get().refreshDocuments(), get().refreshWatchFolders()]);
      if (result.added.length > 0) {
        get().handleIngestResult(result, '监听目录立即扫描');
      } else {
        get().pushToast({
          tone: 'info',
          title: '扫描完成，无新增文档',
          durationMs: 3000
        });
      }
      return result;
    } catch (error) {
      get().pushToast({
        tone: 'error',
        title: '立即扫描失败',
        description: error instanceof Error ? error.message : String(error)
      });
      return null;
    }
  },

  updateSettings: async (patch) => {
    try {
      const updated = await api.settings.update(patch);
      set({ settings: updated });
      get().pushToast({
        tone: 'success',
        title: '设置已保存',
        durationMs: 2500
      });
      return updated;
    } catch (error) {
      get().pushToast({
        tone: 'error',
        title: '保存设置失败',
        description: error instanceof Error ? error.message : String(error)
      });
      return null;
    }
  },

  setSearchModalOpen: (open) => set({ searchModalOpen: open }),

  openHealthModal: (focusDocId = null) =>
    set({ healthModalOpen: true, healthModalFocusDocId: focusDocId }),

  closeHealthModal: () => set({ healthModalOpen: false, healthModalFocusDocId: null }),

  setWatchModalOpen: (open) => set({ watchModalOpen: open }),

  setSettingsModalOpen: (open) => set({ settingsModalOpen: open }),

  closeTopModal: () => {
    const state = get();
    if (state.searchModalOpen) {
      set({ searchModalOpen: false });
      return true;
    }
    if (state.folderImportState) {
      set({ folderImportState: null });
      return true;
    }
    if (state.healthModalOpen) {
      set({ healthModalOpen: false, healthModalFocusDocId: null });
      return true;
    }
    if (state.watchModalOpen) {
      set({ watchModalOpen: false });
      return true;
    }
    if (state.settingsModalOpen) {
      set({ settingsModalOpen: false });
      return true;
    }
    return false;
  },

  pushToast: (toast) => {
    const id = createToastId();
    const duration = toast.durationMs ?? 4500;
    const item: WorkbenchToast = {
      ...toast,
      id,
      createdAt: Date.now()
    };

    set((state) => ({
      toasts: [...state.toasts.slice(-4), item]
    }));

    if (duration > 0) {
      const timer = setTimeout(() => {
        toastTimers.delete(id);
        get().dismissToast(id);
      }, duration);
      toastTimers.set(id, timer);
    }

    return id;
  },

  dismissToast: (id) => {
    const timer = toastTimers.get(id);
    if (timer) {
      clearTimeout(timer);
      toastTimers.delete(id);
    }
    set((state) => ({
      toasts: state.toasts.filter((t) => t.id !== id)
    }));
  }
}));

export function matchesWorkbenchFilters(
  doc: DocumentRecord,
  filters: WorkbenchFilters
): boolean {
  if (filters.category !== 'all' && doc.category !== filters.category) return false;
  if (filters.fileType !== 'all' && doc.fileType !== filters.fileType) return false;
  if (filters.tagId && !doc.tags.some((t) => t.id === filters.tagId)) return false;
  if (filters.dirPath && doc.dirPath !== filters.dirPath) return false;
  if (filters.query.trim()) {
    const q = filters.query.trim().toLowerCase();
    const hitTitle = doc.title.toLowerCase().includes(q);
    const hitPath = doc.filePath.toLowerCase().includes(q);
    const hitSummary = doc.summary.toLowerCase().includes(q);
    const hitTags = doc.tags.some((t) => t.name.toLowerCase().includes(q));
    if (!hitTitle && !hitPath && !hitSummary && !hitTags) return false;
  }
  return true;
}
