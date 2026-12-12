export type StorageMode = 'linked' | 'managed';

export type DocumentFileType = 'md' | 'html' | 'pdf' | 'txt' | 'image';

export type DocumentCategory = 'tech' | 'requirement' | 'dev' | 'uncategorized';

export type DocumentStatus = 'unread' | 'reading' | 'done' | 'pinned' | 'archived';

export type ProgressType =
  | 'scroll_percent'
  | 'pdf_page'
  | 'heading_anchor'
  | 'line_number'
  | 'image_view';

export type LinkStatus = 'ok' | 'missing' | 'modified';

export type DocumentLinkRelation =
  | 'requirement'
  | 'design'
  | 'implementation'
  | 'test'
  | 'reference'
  | 'related';

export type AiProvider = 'openai' | 'ollama';

export interface ReadingProgress {
  percent?: number;
  scrollTop?: number;
  scrollY?: number;
  headingId?: string;
  headingText?: string;
  page?: number;
  totalPages?: number;
  zoom?: number;
  rotation?: number;
  line?: number;
  lineNumber?: number;
}

export interface Tag {
  id: string;
  name: string;
  color: string;
  createdAt: number;
  documentCount?: number;
}

export interface DocumentRecord {
  id: string;
  title: string;
  filePath: string;
  normalizedPath: string;
  dirPath: string;
  storageMode: StorageMode;
  originalPath: string | null;
  fileType: DocumentFileType;
  category: DocumentCategory;
  status: DocumentStatus;
  progressType: ProgressType;
  progress: ReadingProgress;
  linkStatus: LinkStatus;
  summary: string;
  tags: Tag[];
  fileSize: number;
  fileMtimeMs: number;
  contentHash: string;
  addedAt: number;
  lastOpenedAt: number | null;
  completedAt: number | null;
  updatedAt: number;
}

export interface DocumentCreateInput {
  id?: string;
  title: string;
  filePath: string;
  dirPath?: string;
  storageMode?: StorageMode;
  originalPath?: string | null;
  fileType: DocumentFileType;
  category?: DocumentCategory;
  status?: DocumentStatus;
  progressType?: ProgressType;
  progress?: ReadingProgress;
  linkStatus?: LinkStatus;
  summary?: string;
  tagIds?: string[];
  fileSize?: number;
  fileMtimeMs?: number;
  contentHash?: string;
}

export interface DocumentUpdateInput {
  title?: string;
  filePath?: string;
  dirPath?: string;
  storageMode?: StorageMode;
  originalPath?: string | null;
  category?: DocumentCategory;
  status?: DocumentStatus;
  progressType?: ProgressType;
  progress?: ReadingProgress;
  linkStatus?: LinkStatus;
  summary?: string;
  fileSize?: number;
  fileMtimeMs?: number;
  contentHash?: string;
  lastOpenedAt?: number | null;
  completedAt?: number | null;
}

export interface DocumentListFilter {
  status?: DocumentStatus | 'all';
  category?: DocumentCategory | 'all';
  fileType?: DocumentFileType | 'all';
  linkStatus?: LinkStatus | 'all';
  dirPath?: string;
  tagIds?: string[];
  search?: string;
  sortBy?: 'lastOpenedAt' | 'addedAt' | 'updatedAt' | 'title';
  sortOrder?: 'asc' | 'desc';
}

export interface NoteAnchor {
  type: 'document' | 'pdf_page' | 'heading' | 'scroll' | 'line' | 'selection';
  page?: number;
  headingId?: string;
  headingText?: string;
  percent?: number;
  scrollY?: number;
  line?: number;
  quote?: string;
}

export interface ReadingNote {
  id: string;
  documentId: string;
  title: string;
  content: string;
  anchorJson: string | null;
  anchor: NoteAnchor | null;
  createdAt: number;
  updatedAt: number;
}

export interface NoteWithDocument extends ReadingNote {
  documentTitle: string;
  documentFileType: DocumentFileType;
  documentCategory: DocumentCategory;
  documentLinkStatus: LinkStatus;
  documentFilePath: string;
}

export interface NotesListAllFilter {
  documentId?: string;
  category?: DocumentCategory | 'all';
  query?: string;
}

export interface WatchFolder {
  id: string;
  dirPath: string;
  normalizedPath: string;
  defaultCategory: DocumentCategory;
  defaultTagIds: string[];
  recursive: boolean;
  enabled: boolean;
  lastScanAt: number | null;
  createdAt: number;
  updatedAt: number;
}

export interface DocumentLinkPeer {
  id: string;
  title: string;
  fileType: DocumentFileType;
  category: DocumentCategory;
  status: DocumentStatus;
  linkStatus: LinkStatus;
}

export interface DocumentLink {
  id: string;
  sourceDocId: string;
  targetDocId: string;
  relation: DocumentLinkRelation;
  note: string;
  createdAt: number;
  sourceDoc?: DocumentLinkPeer;
  targetDoc?: DocumentLinkPeer;
}

export interface DocumentSnapshot {
  id: string;
  documentId: string;
  label: string;
  content: string;
  contentHash: string;
  fileSize: number;
  createdAt: number;
}

export interface DiffHunkLine {
  type: 'added' | 'removed' | 'context';
  value: string;
  oldLineNumber?: number;
  newLineNumber?: number;
}

