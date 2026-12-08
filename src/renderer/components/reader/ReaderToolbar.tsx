import { useState } from 'react';
import {
  ArchiveRestore,
  Check,
  Columns2,
  Copy,
  ExternalLink,
  FileCode2,
  FolderOpen,
  GitCompareArrows,
  Link2,
  Loader2,
  Maximize2,
  Minimize2,
  RefreshCw,
  Sparkles,
  StickyNote,
  X
} from 'lucide-react';
import type {
  DocumentCategory,
  DocumentFileType,
  DocumentRecord,
  DocumentStatus
} from '@shared/types';
import { api } from '@renderer/lib/api';

export type DrawerTab = 'notes' | 'links' | 'snapshots' | 'ai';

export interface ReaderToolbarProps {
  doc: DocumentRecord;
  isSplitView?: boolean;
  focusMode: boolean;
  activeDrawerTab: DrawerTab | null;
  onToggleFocusMode: () => void;
  onToggleDrawerTab: (tab: DrawerTab) => void;
  onRefreshContent: () => void;
  onDocumentUpdated?: (doc: DocumentRecord) => void;
  onRequestSplit?: (docId: string) => void;
  onClosePane?: () => void;
}

const FILE_TYPE_META: Record<DocumentFileType, { label: string; className: string }> = {
  md: { label: 'MD', className: 'bg-sky-50 text-sky-700 border-sky-200/80' },
  html: { label: 'HTML', className: 'bg-orange-50 text-orange-700 border-orange-200/80' },
  pdf: { label: 'PDF', className: 'bg-rose-50 text-rose-700 border-rose-200/80' },
  txt: { label: 'TXT', className: 'bg-slate-100 text-slate-700 border-slate-200/90' }
};

const CATEGORY_OPTIONS: Array<{ value: DocumentCategory; label: string }> = [
  { value: 'tech', label: '技术' },
  { value: 'requirement', label: '需求' },
  { value: 'dev', label: '开发' },
  { value: 'uncategorized', label: '未分类' }
];

const STATUS_OPTIONS: Array<{ value: DocumentStatus; label: string; pillClass: string }> = [
  { value: 'unread', label: '待读', pillClass: 'border-amber-200 bg-amber-50 text-amber-800' },
  { value: 'reading', label: '阅读中', pillClass: 'border-indigo-200 bg-indigo-50 text-indigo-700' },
  { value: 'done', label: '已读', pillClass: 'border-emerald-200 bg-emerald-50 text-emerald-700' },
  { value: 'pinned', label: '常驻参考', pillClass: 'border-violet-200 bg-violet-50 text-violet-700' },
  { value: 'archived', label: '已归档', pillClass: 'border-slate-200 bg-slate-100 text-slate-600' }
];

const DRAWER_BUTTONS: Array<{
  tab: DrawerTab;
  label: string;
  icon: typeof StickyNote;
}> = [
  { tab: 'notes', label: '笔记', icon: StickyNote },
  { tab: 'links', label: '关联', icon: Link2 },
  { tab: 'snapshots', label: '快照', icon: GitCompareArrows },
  { tab: 'ai', label: 'AI', icon: Sparkles }
];

