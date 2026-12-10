import { useCallback, useEffect, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist/types/src/display/api';
import {
  AlertCircle,
  BookMarked,
  ChevronLeft,
  ChevronRight,
  FileText,
  Loader2,
  MoveHorizontal,
  RefreshCw,
  Rows3,
  X,
  ZoomIn,
  ZoomOut
} from 'lucide-react';
import { api } from '@renderer/lib/api';
import type { ViewerCommonProps } from './types';

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url
).toString();

type PdfViewMode = 'continuous' | 'single';

interface PdfInlineControlsProps {
  outlineCount: number;
  outlineOpen: boolean;
  currentPage: number;
  totalPages: number;
  pageInput: string;
  scale: number;
  viewMode: PdfViewMode;
  isSplitView: boolean;
  onToggleOutline: () => void;
  onPrevPage: () => void;
  onNextPage: () => void;
  onPageInputChange: (val: string) => void;
  onPageInputCommit: () => void;
  onZoomOut: () => void;
  onZoomReset: () => void;
  onZoomIn: () => void;
  onFitWidth: () => void;
  onToggleViewMode: () => void;
}

function PdfInlineControls({
  outlineCount,
  outlineOpen,
  currentPage,
  totalPages,
  pageInput,
  scale,
  viewMode,
  isSplitView,
  onToggleOutline,
  onPrevPage,
  onNextPage,
  onPageInputChange,
  onPageInputCommit,
  onZoomOut,
  onZoomReset,
  onZoomIn,
  onFitWidth,
  onToggleViewMode
}: PdfInlineControlsProps) {
  const showActiveOutline = outlineOpen && outlineCount > 0;
  return (
    <div className="flex shrink-0 items-center gap-1">
      {/* Bookmark / Outline Toggle */}
      <button
        type="button"
        onClick={onToggleOutline}
        disabled={outlineCount === 0}
        className={`inline-flex h-6 items-center justify-center rounded-md border px-1 text-[11px] font-medium transition disabled:cursor-not-allowed disabled:opacity-40 ${
          showActiveOutline
            ? 'border-indigo-200 bg-indigo-50 text-indigo-700'
            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900'
        }`}
        title={
          outlineCount > 0
            ? showActiveOutline
              ? '收起 PDF 书签大纲'
              : `展开 PDF 书签大纲 (${outlineCount})`
            : '该 PDF 无内置书签大纲'
        }
      >
        <BookMarked className="h-3.5 w-3.5" />
      </button>

      {/* Page Navigation Pill */}
      <div className="inline-flex h-6 items-center rounded-md border border-slate-200 bg-slate-50/70 px-0.5">
        <button
          type="button"
          onClick={onPrevPage}
          disabled={currentPage <= 1 || totalPages <= 0}
          className="rounded p-0.5 text-slate-600 transition hover:bg-white hover:text-slate-900 disabled:opacity-35"
          title="上一页"
        >
          <ChevronLeft className="h-3 w-3" />
        </button>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onPageInputCommit();
          }}
          className="flex items-center"
        >
          <input
            type="text"
            inputMode="numeric"
            aria-label="当前页码"
            value={pageInput}
            onChange={(e) => onPageInputChange(e.target.value.replace(/[^\d]/g, ''))}
            onBlur={onPageInputCommit}
            className="h-5 w-7 rounded bg-transparent text-center text-[11px] font-medium tabular-nums text-slate-800 focus:bg-white focus:ring-1 focus:ring-indigo-400 focus:outline-none"
          />
          <span className="pr-1 text-[11px] tabular-nums text-slate-400">
            /{totalPages || '-'}
          </span>
        </form>
        <button
          type="button"
          onClick={onNextPage}
          disabled={currentPage >= totalPages || totalPages <= 0}
          className="rounded p-0.5 text-slate-600 transition hover:bg-white hover:text-slate-900 disabled:opacity-35"
          title="下一页"
        >
          <ChevronRight className="h-3 w-3" />
        </button>
      </div>

      {/* Zoom Controls Pill */}
      <div className="inline-flex h-6 items-center rounded-md border border-slate-200 bg-slate-50/70 px-0.5">
        <button
          type="button"
          onClick={onZoomOut}
          disabled={scale <= 0.5}
          className="rounded p-0.5 text-slate-600 transition hover:bg-white hover:text-slate-900 disabled:opacity-35"
          title="缩小"
        >
          <ZoomOut className="h-3 w-3" />
        </button>
        <button
          type="button"
          onClick={onZoomReset}
          className="min-w-[34px] rounded px-0.5 text-center text-[11px] font-medium tabular-nums text-slate-700 transition hover:bg-white"
          title="重置为 100%"
        >
          {Math.round(scale * 100)}%
        </button>
        <button
          type="button"
          onClick={onZoomIn}
          disabled={scale >= 3}
          className="rounded p-0.5 text-slate-600 transition hover:bg-white hover:text-slate-900 disabled:opacity-35"
          title="放大"
        >
          <ZoomIn className="h-3 w-3" />
        </button>
      </div>

      {/* Fit Width */}
      <button
        type="button"
        onClick={onFitWidth}
        className="inline-flex h-6 items-center gap-0.5 rounded-md border border-slate-200 bg-white px-1.5 text-[11px] font-medium text-slate-600 transition hover:bg-slate-50 hover:text-slate-900"
        title="适应窗口宽度"
      >
        <MoveHorizontal className="h-3 w-3 shrink-0" />
        {!isSplitView && <span className="hidden lg:inline">适宽</span>}
      </button>

      {/* Continuous / Single Page Toggle */}
      <button
        type="button"
        onClick={onToggleViewMode}
        className="inline-flex h-6 items-center gap-0.5 rounded-md border border-slate-200 bg-white px-1.5 text-[11px] font-medium text-slate-600 transition hover:bg-slate-50 hover:text-slate-900"
        title={viewMode === 'continuous' ? '当前：连续滚动（点击切换单页模式）' : '当前：单页翻页（点击切换连续模式）'}
      >
        {viewMode === 'continuous' ? (
          <Rows3 className="h-3 w-3 shrink-0 text-indigo-600" />
        ) : (
          <FileText className="h-3 w-3 shrink-0 text-indigo-600" />
        )}
        {!isSplitView && (
          <span className="hidden lg:inline">{viewMode === 'continuous' ? '连续' : '单页'}</span>
        )}
      </button>
    </div>
  );
}