export interface DiffResult {
  documentId: string;
  baseSnapshotId: string;
  baseLabel: string;
  targetSnapshotId: string | 'current';
  targetLabel: string;
  additions: number;
  deletions: number;
  unifiedDiff: string;
  lines: DiffHunkLine[];
}

export interface SearchQuery {
  query: string;
  category?: DocumentCategory | 'all';
  status?: DocumentStatus | 'all';
  fileType?: DocumentFileType | 'all';
  tagIds?: string[];
  limit?: number;
}

export interface SearchHit {
  documentId: string;
  title: string;
  filePath: string;
  fileType: DocumentFileType;
  category: DocumentCategory;
  status: DocumentStatus;
  snippet: string;
  matchedIn: Array<'title' | 'path' | 'tags' | 'notes' | 'content'>;
  rank: number;
}

export interface AiConfig {
  enabled: boolean;
  provider: AiProvider;
  baseUrl: string;
  apiKey: string;
  model: string;
  temperature: number;
  maxTokens: number;
}

export interface AiSummaryResult {
  ok: boolean;
  error?: string;
  documentId: string;
  bullets: string[];
  oneLiner: string;
  estimatedReadMinutes: number;
  suggestedCategory?: DocumentCategory;
  suggestedTags?: string[];
  generatedAt: number;
}

export interface AiQaRequest {
  documentId: string;
  question: string;
  selectedText?: string;
}

export interface AiQaResult {
  ok: boolean;
  error?: string;
  answer: string;
  generatedAt: number;
}

export interface ReaderTabState {
  documentId: string;
  openedAt: number;
}

export interface SessionState {
  activeView: 'home' | 'library' | 'reader' | 'settings';
  tabs: ReaderTabState[];
  activeTabDocId: string | null;
  splitEnabled: boolean;
  secondaryTabDocId: string | null;
  sidebarCollapsed: boolean;
  notesPanelOpen: boolean;
}

export interface AppSettings {
  externalEditorCommand: string;
  defaultCategory: DocumentCategory;
  theme: 'light' | 'dark' | 'system';
  autoSnapshotOnModify: boolean;
  autoCollapseSidebarOnRead: boolean;
  ai: AiConfig;
  session: SessionState;
}

export interface FolderScanEntry {
  filePath: string;
  relativePath: string;
  fileName: string;
  fileType: DocumentFileType;
  fileSize: number;
  fileMtimeMs: number;
  alreadyExists: boolean;
  existingDocId?: string;
}

export interface IngestDuplicateItem {
  filePath: string;
  existingDoc: DocumentRecord;
}

export interface IngestSkippedItem {
  filePath: string;
  reason: 'unsupported_type' | 'not_found' | 'directory' | 'read_error';
  message?: string;
}

export interface IngestResult {
  added: DocumentRecord[];
  duplicates: IngestDuplicateItem[];
  skipped: IngestSkippedItem[];
  batchId: string;
}

export interface HealthReportItem {
  documentId: string;
  title: string;
  filePath: string;
  dirPath: string;
  previousStatus: LinkStatus;
  currentStatus: LinkStatus;
}

export interface HealthReport {
  checkedAt: number;
  totalChecked: number;
  okCount: number;
  missingCount: number;
  modifiedCount: number;
  items: HealthReportItem[];
}

export interface RelocateResult {
  updated: DocumentRecord[];
  failed: Array<{ documentId: string; reason: string }>;
}

export interface DocumentContentPayload {
  documentId: string;
  fileType: DocumentFileType;
  filePath: string;
  dirPath: string;
  protocolUrl: string;
  text?: string;
  binary?: Uint8Array;
  fileSize: number;
  fileMtimeMs: number;
}

export interface WatchEventPayload {
  watchFolderId: string;
  eventType: 'added' | 'changed' | 'removed';
  filePath: string;
  document?: DocumentRecord;
}

export interface DirectorySummary {
  dirPath: string;
  count: number;
  unreadCount: number;
}

export const IMAGE_EXTENSIONS = [
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.bmp',
  '.svg',
  '.ico',
  '.avif'
] as const;

export const SUPPORTED_EXTENSIONS = [
  '.md',
  '.markdown',
  '.html',
  '.htm',
  '.pdf',
  '.txt',
  ...IMAGE_EXTENSIONS
] as const;

export const DEFAULT_AI_CONFIG: AiConfig = {
  enabled: false,
  provider: 'openai',
  baseUrl: 'https://api.openai.com/v1',
  apiKey: '',
  model: 'gpt-4o-mini',
  temperature: 0.3,
  maxTokens: 1024
};

export const DEFAULT_SESSION_STATE: SessionState = {
  activeView: 'home',
  tabs: [],
  activeTabDocId: null,
  splitEnabled: false,
  secondaryTabDocId: null,
  sidebarCollapsed: false,
  notesPanelOpen: false
};

export const DEFAULT_APP_SETTINGS: AppSettings = {
  externalEditorCommand: 'code',
  defaultCategory: 'uncategorized',
  theme: 'system',
  autoSnapshotOnModify: true,
  autoCollapseSidebarOnRead: true,
  ai: DEFAULT_AI_CONFIG,
  session: DEFAULT_SESSION_STATE
};
