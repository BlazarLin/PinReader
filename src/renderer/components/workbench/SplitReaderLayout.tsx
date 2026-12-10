import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeftRight, Columns2, Equal, X } from 'lucide-react';
import { useWorkbenchStore } from '@renderer/stores/workbenchStore';
import { FILE_TYPE_META } from './docMeta';
import { ReaderPaneHost } from './ReaderPaneHost';

export function SplitReaderLayout() {
  const documents = useWorkbenchStore((s) => s.documents);
  const activeTabId = useWorkbenchStore((s) => s.activeTabId);
  const lastActiveDocTabId = useWorkbenchStore((s) => s.lastActiveDocTabId);
  const splitDocId = useWorkbenchStore((s) => s.splitDocId);
  const splitRatio = useWorkbenchStore((s) => s.splitRatio);
  const focusAnchor = useWorkbenchStore((s) => s.focusAnchor);
  const readerFocusMode = useWorkbenchStore((s) => s.readerFocusMode);

  const upsertDocument = useWorkbenchStore((s) => s.upsertDocument);
  const openDocument = useWorkbenchStore((s) => s.openDocument);
  const openSplitDocument = useWorkbenchStore((s) => s.openSplitDocument);
  const openHealthModal = useWorkbenchStore((s) => s.openHealthModal);
  const closeTab = useWorkbenchStore((s) => s.closeTab);
  const closeSplit = useWorkbenchStore((s) => s.closeSplit);
  const swapSplitPanes = useWorkbenchStore((s) => s.swapSplitPanes);
  const setSplitRatio = useWorkbenchStore((s) => s.setSplitRatio);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const [draggingDivider, setDraggingDivider] = useState(false);

  const primaryDocId = activeTabId === 'home' ? lastActiveDocTabId : activeTabId;
  const primaryDoc = primaryDocId
    ? documents.find((doc) => doc.id === primaryDocId) ?? null
    : null;
  const secondaryDoc =
    splitDocId && splitDocId !== primaryDocId
      ? documents.find((doc) => doc.id === splitDocId) ?? null
      : null;

  const handleMouseMove = useCallback(
    (e: MouseEvent) => {
      const container = containerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0) return;
      const pct = ((e.clientX - rect.left) / rect.width) * 100;
      setSplitRatio(pct);
    },
    [setSplitRatio]
  );

  useEffect(() => {
    if (!draggingDivider) return;
    const handleMouseUp = () => setDraggingDivider(false);
    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';

    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
  }, [draggingDivider, handleMouseMove]);

  if (!primaryDoc) {
    return (
      <div className="flex h-full items-center justify-center bg-[#f8fafc] text-sm text-slate-400">
        当前标签对应的文档不存在或已被移除
      </div>
    );
  }

  const primaryAnchor =
    focusAnchor && focusAnchor.docId === primaryDoc.id ? focusAnchor.anchor : null;
  const secondaryAnchor =
    secondaryDoc && focusAnchor && focusAnchor.docId === secondaryDoc.id
      ? focusAnchor.anchor
      : null;

  const secondaryOptions = documents.filter((doc) => doc.id !== primaryDoc.id);

  return (
    <div className="flex h-full min-h-0 flex-col bg-white">
      {/* Split Control Strip when Split View is Active (hidden in focus mode) */}
      {secondaryDoc && !readerFocusMode && (
        <div className="flex h-7 shrink-0 items-center justify-between gap-2 border-b border-indigo-100 bg-indigo-50/50 px-2.5 text-[11px] select-none">
          <div className="flex min-w-0 items-center gap-1.5 text-indigo-900">
            <Columns2 className="h-3 w-3 shrink-0 text-indigo-600" />
            <span className="font-medium">双栏对照</span>
            <span className="hidden text-indigo-600/80 sm:inline">
              ({splitRatio}% / {100 - splitRatio}%)
            </span>
          </div>

          <div className="flex items-center gap-1">
            <select
              aria-label="切换右侧分屏文档"
              value={secondaryDoc.id}
              onChange={(e) => {
                if (e.target.value) openSplitDocument(e.target.value);
              }}
              className="h-5 max-w-[200px] rounded border border-indigo-200/80 bg-white px-1.5 text-[11px] text-slate-700 outline-none focus:border-indigo-400"
            >
              {secondaryOptions.map((doc) => (
                <option key={doc.id} value={doc.id}>
                  右栏：[{FILE_TYPE_META[doc.fileType]?.short ?? doc.fileType.toUpperCase()}] {doc.title}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => setSplitRatio(50)}
              title="恢复 50 / 50 等宽"
              className="inline-flex h-5 items-center gap-1 rounded border border-indigo-200/80 bg-white px-1.5 text-slate-700 transition hover:bg-indigo-50"
            >
              <Equal className="h-3 w-3" />
              <span className="hidden md:inline">50/50</span>
            </button>

            <button
              type="button"
              onClick={swapSplitPanes}
              title="左右互换文档"
              className="inline-flex h-5 items-center gap-1 rounded border border-indigo-200/80 bg-white px-1.5 text-slate-700 transition hover:bg-indigo-50"
            >
              <ArrowLeftRight className="h-3 w-3" />
              <span className="hidden md:inline">左右互换</span>
            </button>

            <button
              type="button"
              onClick={closeSplit}
              title="关闭右侧分屏"
              className="inline-flex h-5 items-center gap-1 rounded border border-slate-200 bg-white px-1.5 text-slate-600 transition hover:bg-rose-50 hover:text-rose-600"
            >
              <X className="h-3 w-3" />
              <span className="hidden sm:inline">关闭分屏</span>
            </button>
          </div>
        </div>
      )}

      {/* Main Single or Dual Panes Container */}
      <div ref={containerRef} className="relative flex min-h-0 flex-1 overflow-hidden">
        {/* Primary Left Pane */}
        <div
          style={{ width: secondaryDoc ? `${splitRatio}%` : '100%' }}
          className="h-full min-w-0 shrink-0 overflow-hidden"
        >
          <ReaderPaneHost
            key={primaryDoc.id}
            doc={primaryDoc}
            allDocuments={documents}
            initialFocusAnchor={primaryAnchor}
            isSplitView={Boolean(secondaryDoc)}
            onDocumentUpdated={upsertDocument}
            onOpenDocument={(docId) => openDocument(docId)}
            onRequestSplit={(docId) => openSplitDocument(docId)}
            onRequestRelink={(doc) => openHealthModal(doc.id)}
            onClosePane={() => closeTab(primaryDoc.id)}
          />
        </div>

        {/* Draggable Resizer + Secondary Right Pane */}
        {secondaryDoc && (
          <>
            <div
              role="separator"
              aria-orientation="vertical"
              onMouseDown={() => setDraggingDivider(true)}
              onDoubleClick={() => setSplitRatio(50)}
              title="拖动调节左右比例，双击恢复 50/50"
              className={`group relative z-10 w-1.5 shrink-0 cursor-col-resize bg-slate-200/90 transition hover:bg-indigo-400 ${
                draggingDivider ? 'bg-indigo-500' : ''
              }`}
            >
              <div className="absolute top-1/2 left-1/2 h-8 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-slate-400/70 group-hover:bg-white" />
            </div>

            <div className="h-full min-w-0 flex-1 overflow-hidden">
              <ReaderPaneHost
                key={secondaryDoc.id}
                doc={secondaryDoc}
                allDocuments={documents}
                initialFocusAnchor={secondaryAnchor}
                isSplitView
                onDocumentUpdated={upsertDocument}
                onOpenDocument={(docId) => openDocument(docId)}
                onRequestSplit={(docId) => openSplitDocument(docId)}
                onRequestRelink={(doc) => openHealthModal(doc.id)}
                onClosePane={closeSplit}
              />
            </div>
          </>
        )}
      </div>
    </div>
  );
}