interface PdfOutlineNode {
  id: string;
  title: string;
  pageNumber: number | null;
  items: PdfOutlineNode[];
}

interface RawOutlineItem {
  title: string;
  dest: string | unknown[] | null;
  items?: RawOutlineItem[];
}

function toPdfUint8Array(binary: unknown): Uint8Array | null {
  if (!binary) return null;
  if (binary instanceof Uint8Array) {
    return binary.slice();
  }
  if (binary instanceof ArrayBuffer) {
    return new Uint8Array(binary.slice(0));
  }
  if (ArrayBuffer.isView(binary)) {
    return new Uint8Array(
      binary.buffer.slice(binary.byteOffset, binary.byteOffset + binary.byteLength)
    );
  }
  if (typeof binary === 'string' && binary.length > 0) {
    try {
      const cleaned = binary.includes(',') ? binary.slice(binary.indexOf(',') + 1) : binary;
      const binStr = atob(cleaned);
      const bytes = new Uint8Array(binStr.length);
      for (let i = 0; i < binStr.length; i++) {
        bytes[i] = binStr.charCodeAt(i);
      }
      return bytes;
    } catch {
      return null;
    }
  }
  return null;
}

async function resolveOutlinePageNumber(
  pdfDoc: PDFDocumentProxy,
  dest: string | unknown[] | null
): Promise<number | null> {
  if (!dest) return null;
  try {
    const resolved = typeof dest === 'string' ? await pdfDoc.getDestination(dest) : dest;
    if (!Array.isArray(resolved) || resolved.length === 0) return null;
    const ref = resolved[0];
    if (typeof ref === 'number') {
      return ref + 1;
    }
    if (ref && typeof ref === 'object') {
      const index = await pdfDoc.getPageIndex(ref as Parameters<PDFDocumentProxy['getPageIndex']>[0]);
      return index + 1;
    }
  } catch {
    return null;
  }
  return null;
}

