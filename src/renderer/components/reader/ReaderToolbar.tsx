import { useCallback, useEffect, useState } from 'react';
import {
  ArchiveRestore,
  Check,
  CheckCircle2,
  Columns2,
  Copy,
  ExternalLink,
  FileCode2,
  FolderOpen,
  Loader2,
  Maximize2,
  Minimize2,
  MoreHorizontal,
  PanelRight,
  RefreshCw,
  X
} from 'lucide-react';
import type {
  DocumentCategory,
  DocumentFileType,
  DocumentRecord,
  DocumentStatus
} from '@shared/types';
import { api } from '@renderer/lib/api';
import type { ViewerToolbarSlots } from '@renderer/viewers/types';

export type DrawerTab = 'notes' | 'links' | 'snapshots' | 'ai';

export interface ReaderToolbarProps {
  doc: DocumentRecord;
  isSplitView?: boolean;
  focusMode: boolean;
  activeDrawerTab: DrawerTab | null;
  notesCount?: number;
  viewerSlots?: ViewerToolbarSlots | null;
  onToggleFocusMode: () => void;
  onToggleDrawer: () => void;
  onRefreshContent: () => void;
  onDocumentUpdated?: (doc: DocumentRecord) => void;
  onRequestSplit?: (docId: string) => void;
  onClosePane?: () => void;
}