export function ReaderToolbar({
  doc,
  isSplitView = false,
  focusMode,
  activeDrawerTab,
  onToggleFocusMode,
  onToggleDrawerTab,
  onRefreshContent,
  onDocumentUpdated,
  onRequestSplit,
  onClosePane
}: ReaderToolbarProps) {
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [copiedPath, setCopiedPath] = useState<boolean>(false);

  const typeMeta = FILE_TYPE_META[doc.fileType];
  const currentStatusMeta =
    STATUS_OPTIONS.find((s) => s.value === doc.status) ?? STATUS_OPTIONS[0];

  const handleCategoryChange = async (category: DocumentCategory) => {
    setBusyAction('category');
    try {
      const updated = await api.docs.updateCategory([doc.id], category);
      if (updated[0]) {
        onDocumentUpdated?.(updated[0]);
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleStatusChange = async (status: DocumentStatus) => {
    setBusyAction('status');
    try {
      const updated = await api.docs.updateStatus(doc.id, status);
      if (updated) {
        onDocumentUpdated?.(updated);
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleCopyPath = async () => {
    try {
      await api.system.copyPath(doc.filePath);
    } catch {
      try {
        await navigator.clipboard.writeText(doc.filePath);
      } catch {
        // ignore
      }
    }
    setCopiedPath(true);
    window.setTimeout(() => setCopiedPath(false), 1600);
  };

  const handleMoveToManaged = async () => {
    setBusyAction('managed');
    try {
      const updated = await api.docs.moveToManaged(doc.id);
      if (updated) {
        onDocumentUpdated?.(updated);
      }
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <header className="flex shrink-0 flex-wrap items-center justify-between gap-x-2.5 gap-y-1.5 border-b border-slate-200 bg-white px-3 py-2 shadow-2xs">
      {/* Group 1: Format badge + Title (isolated so selects/actions can never crush or overlap it) */}
      <div
        className={`flex items-center gap-2 overflow-hidden ${
          isSplitView ? 'min-w-0 basis-full' : 'min-w-[200px] flex-1'
        }`}
      >
        <span
          className={`shrink-0 rounded-md border px-1.5 py-0.5 text-[11px] font-semibold tracking-wide ${typeMeta.className}`}
        >
          {typeMeta.label}
        </span>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <h2
              className="truncate text-sm font-semibold text-slate-900"
              title={`${doc.title}\n${doc.filePath}`}
            >
              {doc.title}
            </h2>
            {doc.storageMode === 'managed' && (
              <span
                className="hidden shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500 sm:inline"
                title="已收纳至工作台本地托管库"
              >
                托管
              </span>
            )}
          </div>
          {!focusMode && !isSplitView && (
            <p className="truncate text-[11px] text-slate-400" title={doc.filePath}>
              {doc.filePath}
            </p>
          )}
        </div>

        {isSplitView && onClosePane && (
          <button
            type="button"
            onClick={onClosePane}
            className="shrink-0 rounded-md border border-slate-200 bg-white p-1 text-slate-500 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600"
            title="关闭当前阅读窗格"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {/* Group 2: Category/Status selects + OS actions + Layout & Drawer controls */}
      <div
        className={`flex max-w-full flex-wrap items-center gap-1.5 ${
          isSplitView ? 'w-full justify-between' : 'justify-end'
        }`}
      >
        {/* Category & Status selects */}
        {!focusMode && (
          <div className="flex shrink-0 items-center gap-1.5">
            <select
              aria-label="文档分类"
              value={doc.category}
              disabled={busyAction === 'category'}
              onChange={(e) => void handleCategoryChange(e.target.value as DocumentCategory)}
              className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-medium text-slate-700 transition hover:border-slate-300 focus:border-indigo-400 focus:bg-white focus:outline-none"
            >
              {CATEGORY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>

            <select
              aria-label="阅读状态"
              value={doc.status}
              disabled={busyAction === 'status'}
              onChange={(e) => void handleStatusChange(e.target.value as DocumentStatus)}
              className={`rounded-md border px-2 py-1 text-xs font-medium transition focus:outline-none ${currentStatusMeta.pillClass}`}
            >
              {STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value} className="bg-white text-slate-800">
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* OS actions + Split + Focus + Drawer tabs + Close */}
        <div className="flex max-w-full flex-wrap items-center gap-1">
          {!focusMode && (
            <div className="flex shrink-0 items-center gap-0.5 rounded-lg border border-slate-200/80 bg-slate-50/70 p-0.5">
              <button
                type="button"
                onClick={() => void api.system.revealInExplorer(doc.filePath)}
                className="rounded-md p-1.5 text-slate-600 transition hover:bg-white hover:text-slate-900"
                title="在资源管理器中显示"
              >
                <FolderOpen className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => void api.system.openExternal(doc.filePath)}
                className="rounded-md p-1.5 text-slate-600 transition hover:bg-white hover:text-slate-900"
                title="使用系统默认程序打开"
              >
                <ExternalLink className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => void api.system.openInEditor(doc.filePath)}
                className="rounded-md p-1.5 text-slate-600 transition hover:bg-white hover:text-slate-900"
                title="使用外部编辑器打开"
              >
                <FileCode2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => void handleCopyPath()}
                className="rounded-md p-1.5 text-slate-600 transition hover:bg-white hover:text-slate-900"
                title={copiedPath ? '已复制绝对路径' : '复制文件绝对路径'}
              >
                {copiedPath ? (
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
              </button>
              {doc.storageMode === 'linked' && doc.linkStatus !== 'missing' && (
                <button
                  type="button"
                  disabled={busyAction === 'managed'}
                  onClick={() => void handleMoveToManaged()}
                  className={`inline-flex items-center gap-1 rounded-md text-[11px] font-medium text-indigo-700 transition hover:bg-indigo-50 disabled:opacity-50 ${
                    isSplitView ? 'p-1.5' : 'px-2 py-1'
                  }`}
                  title="收纳托管：复制文件到工作台托管目录，防原路径移动失链"
                >
                  {busyAction === 'managed' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <ArchiveRestore className="h-3.5 w-3.5" />
                  )}
                  {!isSplitView && <span className="hidden xl:inline">收纳托管</span>}
                </button>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={onRefreshContent}
            className="shrink-0 rounded-md border border-slate-200 bg-white p-1.5 text-slate-600 transition hover:bg-slate-50 hover:text-slate-900"
            title="重新读取磁盘最新文件"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>

          {onRequestSplit && (
            <button
              type="button"
              onClick={() => onRequestSplit(doc.id)}
              className={`inline-flex shrink-0 items-center gap-1 rounded-md border border-slate-200 bg-white text-xs font-medium text-slate-600 transition hover:bg-slate-50 hover:text-slate-900 ${
                isSplitView ? 'p-1.5' : 'px-2 py-1.5'
              }`}
              title="分屏对照阅读"
            >
              <Columns2 className="h-3.5 w-3.5" />
              {!isSplitView && !focusMode && <span className="hidden xl:inline">分屏</span>}
            </button>
          )}

          <button
            type="button"
            onClick={onToggleFocusMode}
            className={`inline-flex shrink-0 items-center gap-1 rounded-md border text-xs font-medium transition ${
              isSplitView ? 'p-1.5' : 'px-2 py-1.5'
            } ${
              focusMode
                ? 'border-indigo-200 bg-indigo-50 text-indigo-700'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900'
            }`}
            title={focusMode ? '退出专注阅读模式' : '切换专注阅读模式'}
          >
            {focusMode ? (
              <Minimize2 className="h-3.5 w-3.5" />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" />
            )}
            {!isSplitView && <span className="hidden 2xl:inline">{focusMode ? '退出专注' : '专注'}</span>}
          </button>

          {/* Side drawer tabs */}
          <div className="flex shrink-0 items-center gap-0.5 rounded-lg border border-slate-200/90 bg-slate-50 p-0.5">
            {DRAWER_BUTTONS.map(({ tab, label, icon: Icon }) => {
              const active = activeDrawerTab === tab;
              return (
                <button
                  key={tab}
                  type="button"
                  onClick={() => onToggleDrawerTab(tab)}
                  className={`inline-flex items-center gap-1 rounded-md text-xs font-medium transition ${
                    isSplitView ? 'p-1.5' : 'px-2 py-1'
                  } ${
                    active
                      ? 'bg-indigo-600 text-white shadow-2xs'
                      : 'text-slate-600 hover:bg-white hover:text-slate-900'
                  }`}
                  title={`${label}抽屉`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {!isSplitView && !focusMode && <span className="hidden lg:inline">{label}</span>}
                </button>
              );
            })}
          </div>

          {!isSplitView && onClosePane && (
            <button
              type="button"
              onClick={onClosePane}
              className="shrink-0 rounded-md border border-slate-200 bg-white p-1.5 text-slate-500 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600"
              title="关闭当前阅读窗格"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
