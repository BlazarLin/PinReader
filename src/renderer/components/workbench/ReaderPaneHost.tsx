import {
  AlertTriangle,
  BookOpen,
  Columns2,
  ExternalLink,
  FolderOpen,
  X
} from 'lucide-react';
import { api } from '@renderer/lib/api';
import type { DocumentRecord, NoteAnchor } from '@shared/types';
import {
  CATEGORY_MAP,
  FILE_TYPE_META,
  LINK_STATUS_META,
  STATUS_META,
  formatReadingProgress
} from './docMeta';

/**
 * Shared contract aligned 1:1 with `@renderer/components/reader/DocumentReaderPane`.
 * When merging `ui-workbench` and `ui-viewers`, swap the body of `ReaderPaneHost`
 * to directly render `<DocumentReaderPane {...props} />`.
 */
export interface DocumentReaderPaneProps {
  doc: DocumentRecord;
  allDocuments?: DocumentRecord[];
  initialFocusAnchor?: NoteAnchor | null;
  isSplitView?: boolean;
  onDocumentUpdated?: (doc: DocumentRecord) => void;
  onOpenDocument?: (docId: string) => void;
  onRequestSplit?: (docId: string) => void;
  onRequestRelink?: (doc: DocumentRecord) => void;
  onClosePane?: () => void;
}

export function ReaderPaneHost(props: DocumentReaderPaneProps) {
  const {
    doc,
    allDocuments = [],
    initialFocusAnchor,
    isSplitView = false,
    onRequestSplit,
    onRequestRelink,
    onClosePane
  } = props;

  const fileMeta = FILE_TYPE_META[doc.fileType];
  const catMeta = CATEGORY_MAP[doc.category] ?? CATEGORY_MAP.uncategorized;
  const statusMeta = STATUS_META[doc.status];
  const linkMeta = LINK_STATUS_META[doc.linkStatus];
  const progress = formatReadingProgress(doc);

  const splitCandidate = allDocuments.find((item) => item.id !== doc.id);

  return (
    <div className="flex h-full flex-col bg-white">
      {/* Placeholder Reader Header */}
      <div className="flex items-center justify-between gap-2 border-b border-slate-200/80 bg-slate-50/70 px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <span
            className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-bold ${fileMeta.badgeClass}`}
          >
            {fileMeta.short}
          </span>
          <h2 className="truncate text-sm font-semibold text-slate-900">{doc.title}</h2>
          <span
            className={`hidden shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-medium sm:inline-flex ${catMeta.badgeClass}`}
          >
            {catMeta.label}
          </span>
          <span
            className={`hidden shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-medium md:inline-flex ${statusMeta.badgeClass}`}
          >
            {statusMeta.label}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {!isSplitView && splitCandidate && onRequestSplit && (
            <button
              type="button"
              onClick={() => onRequestSplit(splitCandidate.id)}
              title="开启双栏分屏对照"
              className="inline-flex h-7 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-600 hover:bg-slate-50"
            >
              <Columns2 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">分屏</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void api.system.revealInExplorer(doc.filePath)}
            title="在资源管理器中显示"
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800"
          >
            <FolderOpen className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => void api.system.openExternal(doc.filePath)}
            title="使用系统默认程序打开"
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800"
          >
            <ExternalLink className="h-3.5 w-3.5" />
          </button>
          {onClosePane && (
            <button
              type="button"
              onClick={onClosePane}
              title="关闭此阅读窗格"
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Missing / Modified Banner */}
      {doc.linkStatus !== 'ok' && (
        <div className="flex items-center justify-between gap-2 border-b border-orange-200 bg-orange-50 px-4 py-2 text-xs text-orange-800">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-orange-600" />
            <span>
              当前文档状态：<strong>{linkMeta.label}</strong>（{doc.filePath}）
            </span>
          </div>
          {onRequestRelink && (
            <button
              type="button"
              onClick={() => onRequestRelink(doc)}
              className="rounded-lg bg-orange-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-orange-700"
            >
              重新定位 / 修复
            </button>
          )}
        </div>
      )}

      {/* Placeholder Canvas */}
      <div className="flex flex-1 flex-col items-center justify-center bg-[#f8fafc] p-8 text-center">
        <div className="w-full max-w-lg rounded-2xl border border-slate-200/90 bg-white p-6 shadow-xs">
          <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
            <BookOpen className="h-5 w-5" />
          </div>
          <h3 className="text-sm font-semibold text-slate-900">阅读器宿主已就绪</h3>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
            文档路径：<span className="font-mono text-slate-700">{doc.filePath}</span>
          </p>
          <p className="mt-1 text-xs text-slate-500">
            当前进度：<span className="font-medium text-indigo-700">{progress.label}</span>
          </p>
          {initialFocusAnchor && (
            <p className="mt-1 text-xs text-indigo-600">
              待跳转锚点：{initialFocusAnchor.headingText ?? initialFocusAnchor.type}
              {initialFocusAnchor.page ? ` (P.${initialFocusAnchor.page})` : ''}
            </p>
          )}
          <div className="mt-4 rounded-xl bg-slate-50 px-3 py-2 text-[11px] text-slate-400">
            合流阶段将在 ReaderPaneHost 中接入 @renderer/components/reader 全格式内置阅读器
          </div>
        </div>
      </div>
    </div>
  );
}
