import { useState } from 'react';
import {
  AlertTriangle,
  Archive,
  BookOpen,
  CheckCircle2,
  Columns2,
  Copy,
  ExternalLink,
  FolderOpen,
  HardDriveDownload,
  MoreHorizontal,
  Pin,
  PinOff,
  Play,
  RefreshCw,
  Trash2
} from 'lucide-react';
import { api } from '@renderer/lib/api';
import type { DocumentCategory, DocumentRecord } from '@shared/types';
import { useWorkbenchStore } from '@renderer/stores/workbenchStore';
import {
  CATEGORY_MAP,
  CATEGORY_OPTIONS,
  FILE_TYPE_META,
  LINK_STATUS_META,
  STATUS_META,
  formatFileSize,
  formatReadingProgress,
  formatRelativeTime,
  formatShortDir
} from './docMeta';

interface DocumentCardCommonProps {
  doc: DocumentRecord;
  showStatusBadge?: boolean;
}

function useDocQuickActions(doc: DocumentRecord) {
  const openDocument = useWorkbenchStore((s) => s.openDocument);
  const openSplitDocument = useWorkbenchStore((s) => s.openSplitDocument);
  const updateDocumentStatus = useWorkbenchStore((s) => s.updateDocumentStatus);
  const updateDocumentCategory = useWorkbenchStore((s) => s.updateDocumentCategory);
  const moveDocumentToManaged = useWorkbenchStore((s) => s.moveDocumentToManaged);
  const deleteDocument = useWorkbenchStore((s) => s.deleteDocument);
  const openHealthModal = useWorkbenchStore((s) => s.openHealthModal);
  const acknowledgeModified = useWorkbenchStore((s) => s.acknowledgeModified);
  const pushToast = useWorkbenchStore((s) => s.pushToast);

  const handleCopyPath = async (e?: React.MouseEvent) => {
    e?.stopPropagation();
    try {
      await api.system.copyPath(doc.filePath);
      pushToast({ tone: 'info', title: '已复制文件路径', description: doc.filePath, durationMs: 2200 });
    } catch {
      await navigator.clipboard?.writeText(doc.filePath).catch(() => {});
      pushToast({ tone: 'info', title: '已复制文件路径', durationMs: 2200 });
    }
  };

  const handleReveal = async (e?: React.MouseEvent) => {
    e?.stopPropagation();
    await api.system.revealInExplorer(doc.filePath);
  };

  const handleOpenExternal = async (e?: React.MouseEvent) => {
    e?.stopPropagation();
    const res = await api.system.openExternal(doc.filePath);
    if (!res.ok) {
      pushToast({
        tone: 'error',
        title: '外部打开失败',
        description: res.error ?? '无法调用系统默认程序'
      });
    }
  };

  return {
    open: () => openDocument(doc.id),
    openSplit: (e?: React.MouseEvent) => {
      e?.stopPropagation();
      openSplitDocument(doc.id);
    },
    markDone: (e?: React.MouseEvent) => {
      e?.stopPropagation();
      void updateDocumentStatus(doc.id, doc.status === 'done' ? 'reading' : 'done');
    },
    togglePin: (e?: React.MouseEvent) => {
      e?.stopPropagation();
      void updateDocumentStatus(doc.id, doc.status === 'pinned' ? 'reading' : 'pinned');
    },
    archive: (e?: React.MouseEvent) => {
      e?.stopPropagation();
      void updateDocumentStatus(doc.id, doc.status === 'archived' ? 'unread' : 'archived');
    },
    markUnread: (e?: React.MouseEvent) => {
      e?.stopPropagation();
      void updateDocumentStatus(doc.id, 'unread');
    },
    setCategory: (category: DocumentCategory) => {
      void updateDocumentCategory([doc.id], category);
    },
    moveToManaged: (e?: React.MouseEvent) => {
      e?.stopPropagation();
      void moveDocumentToManaged(doc.id);
    },
    remove: (e?: React.MouseEvent) => {
      e?.stopPropagation();
      void deleteDocument(doc.id, false);
    },
    relink: (e?: React.MouseEvent) => {
      e?.stopPropagation();
      openHealthModal(doc.id);
    },
    ackModifiedUnread: (e?: React.MouseEvent) => {
      e?.stopPropagation();
      void acknowledgeModified(doc.id, true);
    },
    copyPath: handleCopyPath,
    reveal: handleReveal,
    openExternal: handleOpenExternal
  };
}