async function buildOutlineTree(
  pdfDoc: PDFDocumentProxy,
  items: RawOutlineItem[],
  prefix = 'o'
): Promise<PdfOutlineNode[]> {
  const result: PdfOutlineNode[] = [];
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const id = `${prefix}-${i}`;
    const pageNumber = await resolveOutlinePageNumber(pdfDoc, item.dest);
    const children =
      item.items && item.items.length > 0
        ? await buildOutlineTree(pdfDoc, item.items, id)
        : [];
    result.push({
      id,
      title: item.title?.trim() || '未命名书签',
      pageNumber,
      items: children
    });
  }
  return result;
}

interface PdfPageCanvasProps {
  pdfDoc: PDFDocumentProxy;
  pageNumber: number;
  scale: number;
  estimatedWidth: number;
  estimatedHeight: number;
  lazy: boolean;
  isCurrent: boolean;
  registerPageRef?: (pageNumber: number, el: HTMLDivElement | null) => void;
}

function PdfPageCanvas({
  pdfDoc,
  pageNumber,
  scale,
  estimatedWidth,
  estimatedHeight,
  lazy,
  isCurrent,
  registerPageRef
}: PdfPageCanvasProps) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [shouldRender, setShouldRender] = useState<boolean>(!lazy);
  const [renderedSize, setRenderedSize] = useState<{ width: number; height: number } | null>(null);
  const [rendering, setRendering] = useState<boolean>(false);

  const setWrapperElement = useCallback(
    (el: HTMLDivElement | null) => {
      wrapperRef.current = el;
      registerPageRef?.(pageNumber, el);
    },
    [pageNumber, registerPageRef]
  );

  // Observe visibility for lazy rendering in continuous scroll mode
  useEffect(() => {
    if (!lazy) {
      setShouldRender(true);
      return;
    }
    const el = wrapperRef.current;
    if (!el) return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setShouldRender(true);
          }
        }
      },
      { rootMargin: '480px 0px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [lazy]);

  useEffect(() => {
    if (!shouldRender) return;
    let cancelled = false;
    let activeTask: RenderTask | null = null;

    const renderPage = async () => {
      try {
        setRendering(true);
        const page = await pdfDoc.getPage(pageNumber);
        if (cancelled) return;

        const viewport = page.getViewport({ scale });
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.max(1, Math.floor(viewport.width * dpr));
        canvas.height = Math.max(1, Math.floor(viewport.height * dpr));
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;

        setRenderedSize({
          width: Math.floor(viewport.width),
          height: Math.floor(viewport.height)
        });

        activeTask = page.render({
          canvas,
          canvasContext: ctx,
          viewport,
          transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined
        });

        await activeTask.promise;
        if (!cancelled) {
          setRendering(false);
        }
      } catch (err: unknown) {
        if (cancelled) return;
        const name = (err as { name?: string })?.name;
        if (name === 'RenderingCancelledException') return;
        setRendering(false);
      }
    };

    void renderPage();

    return () => {
      cancelled = true;
      if (activeTask) {
        try {
          activeTask.cancel();
        } catch {
          // ignore
        }
      }
    };
  }, [pdfDoc, pageNumber, scale, shouldRender]);

  const boxWidth = renderedSize?.width ?? Math.round(estimatedWidth * scale);
  const boxHeight = renderedSize?.height ?? Math.round(estimatedHeight * scale);

  return (
    <div
      ref={setWrapperElement}
      data-pdf-page={pageNumber}
      className="relative mx-auto flex flex-col items-center"
    >
      <div
        style={{ width: boxWidth, minHeight: boxHeight }}
        className={`relative overflow-hidden rounded-md bg-white shadow-sm ring-1 transition ${
          isCurrent ? 'ring-indigo-300/90' : 'ring-slate-200'
        }`}
      >
        <canvas ref={canvasRef} className="block" />
        {(!shouldRender || rendering) && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-white/55 text-xs text-slate-400">
            第 {pageNumber} 页
          </div>
        )}
      </div>
      <div className="mt-1.5 text-[11px] tabular-nums text-slate-400">P.{pageNumber}</div>
    </div>
  );
}