const FILE_TYPE_META: Record<DocumentFileType, { label: string; className: string }> = {
  md: { label: 'MD', className: 'bg-sky-50 text-sky-700 border-sky-200/80' },
  html: { label: 'HTML', className: 'bg-orange-50 text-orange-700 border-orange-200/80' },
  pdf: { label: 'PDF', className: 'bg-rose-50 text-rose-700 border-rose-200/80' },
  txt: { label: 'TXT', className: 'bg-slate-100 text-slate-700 border-slate-200/90' },
  image: { label: 'IMG', className: 'bg-teal-50 text-teal-700 border-teal-200/80' }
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

export function ReaderToolbar({
  doc,
  isSplitView = false,
  focusMode,
  activeDrawerTab,
  notesCount = 0,
  viewerSlots,
  onToggleFocusMode,
  onToggleDrawer,
  onRefreshContent,
  onDocumentUpdated,
  onRequestSplit,
  onClosePane
}: ReaderToolbarProps) {
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [copiedPath, setCopiedPath] = useState<boolean>(false);
  const [menuOpen, setMenuOpen] = useState<boolean>(false);

  const typeMeta = FILE_TYPE_META[doc.fileType] ?? FILE_TYPE_META.txt;
  const currentStatusMeta =
    STATUS_OPTIONS.find((s) => s.value === doc.status) ?? STATUS_OPTIONS[0];

  const closeMenu = useCallback(() => {
    setMenuOpen(false);
  }, []);

  // Close overflow menu when switching document
  useEffect(() => {
    setMenuOpen(false);
  }, [doc.id]);

  // Close overflow menu on Escape before global handlers consume it
  useEffect(() => {
    if (!menuOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setMenuOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [menuOpen]);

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
      setMenuOpen(false);
    } finally {
      setBusyAction(null);
    }
  };

  const extraMenuNode = viewerSlots?.extraMenuContent
    ? viewerSlots.extraMenuContent({ closeMenu })
    : null;

  return (
    <header
      className={`relative z-30 flex h-9 min-h-9 shrink-0 items-center justify-between gap-1.5 border-b border-slate-200 bg-white py-1 shadow-2xs ${
        isSplitView ? 'px-2' : 'px-2.5'
      }`}
    >
      {/* Left: Format badge + Single-line truncated title (full path on hover tooltip) */}
      <div className="flex min-w-[56px] flex-1 items-center gap-1.5 overflow-hidden">
        <span
          className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-semibold leading-none tracking-wide ${typeMeta.className}`}
        >
          {typeMeta.label}
        </span>

        <h2
          className="min-w-0 flex-1 truncate text-[13px] font-semibold leading-tight text-slate-900"
          title={`${doc.title}\n${doc.filePath}`}
        >
          {doc.title}
        </h2>

        {doc.storageMode === 'managed' && !isSplitView && (
          <span
            className="hidden shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium leading-none text-slate-500 xl:inline"
            title="已收纳至工作台本地托管库"
          >
            托管
          </span>
        )}
      </div>

      {/* Center-Right + Right: Compact Category/Status + Viewer Inline Controls + Fixed 5 Icon Actions */}
      <div className="flex shrink-0 items-center gap-1">
        {/* Category & Status pill selects */}
        <div className="flex shrink-0 items-center gap-1">
          <select
            aria-label="文档分类"
            value={doc.category}
            disabled={busyAction === 'category'}
            onChange={(e) => void handleCategoryChange(e.target.value as DocumentCategory)}
            className={`h-6 rounded-md border border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-700 transition hover:border-slate-300 focus:border-indigo-400 focus:bg-white focus:outline-none ${
              isSplitView ? 'max-w-[68px] px-1' : 'px-1.5'
            }`}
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
            className={`h-6 rounded-md border text-[11px] font-medium transition focus:outline-none ${
              isSplitView ? 'max-w-[76px] px-1' : 'px-1.5'
            } ${currentStatusMeta.pillClass}`}
          >
            {STATUS_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value} className="bg-white text-slate-800">
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        {/* Viewer-specific inline micro-controls (MD TOC/%, PDF page/zoom/fit/mode, TXT search) */}
        {viewerSlots?.inlineControls && (
          <>
            <span className="mx-0.5 h-3.5 w-px shrink-0 bg-slate-200/90" aria-hidden="true" />
            <div className="flex shrink-0 items-center">{viewerSlots.inlineControls}</div>
          </>
        )}

        <span className="mx-0.5 h-3.5 w-px shrink-0 bg-slate-200/90" aria-hidden="true" />

        {/* Fixed compact action icon buttons */}
        <div className="flex shrink-0 items-center gap-0.5">
          {/* 1. Manual Reload */}
          <button
            type="button"
            onClick={onRefreshContent}
            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-transparent text-slate-600 transition hover:border-slate-200 hover:bg-slate-50 hover:text-slate-900"
            title="重新读取磁盘最新文件"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>

          {/* 2. Split View (single pane only) */}
          {!isSplitView && onRequestSplit && (
            <button
              type="button"
              onClick={() => onRequestSplit(doc.id)}
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-transparent text-slate-600 transition hover:border-slate-200 hover:bg-slate-50 hover:text-slate-900"
              title="分屏对照阅读"
            >
              <Columns2 className="h-3.5 w-3.5" />
            </button>
          )}

          {/* 3. Knowledge Drawer Toggle (consolidates Notes / Links / Snapshots / AI) */}
          <button
            type="button"
            onClick={onToggleDrawer}
            className={`relative inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border transition ${
              activeDrawerTab !== null
                ? 'border-indigo-200 bg-indigo-50 text-indigo-700'
                : 'border-transparent text-slate-600 hover:border-slate-200 hover:bg-slate-50 hover:text-slate-900'
            }`}
            title={
              activeDrawerTab !== null
                ? '收起知识抽屉'
                : notesCount > 0
                  ? `打开知识抽屉（已有 ${notesCount} 条笔记摘要）`
                  : '打开知识抽屉（笔记 / 关联 / 快照 / AI）'
            }
          >
            <PanelRight className="h-3.5 w-3.5" />
            {notesCount > 0 && (
              <span
                className="pointer-events-none absolute -top-1 -right-1 flex h-3.5 min-w-[14px] items-center justify-center rounded-full bg-amber-500 px-1 text-[9px] font-semibold leading-none text-white tabular-nums shadow-2xs ring-1 ring-white"
                aria-label={`${notesCount} 条笔记`}
              >
                {notesCount > 99 ? '99+' : notesCount}
              </span>
            )}
          </button>

          {/* 4. Focus Mode Toggle */}
          <button
            type="button"
            onClick={onToggleFocusMode}
            className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border transition ${
              focusMode
                ? 'border-indigo-200 bg-indigo-50 text-indigo-700'
                : 'border-transparent text-slate-600 hover:border-slate-200 hover:bg-slate-50 hover:text-slate-900'
            }`}
            title={focusMode ? '退出专注阅读模式 (Esc)' : '进入专注阅读模式 (Ctrl+Shift+F / F11)'}
          >
            {focusMode ? (
              <Minimize2 className="h-3.5 w-3.5" />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" />
            )}
          </button>

          {/* 5. Overflow Menu (`···`) */}
          <div className="relative">
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((v) => !v)}
              className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border transition ${
                menuOpen
                  ? 'border-slate-300 bg-slate-100 text-slate-900'
                  : 'border-transparent text-slate-600 hover:border-slate-200 hover:bg-slate-50 hover:text-slate-900'
              }`}
              title="更多操作"
            >
              <MoreHorizontal className="h-3.5 w-3.5" />
            </button>

            {menuOpen && (
              <>
                {/* Full-screen transparent click catcher so clicks inside HTML iframes also dismiss the menu */}
                <div
                  className="fixed inset-0 z-40"
                  aria-hidden="true"
                  onClick={closeMenu}
                />

                <div
                  role="menu"
                  className="absolute top-full right-0 z-50 mt-1.5 w-64 origin-top-right overflow-hidden rounded-xl border border-slate-200/95 bg-white text-xs text-slate-700 shadow-xl ring-1 ring-slate-900/5"
                >
                  {/* Primary OS & File actions */}
                  <div className="py-1">
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        void api.system.openExternal(doc.filePath);
                        closeMenu();
                      }}
                      className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-xs text-slate-700 transition hover:bg-slate-100"
                    >
                      <ExternalLink className="h-3.5 w-3.5 shrink-0 text-indigo-600" />
                      <span className="font-medium">
                        {doc.fileType === 'html' ? '在默认浏览器中打开' : '用系统默认程序打开'}
                      </span>
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        void api.system.revealInExplorer(doc.filePath);
                        closeMenu();
                      }}
                      className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-xs text-slate-700 transition hover:bg-slate-100"
                    >
                      <FolderOpen className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                      <span>在资源管理器中显示</span>
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        void api.system.openInEditor(doc.filePath);
                        closeMenu();
                      }}
                      className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-xs text-slate-700 transition hover:bg-slate-100"
                    >
                      <FileCode2 className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                      <span>用外部编辑器打开</span>
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => void handleCopyPath()}
                      className="flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left text-xs text-slate-700 transition hover:bg-slate-100"
                    >
                      <span className="inline-flex items-center gap-2">
                        {copiedPath ? (
                          <Check className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                        ) : (
                          <Copy className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                        )}
                        <span className={copiedPath ? 'font-medium text-emerald-700' : ''}>
                          {copiedPath ? '已复制文件路径' : '复制文件路径'}
                        </span>
                      </span>
                    </button>

                    {doc.storageMode === 'linked' && doc.linkStatus !== 'missing' ? (
                      <button
                        type="button"
                        role="menuitem"
                        disabled={busyAction === 'managed'}
                        onClick={() => void handleMoveToManaged()}
                        className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-xs text-indigo-700 transition hover:bg-indigo-50 disabled:opacity-50"
                        title="复制文件到工作台托管目录，防原路径移动失链"
                      >
                        {busyAction === 'managed' ? (
                          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                        ) : (
                          <ArchiveRestore className="h-3.5 w-3.5 shrink-0" />
                        )}
                        <span>收纳托管</span>
                      </button>
                    ) : doc.storageMode === 'managed' ? (
                      <div
                        className="flex w-full items-center gap-2 px-2.5 py-1.5 text-xs text-slate-400"
                        title="文件已复制到工作台本地托管目录"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                        <span>已收纳托管</span>
                      </div>
                    ) : null}
                  </div>

                  {/* Format-specific overflow section (HTML anchor jump & sandbox info; TXT display toggles) */}
                  {extraMenuNode && (
                    <div className="border-t border-slate-100">{extraMenuNode}</div>
                  )}

                  {/* Close pane / tab */}
                  {onClosePane && (
                    <div className="border-t border-slate-100 py-1">
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          closeMenu();
                          onClosePane();
                        }}
                        className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-xs text-rose-600 transition hover:bg-rose-50"
                      >
                        <X className="h-3.5 w-3.5 shrink-0" />
                        <span>{isSplitView ? '关闭当前分屏窗格' : '关闭此标签页'}</span>
                      </button>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}