/**
 * Hero card for the "正在阅读 (Continue Reading)" grid and card-mode library views.
 */
export function ReadingHeroCard({ doc, showStatusBadge = false }: DocumentCardCommonProps) {
  const actions = useDocQuickActions(doc);
  const progress = formatReadingProgress(doc);
  const fileMeta = FILE_TYPE_META[doc.fileType] ?? FILE_TYPE_META.txt;
  const catMeta = CATEGORY_MAP[doc.category] ?? CATEGORY_MAP.uncategorized;
  const statusMeta = STATUS_META[doc.status];
  const linkMeta = LINK_STATUS_META[doc.linkStatus];
  const isImageDoc = doc.fileType === 'image';

  return (
    <article
      onClick={actions.open}
      className="group relative flex cursor-pointer flex-col justify-between rounded-2xl border border-slate-200/90 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition duration-150 hover:-translate-y-0.5 hover:border-indigo-300/90 hover:shadow-[0_8px_24px_rgba(79,70,229,0.08)]"
    >
      {/* Top Row: Badges + Hover Quick Actions */}
      <div className="mb-3 flex items-start justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span
            className={`inline-flex items-center rounded-md border px-1.5 py-0.5 text-[10px] font-bold tracking-wide ${fileMeta.badgeClass}`}
          >
            {fileMeta.short}
          </span>
          <span
            className={`inline-flex items-center rounded-md border px-1.5 py-0.5 text-[11px] font-medium ${catMeta.badgeClass}`}
          >
            {catMeta.label}
          </span>
          {showStatusBadge && (
            <span
              className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-medium ${statusMeta.badgeClass}`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${statusMeta.dotClass}`} />
              {statusMeta.label}
            </span>
          )}
          {doc.linkStatus !== 'ok' && (
            <button
              type="button"
              onClick={actions.relink}
              className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold transition hover:opacity-85 ${linkMeta.badgeClass}`}
            >
              <AlertTriangle className="h-3 w-3" />
              {linkMeta.label}
            </button>
          )}
        </div>

        {/* Hover Quick Actions */}
        <div
          onClick={(e) => e.stopPropagation()}
          className="flex shrink-0 items-center gap-0.5 opacity-0 transition group-hover:opacity-100"
        >
          <button
            type="button"
            onClick={actions.markDone}
            title={doc.status === 'done' ? '恢复阅读中' : '标记为已读'}
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 transition hover:bg-emerald-50 hover:text-emerald-600"
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={actions.togglePin}
            title={doc.status === 'pinned' ? '取消常驻' : '置顶为常驻参考'}
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 transition hover:bg-purple-50 hover:text-purple-600"
          >
            {doc.status === 'pinned' ? (
              <PinOff className="h-3.5 w-3.5" />
            ) : (
              <Pin className="h-3.5 w-3.5" />
            )}
          </button>
          <button
            type="button"
            onClick={actions.openSplit}
            title="双栏分屏对照阅读"
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 transition hover:bg-indigo-50 hover:text-indigo-600"
          >
            <Columns2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={(e) => void actions.reveal(e)}
            title="在资源管理器中显示"
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
          >
            <FolderOpen className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={(e) => void actions.openExternal(e)}
            title="使用系统默认程序打开"
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
          >
            <ExternalLink className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Title & Summary */}
      <div className="mb-3.5 min-w-0">
        <h3 className="line-clamp-2 text-[15px] leading-snug font-semibold text-slate-900 group-hover:text-indigo-700">
          {doc.title}
        </h3>
        <p className="mt-1.5 line-clamp-1 text-xs text-slate-500">
          {doc.summary?.trim() || doc.filePath}
        </p>
      </div>

      {/* Tags */}
      {doc.tags.length > 0 && (
        <div className="mb-3 flex flex-wrap gap-1">
          {doc.tags.slice(0, 3).map((tag) => (
            <span
              key={tag.id}
              className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600"
            >
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{ backgroundColor: tag.color || '#6366f1' }}
              />
              {tag.name}
            </span>
          ))}
          {doc.tags.length > 3 && (
            <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-400">
              +{doc.tags.length - 3}
            </span>
          )}
        </div>
      )}

      {/* Progress Bar & Footer */}
      <div className="space-y-2 border-t border-slate-100 pt-3">
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <span
            className={`truncate font-medium ${isImageDoc ? 'text-teal-700' : 'text-indigo-700'}`}
          >
            {progress.label}
          </span>
          <span className="shrink-0 text-slate-400">{formatRelativeTime(doc.lastOpenedAt)}</span>
        </div>

        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
          <div
            className={`h-full rounded-full transition-all duration-300 ${
              isImageDoc
                ? 'bg-gradient-to-r from-teal-500 to-cyan-500'
                : 'bg-gradient-to-r from-indigo-500 to-blue-500'
            }`}
            style={{ width: `${Math.max(progress.percent, doc.status === 'reading' ? 6 : 0)}%` }}
          />
        </div>

        <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
          <span className="truncate" title={doc.dirPath}>
            {formatShortDir(doc.dirPath)}
            {doc.storageMode === 'managed' && (
              <span className="ml-1.5 rounded bg-slate-100 px-1 py-0.2 text-[10px] text-slate-500">
                托管
              </span>
            )}
          </span>
          <span className="inline-flex shrink-0 items-center gap-1 font-medium text-indigo-600 opacity-0 transition group-hover:opacity-100">
            <BookOpen className="h-3 w-3" />
            {isImageDoc ? '继续查看' : '继续阅读'}
          </span>
        </div>
      </div>
    </article>
  );
}

/**
 * Clean queue row for the "待读队列 (Unread)" and list-mode library views.
 */
export function UnreadQueueRow({ doc, showStatusBadge = false }: DocumentCardCommonProps) {
  const actions = useDocQuickActions(doc);
  const [menuOpen, setMenuOpen] = useState(false);

  const fileMeta = FILE_TYPE_META[doc.fileType] ?? FILE_TYPE_META.txt;
  const statusMeta = STATUS_META[doc.status];
  const linkMeta = LINK_STATUS_META[doc.linkStatus];
  const progress = formatReadingProgress(doc);

  return (
    <div
      onClick={actions.open}
      onMouseLeave={() => setMenuOpen(false)}
      className="group relative flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-white px-3.5 py-2.5 transition hover:border-indigo-300/80 hover:bg-indigo-50/20"
    >
      {/* Left: Format badge + Title + Metadata */}
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <span
          className={`flex h-8 w-10 shrink-0 items-center justify-center rounded-lg border text-[10px] font-bold tracking-wide ${fileMeta.badgeClass}`}
        >
          {fileMeta.short}
        </span>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="truncate text-sm font-medium text-slate-900 group-hover:text-indigo-700">
              {doc.title}
            </span>
            {showStatusBadge && (
              <span
                className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.2 text-[10px] font-medium ${statusMeta.badgeClass}`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${statusMeta.dotClass}`} />
                {statusMeta.label}
              </span>
            )}
            {doc.linkStatus !== 'ok' && (
              <button
                type="button"
                onClick={actions.relink}
                className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.2 text-[10px] font-semibold ${linkMeta.badgeClass}`}
              >
                <AlertTriangle className="h-2.5 w-2.5" />
                {linkMeta.label}
              </button>
            )}
            {doc.storageMode === 'managed' && (
              <span className="hidden shrink-0 rounded bg-slate-100 px-1.5 py-0.2 text-[10px] text-slate-500 sm:inline">
                托管
              </span>
            )}
          </div>

          <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-slate-400">
            <span className="max-w-[240px] truncate" title={doc.dirPath}>
              {formatShortDir(doc.dirPath)}
            </span>
            <span>·</span>
            <span>{formatFileSize(doc.fileSize)}</span>
            <span>·</span>
            <span>添加于 {formatRelativeTime(doc.addedAt)}</span>
            {doc.status === 'reading' && (progress.percent > 0 || doc.fileType === 'image') && (
              <>
                <span>·</span>
                <span
                  className={`font-medium ${doc.fileType === 'image' ? 'text-teal-600' : 'text-indigo-600'}`}
                >
                  {progress.label}
                </span>
              </>
            )}
            {doc.tags.slice(0, 2).map((tag) => (
              <span
                key={tag.id}
                className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-1.5 py-0.2 text-[10px] text-slate-600"
              >
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: tag.color || '#6366f1' }}
                />
                {tag.name}
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* Right: Inline Category Switcher + Primary Action + Quick Buttons */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex shrink-0 items-center gap-1.5"
      >
        <select
          aria-label="切换分类"
          value={doc.category}
          onChange={(e) => actions.setCategory(e.target.value as DocumentCategory)}
          className="h-7 rounded-lg border border-slate-200/90 bg-slate-50/90 px-2 text-[11px] font-medium text-slate-600 outline-none transition hover:border-slate-300 focus:border-indigo-400 focus:bg-white"
        >
          {CATEGORY_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>

        {doc.linkStatus === 'missing' ? (
          <button
            type="button"
            onClick={actions.relink}
            className="inline-flex h-7 items-center gap-1 rounded-lg bg-rose-600 px-2.5 text-xs font-medium text-white shadow-2xs transition hover:bg-rose-700"
          >
            <AlertTriangle className="h-3 w-3" />
            重定位
          </button>
        ) : doc.linkStatus === 'modified' ? (
          <button
            type="button"
            onClick={actions.ackModifiedUnread}
            className="inline-flex h-7 items-center gap-1 rounded-lg bg-orange-500 px-2.5 text-xs font-medium text-white shadow-2xs transition hover:bg-orange-600"
          >
            <RefreshCw className="h-3 w-3" />
            重标待读
          </button>
        ) : (
          <button
            type="button"
            onClick={actions.open}
            className="inline-flex h-7 items-center gap-1 rounded-lg bg-indigo-50 px-2.5 text-xs font-medium text-indigo-700 transition hover:bg-indigo-600 hover:text-white"
          >
            <Play className="h-3 w-3" />
            <span>
              {doc.status === 'unread' ? (doc.fileType === 'image' ? '查看图片' : '开始阅读') : '打开'}
            </span>
          </button>
        )}

        <button
          type="button"
          onClick={actions.markDone}
          title={doc.status === 'done' ? '恢复阅读中' : '标为已读'}
          className="hidden h-7 w-7 items-center justify-center rounded-lg text-slate-400 transition hover:bg-emerald-50 hover:text-emerald-600 sm:inline-flex"
        >
          <CheckCircle2 className="h-3.5 w-3.5" />
        </button>

        {/* Overflow menu for secondary actions */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            title="更多操作"
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
          >
            <MoreHorizontal className="h-4 w-4" />
          </button>

          {menuOpen && (
            <div className="absolute top-8 right-0 z-30 w-44 rounded-xl border border-slate-200 bg-white py-1 text-xs shadow-lg">
              <button
                type="button"
                onClick={(e) => {
                  setMenuOpen(false);
                  actions.openSplit(e);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-slate-700 hover:bg-slate-50"
              >
                <Columns2 className="h-3.5 w-3.5 text-indigo-500" />
                分屏对照打开
              </button>
              <button
                type="button"
                onClick={(e) => {
                  setMenuOpen(false);
                  actions.togglePin(e);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-slate-700 hover:bg-slate-50"
              >
                <Pin className="h-3.5 w-3.5 text-purple-500" />
                {doc.status === 'pinned' ? '取消常驻参考' : '设为常驻参考'}
              </button>
              {doc.storageMode === 'linked' && (
                <button
                  type="button"
                  onClick={(e) => {
                    setMenuOpen(false);
                    actions.moveToManaged(e);
                  }}
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-slate-700 hover:bg-slate-50"
                >
                  <HardDriveDownload className="h-3.5 w-3.5 text-blue-500" />
                  收纳至托管库
                </button>
              )}
              <button
                type="button"
                onClick={(e) => {
                  setMenuOpen(false);
                  void actions.copyPath(e);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-slate-700 hover:bg-slate-50"
              >
                <Copy className="h-3.5 w-3.5 text-slate-400" />
                复制文件路径
              </button>
              <button
                type="button"
                onClick={(e) => {
                  setMenuOpen(false);
                  void actions.reveal(e);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-slate-700 hover:bg-slate-50"
              >
                <FolderOpen className="h-3.5 w-3.5 text-slate-400" />
                在资源管理器中显示
              </button>
              <button
                type="button"
                onClick={(e) => {
                  setMenuOpen(false);
                  void actions.openExternal(e);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-slate-700 hover:bg-slate-50"
              >
                <ExternalLink className="h-3.5 w-3.5 text-slate-400" />
                外部默认程序打开
              </button>
              <button
                type="button"
                onClick={(e) => {
                  setMenuOpen(false);
                  actions.archive(e);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-slate-700 hover:bg-slate-50"
              >
                <Archive className="h-3.5 w-3.5 text-slate-400" />
                {doc.status === 'archived' ? '取消归档' : '归档文档'}
              </button>
              <div className="my-1 border-t border-slate-100" />
              <button
                type="button"
                onClick={(e) => {
                  setMenuOpen(false);
                  actions.remove(e);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-rose-600 hover:bg-rose-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                从工作台移除
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Compact card for the bottom "常驻参考 (Pinned)" quick-access shelf.
 */
export function PinnedCompactCard({ doc }: { doc: DocumentRecord }) {
  const actions = useDocQuickActions(doc);
  const fileMeta = FILE_TYPE_META[doc.fileType] ?? FILE_TYPE_META.txt;
  const catMeta = CATEGORY_MAP[doc.category] ?? CATEGORY_MAP.uncategorized;

  return (
    <div
      onClick={actions.open}
      className="group flex cursor-pointer items-center justify-between gap-2.5 rounded-xl border border-purple-200/70 bg-white px-3 py-2.5 shadow-2xs transition hover:border-purple-300 hover:bg-purple-50/30"
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <span
          className={`flex h-7 w-9 shrink-0 items-center justify-center rounded-md border text-[10px] font-bold ${fileMeta.badgeClass}`}
        >
          {fileMeta.short}
        </span>
        <div className="min-w-0">
          <div className="truncate text-xs font-semibold text-slate-800 group-hover:text-purple-700">
            {doc.title}
          </div>
          <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-slate-400">
            <span>{catMeta.label}</span>
            <span>·</span>
            <span className="truncate">{formatShortDir(doc.dirPath)}</span>
          </div>
        </div>
      </div>

      <div
        onClick={(e) => e.stopPropagation()}
        className="flex shrink-0 items-center gap-0.5 opacity-0 transition group-hover:opacity-100"
      >
        <button
          type="button"
          onClick={actions.openSplit}
          title="右侧分屏对照"
          className="inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-400 hover:bg-indigo-50 hover:text-indigo-600"
        >
          <Columns2 className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={actions.togglePin}
          title="取消常驻"
          className="inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-400 hover:bg-purple-100 hover:text-purple-700"
        >
          <PinOff className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