function OutlineList({
  nodes,
  depth = 0,
  currentPage,
  onSelectPage
}: {
  nodes: PdfOutlineNode[];
  depth?: number;
  currentPage: number;
  onSelectPage: (page: number) => void;
}) {
  return (
    <div className="space-y-0.5">
      {nodes.map((node) => {
        const isActive = node.pageNumber !== null && node.pageNumber === currentPage;
        return (
          <div key={node.id}>
            <button
              type="button"
              disabled={node.pageNumber === null}
              onClick={() => {
                if (node.pageNumber !== null) {
                  onSelectPage(node.pageNumber);
                }
              }}
              style={{ paddingLeft: `${8 + depth * 12}px` }}
              className={`flex w-full items-center justify-between gap-1 rounded-md py-1.5 pr-2 text-left text-xs transition ${
                isActive
                  ? 'bg-indigo-50 font-medium text-indigo-700'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              } disabled:cursor-default disabled:opacity-60`}
              title={node.title}
            >
              <span className="truncate">{node.title}</span>
              {node.pageNumber !== null && (
                <span className="shrink-0 text-[11px] tabular-nums text-slate-400">
                  {node.pageNumber}
                </span>
              )}
            </button>
            {node.items.length > 0 && (
              <OutlineList
                nodes={node.items}
                depth={depth + 1}
                currentPage={currentPage}
                onSelectPage={onSelectPage}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

export function PdfViewer({
  doc,
  reloadVersion = 0,
  focusRequest,
  isSplitView = false,
  onProgressChange,
  onReadError,
  onToolbarSlotsChange
}: ViewerCommonProps) {
  const initialZoom =
    typeof doc.progress.zoom === 'number' && doc.progress.zoom >= 0.5 && doc.progress.zoom <= 3
      ? doc.progress.zoom
      : 1;

  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [totalPages, setTotalPages] = useState<number>(doc.progress.totalPages ?? 0);
  const [currentPage, setCurrentPage] = useState<number>(Math.max(1, doc.progress.page ?? 1));
  const [pageInput, setPageInput] = useState<string>(String(Math.max(1, doc.progress.page ?? 1)));
  const [scale, setScale] = useState<number>(initialZoom);
  const [viewMode, setViewMode] = useState<PdfViewMode>('continuous');
  const [outline, setOutline] = useState<PdfOutlineNode[]>([]);
  const [outlineOpen, setOutlineOpen] = useState<boolean>(false);
  const [basePageSize, setBasePageSize] = useState<{ width: number; height: number }>({
    width: 612,
    height: 792
  });
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [localReloadTick, setLocalReloadTick] = useState<number>(0);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const pageRefsMap = useRef<Map<number, HTMLDivElement>>(new Map());
  const isProgrammaticScrollRef = useRef<boolean>(false);
  const isRestoringRef = useRef<boolean>(true);
  const userInteractedRef = useRef<boolean>(false);
  const pendingRestorePageRef = useRef<number | null>(null);
  const consumedFocusNonceRef = useRef<number>(0);
  const restoreReleaseTimerRef = useRef<number | null>(null);
  const rafScrollRef = useRef<number | null>(null);
  const currentPageRef = useRef<number>(currentPage);
  currentPageRef.current = currentPage;
  const totalPagesRef = useRef<number>(totalPages);
  totalPagesRef.current = totalPages;
  const scaleRef = useRef<number>(scale);
  scaleRef.current = scale;

  const latestProgressRef = useRef(doc.progress);
  if (!userInteractedRef.current) {
    latestProgressRef.current = doc.progress;
  }
  const latestFocusRequestRef = useRef(focusRequest);
  latestFocusRequestRef.current = focusRequest;

  const onProgressChangeRef = useRef(onProgressChange);
  onProgressChangeRef.current = onProgressChange;
  const onReadErrorRef = useRef(onReadError);
  onReadErrorRef.current = onReadError;
  const onToolbarSlotsChangeRef = useRef(onToolbarSlotsChange);
  onToolbarSlotsChangeRef.current = onToolbarSlotsChange;

  // Synchronize saved page & zoom immediately when switching to another PDF document
  useEffect(() => {
    const savedPage = Math.max(1, doc.progress.page ?? 1);
    const savedZoom =
      typeof doc.progress.zoom === 'number' && doc.progress.zoom >= 0.5 && doc.progress.zoom <= 3
        ? doc.progress.zoom
        : 1;
    isRestoringRef.current = true;
    userInteractedRef.current = false;
    consumedFocusNonceRef.current = 0;
    pendingRestorePageRef.current = null;
    latestProgressRef.current = doc.progress;
    setCurrentPage(savedPage);
    setPageInput(String(savedPage));
    setScale(savedZoom);
    setTotalPages(doc.progress.totalPages ?? 0);
  }, [doc.id]);

  const registerPageRef = useCallback((pageNum: number, el: HTMLDivElement | null) => {
    if (el) {
      pageRefsMap.current.set(pageNum, el);
    } else {
      pageRefsMap.current.delete(pageNum);
    }
  }, []);

  const emitProgress = useCallback((page: number, numPages: number, zoom: number, userInteracted: boolean) => {
    if (numPages <= 0) return;
    const clampedPage = Math.min(numPages, Math.max(1, page));
    const percent = Math.min(100, Math.max(0, Math.round((clampedPage / numPages) * 100)));
    const nextProgress = {
      page: clampedPage,
      totalPages: numPages,
      percent,
      zoom: Math.round(zoom * 100) / 100
    };
    if (userInteracted) {
      userInteractedRef.current = true;
      latestProgressRef.current = nextProgress;
    }
    onProgressChangeRef.current?.({
      progressType: 'pdf_page',
      progress: nextProgress,
      userInteracted
    });
  }, []);

  const jumpToPage = useCallback(
    (targetPage: number, userInteracted = true, smooth = true) => {
      const numPages = totalPagesRef.current;
      if (numPages <= 0) return;
      const clamped = Math.min(numPages, Math.max(1, Math.round(targetPage)));
      setCurrentPage(clamped);
      setPageInput(String(clamped));
      emitProgress(clamped, numPages, scaleRef.current, userInteracted);

      if (viewMode === 'continuous') {
        const el = pageRefsMap.current.get(clamped);
        if (el) {
          isProgrammaticScrollRef.current = true;
          el.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' });
          window.setTimeout(() => {
            isProgrammaticScrollRef.current = false;
          }, 420);
        }
      } else if (scrollContainerRef.current) {
        scrollContainerRef.current.scrollTop = 0;
      }
    },
    [emitProgress, viewMode]
  );

  // Load PDF document via IPC binary payload (fallback to local-doc:// protocolUrl)
  useEffect(() => {
    let cancelled = false;
    let loadedDoc: PDFDocumentProxy | null = null;
    isRestoringRef.current = true;
    pendingRestorePageRef.current = null;
    setLoading(true);
    setError(null);
    setPdfDoc(null);
    setOutline([]);
    pageRefsMap.current.clear();

    const load = async () => {
      try {
        const payload = await api.docs.readContent(doc.id, true);
        if (cancelled) return;

        const bytes = toPdfUint8Array(payload.binary);
        const loadingTask = bytes
          ? pdfjsLib.getDocument({ data: bytes })
          : pdfjsLib.getDocument({ url: payload.protocolUrl });

        const documentProxy = await loadingTask.promise;
        if (cancelled) {
          void documentProxy.destroy();
          return;
        }

        loadedDoc = documentProxy;
        const numPages = documentProxy.numPages;
        setPdfDoc(documentProxy);
        setTotalPages(numPages);

        // Measure first page dimensions for aspect-ratio placeholders & fit-width
        try {
          const firstPage = await documentProxy.getPage(1);
          const vp = firstPage.getViewport({ scale: 1 });
          if (!cancelled && vp.width > 0 && vp.height > 0) {
            setBasePageSize({ width: vp.width, height: vp.height });
          }
        } catch {
          // keep default letter ratio
        }

        // Load native PDF outline/bookmarks (default collapsed so viewport stays clean)
        try {
          const rawOutline = (await documentProxy.getOutline()) as RawOutlineItem[] | null;
          if (!cancelled && rawOutline && rawOutline.length > 0) {
            const parsed = await buildOutlineTree(documentProxy, rawOutline);
            if (!cancelled) {
              setOutline(parsed);
            }
          }
        } catch {
          // outline is optional
        }

        if (cancelled) return;

        const progress = latestProgressRef.current;
        const currentFocus = latestFocusRequestRef.current;
        let desiredPage = progress.page ?? 1;
        if (currentFocus?.anchor && currentFocus.nonce !== consumedFocusNonceRef.current) {
          consumedFocusNonceRef.current = currentFocus.nonce;
          if (typeof currentFocus.anchor.page === 'number') {
            desiredPage = currentFocus.anchor.page;
          } else if (typeof currentFocus.anchor.percent === 'number' && numPages > 0) {
            desiredPage = Math.max(1, Math.round((currentFocus.anchor.percent / 100) * numPages));
          }
        }

        const startPage = Math.min(numPages, Math.max(1, Math.round(desiredPage)));
        const restoredZoom =
          typeof progress.zoom === 'number' && progress.zoom >= 0.5 && progress.zoom <= 3
            ? progress.zoom
            : 1;

        setScale(restoredZoom);
        setCurrentPage(startPage);
        setPageInput(String(startPage));
        pendingRestorePageRef.current = startPage;
        setLoading(false);
      } catch (err: unknown) {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : 'PDF 文档加载失败';
        setError(msg);
        setLoading(false);
        isRestoringRef.current = false;
        onReadErrorRef.current?.(msg);
      }
    };

    void load();

    return () => {
      cancelled = true;
      if (loadedDoc) {
        void loadedDoc.destroy();
      }
    };
  }, [doc.id, reloadVersion, localReloadTick]);

  // Restore scroll position to target page after page placeholders mount, suppressing page-1 overwrite
  useEffect(() => {
    if (loading || !pdfDoc || pendingRestorePageRef.current === null) return;
    const targetPage = pendingRestorePageRef.current;
    let cancelled = false;
    let raf1: number | null = null;
    let raf2: number | null = null;

    const releaseRestoreLock = (delayMs: number) => {
      if (restoreReleaseTimerRef.current !== null) {
        window.clearTimeout(restoreReleaseTimerRef.current);
      }
      restoreReleaseTimerRef.current = window.setTimeout(() => {
        restoreReleaseTimerRef.current = null;
        isRestoringRef.current = false;
        isProgrammaticScrollRef.current = false;
      }, delayMs);
    };

    raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        if (cancelled) return;
        pendingRestorePageRef.current = null;

        if (viewMode === 'continuous' && targetPage > 1) {
          const el = pageRefsMap.current.get(targetPage);
          if (el) {
            isRestoringRef.current = true;
            isProgrammaticScrollRef.current = true;
            el.scrollIntoView({ behavior: 'auto', block: 'start' });
            releaseRestoreLock(450);
            return;
          }
        } else if (viewMode === 'single' && scrollContainerRef.current) {
          scrollContainerRef.current.scrollTop = 0;
        }
        releaseRestoreLock(200);
      });
    });

    return () => {
      cancelled = true;
      if (raf1 !== null) window.cancelAnimationFrame(raf1);
      if (raf2 !== null) window.cancelAnimationFrame(raf2);
    };
  }, [loading, pdfDoc, viewMode]);

  // Respond to runtime focusRequest.anchor.page
  useEffect(() => {
    if (!focusRequest?.anchor || !pdfDoc || loading) return;
    if (focusRequest.nonce === consumedFocusNonceRef.current) return;
    consumedFocusNonceRef.current = focusRequest.nonce;
    if (typeof focusRequest.anchor.page === 'number') {
      jumpToPage(focusRequest.anchor.page, true, true);
    } else if (typeof focusRequest.anchor.percent === 'number' && totalPages > 0) {
      const target = Math.max(1, Math.round((focusRequest.anchor.percent / 100) * totalPages));
      jumpToPage(target, true, true);
    }
  }, [focusRequest, pdfDoc, loading, totalPages, jumpToPage]);

  // Continuous scroll tracking -> determine currently visible page
  const handleScroll = useCallback(() => {
    if (viewMode !== 'continuous' || loading || isRestoringRef.current || isProgrammaticScrollRef.current) {
      return;
    }
    if (rafScrollRef.current !== null) return;

    rafScrollRef.current = window.requestAnimationFrame(() => {
      rafScrollRef.current = null;
      if (isRestoringRef.current || isProgrammaticScrollRef.current) return;
      const container = scrollContainerRef.current;
      if (!container || totalPagesRef.current <= 0) return;

      const containerRect = container.getBoundingClientRect();
      const targetLine = containerRect.top + containerRect.height * 0.35;
      let bestPage = currentPageRef.current;
      let bestDist = Number.POSITIVE_INFINITY;

      pageRefsMap.current.forEach((el, pageNum) => {
        const rect = el.getBoundingClientRect();
        const centerDist = Math.abs((rect.top + rect.bottom) / 2 - targetLine);
        if (centerDist < bestDist) {
          bestDist = centerDist;
          bestPage = pageNum;
        }
      });

      if (bestPage !== currentPageRef.current) {
        setCurrentPage(bestPage);
        setPageInput(String(bestPage));
        emitProgress(bestPage, totalPagesRef.current, scaleRef.current, true);
      }
    });
  }, [viewMode, loading, emitProgress]);

  useEffect(() => {
    return () => {
      if (rafScrollRef.current !== null) {
        window.cancelAnimationFrame(rafScrollRef.current);
      }
      if (restoreReleaseTimerRef.current !== null) {
        window.clearTimeout(restoreReleaseTimerRef.current);
      }
    };
  }, []);

  const applyZoom = useCallback(
    (nextZoom: number) => {
      const clamped = Math.min(3, Math.max(0.5, Math.round(nextZoom * 100) / 100));
      setScale(clamped);
      emitProgress(currentPageRef.current, totalPagesRef.current, clamped, true);
    },
    [emitProgress]
  );

  const handleFitWidth = useCallback(() => {
    const container = scrollContainerRef.current;
    if (!container || basePageSize.width <= 0) return;
    const available = Math.max(240, container.clientWidth - 48);
    applyZoom(available / basePageSize.width);
  }, [applyZoom, basePageSize.width]);

  const handlePageInputCommit = useCallback(() => {
    const parsed = Number.parseInt(pageInput, 10);
    if (Number.isFinite(parsed) && totalPages > 0) {
      jumpToPage(parsed, true, true);
    } else {
      setPageInput(String(currentPage));
    }
  }, [currentPage, jumpToPage, pageInput, totalPages]);

  const handleToggleOutline = useCallback(() => {
    setOutlineOpen((v) => !v);
  }, []);

  const handleToggleViewMode = useCallback(() => {
    setViewMode((prev) => {
      const next = prev === 'continuous' ? 'single' : 'continuous';
      if (next === 'continuous') {
        isRestoringRef.current = true;
        pendingRestorePageRef.current = currentPageRef.current;
      }
      return next;
    });
  }, []);

  // Register PDF inline controls into the single-row 36px ReaderToolbar
  useEffect(() => {
    onToolbarSlotsChangeRef.current?.({
      inlineControls: (
        <PdfInlineControls
          outlineCount={outline.length}
          outlineOpen={outlineOpen}
          currentPage={currentPage}
          totalPages={totalPages}
          pageInput={pageInput}
          scale={scale}
          viewMode={viewMode}
          isSplitView={isSplitView}
          onToggleOutline={handleToggleOutline}
          onPrevPage={() => jumpToPage(currentPage - 1)}
          onNextPage={() => jumpToPage(currentPage + 1)}
          onPageInputChange={setPageInput}
          onPageInputCommit={handlePageInputCommit}
          onZoomOut={() => applyZoom(scale - 0.15)}
          onZoomReset={() => applyZoom(1)}
          onZoomIn={() => applyZoom(scale + 0.15)}
          onFitWidth={handleFitWidth}
          onToggleViewMode={handleToggleViewMode}
        />
      )
    });
  }, [
    outline.length,
    outlineOpen,
    currentPage,
    totalPages,
    pageInput,
    scale,
    viewMode,
    isSplitView,
    handleToggleOutline,
    jumpToPage,
    handlePageInputCommit,
    applyZoom,
    handleFitWidth,
    handleToggleViewMode
  ]);

  useEffect(() => {
    return () => {
      onToolbarSlotsChangeRef.current?.(null);
    };
  }, []);

  const showOutlineSidebar = outlineOpen && outline.length > 0;
  const pageNumbers =
    pdfDoc && totalPages > 0
      ? viewMode === 'single'
        ? [currentPage]
        : Array.from({ length: totalPages }, (_, i) => i + 1)
      : [];

  return (
    <div className="flex h-full min-h-0 flex-col bg-slate-100/80">
      {/* Main body: Outline + PDF viewport */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {showOutlineSidebar && (
          <aside className="flex w-56 shrink-0 flex-col border-r border-slate-200/80 bg-white/95">
            <div className="flex items-center justify-between gap-1.5 border-b border-slate-100 px-3 py-2 text-[11px] font-semibold tracking-wide text-slate-500 uppercase">
              <span className="inline-flex items-center gap-1.5">
                <BookMarked className="h-3.5 w-3.5 text-indigo-500" />
                <span>PDF 书签</span>
              </span>
              <button
                type="button"
                onClick={handleToggleOutline}
                className="rounded p-0.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                title="收起 PDF 书签大纲"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-2">
              <OutlineList
                nodes={outline}
                currentPage={currentPage}
                onSelectPage={(page) => jumpToPage(page, true, true)}
              />
            </div>
          </aside>
        )}

        <div
          ref={scrollContainerRef}
          onScroll={handleScroll}
          className="min-w-0 flex-1 overflow-auto p-5"
        >
          {loading ? (
            <div className="flex h-64 flex-col items-center justify-center gap-2 text-sm text-slate-500">
              <Loader2 className="h-6 w-6 animate-spin text-indigo-500" />
              <span>正在解析并渲染 PDF 文档...</span>
            </div>
          ) : error ? (
            <div className="mx-auto mt-10 max-w-md rounded-xl border border-rose-200 bg-white p-5 text-center shadow-xs">
              <AlertCircle className="mx-auto mb-2 h-8 w-8 text-rose-500" />
              <div className="text-sm font-medium text-slate-800">PDF 加载失败</div>
              <p className="mt-1 text-xs text-slate-500">{error}</p>
              <button
                type="button"
                onClick={() => setLocalReloadTick((t) => t + 1)}
                className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                重试
              </button>
            </div>
          ) : pdfDoc ? (
            <div className="space-y-5 pb-8">
              {pageNumbers.map((pageNum) => (
                <PdfPageCanvas
                  key={`${doc.id}-${pageNum}`}
                  pdfDoc={pdfDoc}
                  pageNumber={pageNum}
                  scale={scale}
                  estimatedWidth={basePageSize.width}
                  estimatedHeight={basePageSize.height}
                  lazy={viewMode === 'continuous'}
                  isCurrent={pageNum === currentPage}
                  registerPageRef={registerPageRef}
                />
              ))}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
