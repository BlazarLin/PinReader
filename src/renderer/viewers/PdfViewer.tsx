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
import type { ViewerCommonProps, ViewerSelectionRect } from './types';

const PDF_TEXT_LAYER_STYLE_ID = 'docwb-pdf-text-layer-css';

const PDF_TEXT_LAYER_CSS = `
.docwb-pdf-text-layer {
  position: absolute;
  inset: 0;
  overflow: clip;
  opacity: 1;
  line-height: 1;
  text-align: initial;
  -webkit-text-size-adjust: none;
  text-size-adjust: none;
  forced-color-adjust: none;
  transform-origin: 0 0;
  caret-color: CanvasText;
  color-scheme: only light;
  z-index: 2;
  user-select: text;
  --min-font-size: 1;
  --text-scale-factor: calc(var(--total-scale-factor, 1) * var(--min-font-size));
  --min-font-size-inv: calc(1 / var(--min-font-size));
  --scale-round-x: 1px;
  --scale-round-y: 1px;
}
.docwb-pdf-text-layer :is(span, br) {
  color: transparent;
  position: absolute;
  white-space: pre;
  cursor: text;
  transform-origin: 0% 0%;
}
.docwb-pdf-text-layer > :not(.markedContent),
.docwb-pdf-text-layer .markedContent span:not(.markedContent) {
  z-index: 1;
  --font-height: 0;
  font-size: calc(var(--text-scale-factor) * var(--font-height));
  --scale-x: 1;
  --rotate: 0deg;
  transform: rotate(var(--rotate)) scaleX(var(--scale-x)) scale(var(--min-font-size-inv));
}
.docwb-pdf-text-layer .markedContent {
  display: contents;
}
.docwb-pdf-text-layer span[role="img"] {
  user-select: none;
  cursor: default;
}
.docwb-pdf-text-layer ::selection {
  background: rgba(99, 102, 241, 0.28);
}
.docwb-pdf-text-layer span.docwb-pdf-quote-flash {
  background-color: rgba(251, 191, 36, 0.46) !important;
  box-shadow: 0 0 0 2px rgba(251, 191, 36, 0.34);
  border-radius: 3px;
  transition: background-color 0.25s ease, box-shadow 0.25s ease;
}
.docwb-pdf-text-layer span.docwb-pdf-quote-flash-fade {
  background-color: rgba(251, 191, 36, 0) !important;
  box-shadow: 0 0 0 0 rgba(251, 191, 36, 0);
  transition: background-color 0.9s ease, box-shadow 0.9s ease;
}
`;

function ensurePdfTextLayerStyle(): void {
  if (typeof document === 'undefined') return;
  if (document.getElementById(PDF_TEXT_LAYER_STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = PDF_TEXT_LAYER_STYLE_ID;
  style.textContent = PDF_TEXT_LAYER_CSS;
  document.head.appendChild(style);
}

function normalizePdfText(str: string): string {
  return str.replace(/\s+/g, ' ').trim();
}

function matchSpansByQuote(textLayerEl: HTMLElement, rawQuote: string): HTMLSpanElement[] {
  const spans = Array.from(textLayerEl.querySelectorAll<HTMLSpanElement>('span')).filter(
    (s) => (s.textContent ?? '').length > 0
  );
  if (spans.length === 0) return [];

  const runSearch = (stripSpaces: boolean): HTMLSpanElement[] => {
    const cleanQuote = stripSpaces
      ? rawQuote.replace(/\s+/g, '').toLowerCase()
      : normalizePdfText(rawQuote).toLowerCase();
    if (cleanQuote.length < 2) return [];

    const needles = [cleanQuote.slice(0, 80)];
    if (cleanQuote.length > 36) needles.push(cleanQuote.slice(0, 36));
    if (cleanQuote.length > 18) needles.push(cleanQuote.slice(0, 18));

    let combined = '';
    const charOwners: Array<HTMLSpanElement | null> = [];
    for (const span of spans) {
      const piece = stripSpaces
        ? (span.textContent ?? '').replace(/\s+/g, '').toLowerCase()
        : normalizePdfText(span.textContent ?? '').toLowerCase();
      if (!piece) continue;
      if (!stripSpaces && combined.length > 0) {
        combined += ' ';
        charOwners.push(null);
      }
      for (let i = 0; i < piece.length; i++) {
        combined += piece[i];
        charOwners.push(span);
      }
    }

    for (const needle of needles) {
      const idx = combined.indexOf(needle);
      if (idx !== -1) {
        const hitSet = new Set<HTMLSpanElement>();
        const end = Math.min(charOwners.length, idx + needle.length);
        for (let i = idx; i < end; i++) {
          const owner = charOwners[i];
          if (owner) hitSet.add(owner);
        }
        if (hitSet.size > 0) {
          return Array.from(hitSet);
        }
      }
    }
    return [];
  };

  const primary = runSearch(false);
  return primary.length > 0 ? primary : runSearch(true);
}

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
  forceRender?: boolean;
  isCurrent: boolean;
  registerPageRef?: (pageNumber: number, el: HTMLDivElement | null) => void;
  onTextLayerRendered?: (pageNumber: number, textLayerEl: HTMLDivElement) => void;
}

function PdfPageCanvas({
  pdfDoc,
  pageNumber,
  scale,
  estimatedWidth,
  estimatedHeight,
  lazy,
  forceRender = false,
  isCurrent,
  registerPageRef,
  onTextLayerRendered
}: PdfPageCanvasProps) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const textLayerRef = useRef<HTMLDivElement | null>(null);
  const [shouldRender, setShouldRender] = useState<boolean>(!lazy || forceRender);
  const [renderedSize, setRenderedSize] = useState<{ width: number; height: number } | null>(null);
  const [rendering, setRendering] = useState<boolean>(false);

  const onTextLayerRenderedRef = useRef(onTextLayerRendered);
  onTextLayerRenderedRef.current = onTextLayerRendered;

  useEffect(() => {
    if (forceRender) {
      setShouldRender(true);
    }
  }, [forceRender]);

  const setWrapperElement = useCallback(
    (el: HTMLDivElement | null) => {
      wrapperRef.current = el;
      registerPageRef?.(pageNumber, el);
    },
    [pageNumber, registerPageRef]
  );

  // Observe visibility for lazy rendering in continuous scroll mode
  useEffect(() => {
    if (!lazy || forceRender) {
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
  }, [lazy, forceRender]);

  useEffect(() => {
    if (!shouldRender) return;
    let cancelled = false;
    let activeTask: RenderTask | null = null;
    let activeTextLayer: pdfjsLib.TextLayer | null = null;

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
        if (cancelled) return;
        setRendering(false);

        const textLayerEl = textLayerRef.current;
        if (textLayerEl) {
          textLayerEl.replaceChildren();
          textLayerEl.style.setProperty('--total-scale-factor', String(viewport.scale));
          const textContent = await page.getTextContent();
          if (cancelled) return;
          activeTextLayer = new pdfjsLib.TextLayer({
            textContentSource: textContent,
            container: textLayerEl,
            viewport
          });
          await activeTextLayer.render();
          if (!cancelled) {
            onTextLayerRenderedRef.current?.(pageNumber, textLayerEl);
          }
        }
      } catch (err: unknown) {
        if (cancelled) return;
        const name = (err as { name?: string })?.name;
        if (name === 'RenderingCancelledException' || name === 'AbortException') return;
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
      if (activeTextLayer) {
        try {
          activeTextLayer.cancel();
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
        data-pdf-page-card={pageNumber}
        style={{ width: boxWidth, minHeight: boxHeight }}
        className={`relative overflow-hidden rounded-md bg-white shadow-sm ring-1 transition ${
          isCurrent ? 'ring-indigo-300/90' : 'ring-slate-200'
        }`}
      >
        <canvas ref={canvasRef} className="block" />
        <div ref={textLayerRef} className="docwb-pdf-text-layer textLayer" />
        {(!shouldRender || rendering) && (
          <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-white/55 text-xs text-slate-400">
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
  onSelectionChange,
  onSelectionDetailChange,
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
  const [forceRenderPage, setForceRenderPage] = useState<number | null>(null);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const pageRefsMap = useRef<Map<number, HTMLDivElement>>(new Map());
  const isProgrammaticScrollRef = useRef<boolean>(false);
  const isRestoringRef = useRef<boolean>(true);
  const userInteractedRef = useRef<boolean>(false);
  const pendingRestorePageRef = useRef<number | null>(null);
  const pendingHighlightRef = useRef<{ page: number; quote?: string; nonce: number } | null>(null);
  const consumedFocusNonceRef = useRef<number>(0);
  const restoreReleaseTimerRef = useRef<number | null>(null);
  const rafScrollRef = useRef<number | null>(null);
  const selectionDebounceRef = useRef<number | null>(null);
  const activeFlashCleanupRef = useRef<(() => void) | null>(null);
  const hadSelectionRef = useRef<boolean>(false);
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
  const onSelectionChangeRef = useRef(onSelectionChange);
  onSelectionChangeRef.current = onSelectionChange;
  const onSelectionDetailChangeRef = useRef(onSelectionDetailChange);
  onSelectionDetailChangeRef.current = onSelectionDetailChange;
  const onReadErrorRef = useRef(onReadError);
  onReadErrorRef.current = onReadError;
  const onToolbarSlotsChangeRef = useRef(onToolbarSlotsChange);
  onToolbarSlotsChangeRef.current = onToolbarSlotsChange;

  useEffect(() => {
    ensurePdfTextLayerStyle();
  }, []);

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
    pendingHighlightRef.current = null;
    hadSelectionRef.current = false;
    latestProgressRef.current = doc.progress;
    setForceRenderPage(null);
    setCurrentPage(savedPage);
    setPageInput(String(savedPage));
    setScale(savedZoom);
    setTotalPages(doc.progress.totalPages ?? 0);
    onSelectionChangeRef.current?.('');
    onSelectionDetailChangeRef.current?.(null);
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
        let initialFocusQuote: string | undefined;
        let initialFocusNonce = 0;
        if (currentFocus?.anchor && currentFocus.nonce !== consumedFocusNonceRef.current) {
          consumedFocusNonceRef.current = currentFocus.nonce;
          initialFocusQuote = currentFocus.anchor.quote;
          initialFocusNonce = currentFocus.nonce;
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
        if (initialFocusNonce > 0) {
          setForceRenderPage(startPage);
          pendingHighlightRef.current = {
            page: startPage,
            quote: initialFocusQuote,
            nonce: initialFocusNonce
          };
        }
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

  const flashPageCard = useCallback((pageNum: number) => {
    const pageWrapper = pageRefsMap.current.get(pageNum);
    const card = pageWrapper?.querySelector<HTMLElement>(`[data-pdf-page-card="${pageNum}"]`);
    if (!card) return;
    if (activeFlashCleanupRef.current) {
      activeFlashCleanupRef.current();
      activeFlashCleanupRef.current = null;
    }

    const prevShadow = card.style.boxShadow;
    const prevTransition = card.style.transition;
    let fadeTimer: number | null = null;
    let clearTimer: number | null = null;
    let cleaned = false;

    const restore = () => {
      if (cleaned) return;
      cleaned = true;
      if (fadeTimer !== null) window.clearTimeout(fadeTimer);
      if (clearTimer !== null) window.clearTimeout(clearTimer);
      card.style.boxShadow = prevShadow;
      card.style.transition = prevTransition;
    };

    activeFlashCleanupRef.current = restore;
    card.style.transition = 'box-shadow 0.28s ease';
    card.style.boxShadow = '0 0 0 4px rgba(251, 191, 36, 0.55), 0 8px 24px rgba(251, 191, 36, 0.18)';

    fadeTimer = window.setTimeout(() => {
      if (cleaned) return;
      card.style.transition = 'box-shadow 0.9s ease';
      card.style.boxShadow = '0 0 0 0 rgba(251, 191, 36, 0)';
    }, 1450);

    clearTimer = window.setTimeout(() => {
      restore();
      if (activeFlashCleanupRef.current === restore) {
        activeFlashCleanupRef.current = null;
      }
    }, 2400);
  }, []);

  const highlightQuoteOnPage = useCallback(
    (pageNum: number, quote?: string, fallbackToCard = true): boolean => {
      const pageWrapper = pageRefsMap.current.get(pageNum);
      const textLayerEl = pageWrapper?.querySelector<HTMLElement>('.docwb-pdf-text-layer');
      if (quote && textLayerEl && textLayerEl.childElementCount > 0) {
        const matchedSpans = matchSpansByQuote(textLayerEl, quote);
        if (matchedSpans.length > 0) {
          if (activeFlashCleanupRef.current) {
            activeFlashCleanupRef.current();
            activeFlashCleanupRef.current = null;
          }
          let fadeTimer: number | null = null;
          let clearTimer: number | null = null;
          let cleaned = false;

          const restore = () => {
            if (cleaned) return;
            cleaned = true;
            if (fadeTimer !== null) window.clearTimeout(fadeTimer);
            if (clearTimer !== null) window.clearTimeout(clearTimer);
            for (const sp of matchedSpans) {
              sp.classList.remove('docwb-pdf-quote-flash', 'docwb-pdf-quote-flash-fade');
            }
          };

          activeFlashCleanupRef.current = restore;
          for (const sp of matchedSpans) {
            sp.classList.remove('docwb-pdf-quote-flash-fade');
            sp.classList.add('docwb-pdf-quote-flash');
          }
          isProgrammaticScrollRef.current = true;
          matchedSpans[0].scrollIntoView({ behavior: 'smooth', block: 'center' });
          window.setTimeout(() => {
            isProgrammaticScrollRef.current = false;
          }, 420);

          fadeTimer = window.setTimeout(() => {
            if (cleaned) return;
            for (const sp of matchedSpans) {
              sp.classList.add('docwb-pdf-quote-flash-fade');
            }
          }, 1450);

          clearTimer = window.setTimeout(() => {
            restore();
            if (activeFlashCleanupRef.current === restore) {
              activeFlashCleanupRef.current = null;
            }
          }, 2400);

          return true;
        }
      }

      if (fallbackToCard && pageWrapper) {
        flashPageCard(pageNum);
      }
      return false;
    },
    [flashPageCard]
  );

  const handleTextLayerRendered = useCallback(
    (pageNumber: number) => {
      const pending = pendingHighlightRef.current;
      if (!pending || pending.page !== pageNumber) return;
      pendingHighlightRef.current = null;
      highlightQuoteOnPage(pageNumber, pending.quote, true);
    },
    [highlightQuoteOnPage]
  );

  // Report PDF TextLayer selection to parent shell
  const reportSelection = useCallback(() => {
    const container = scrollContainerRef.current;
    const sel = window.getSelection();
    if (!container || !sel || sel.rangeCount === 0 || sel.isCollapsed) {
      if (hadSelectionRef.current) {
        hadSelectionRef.current = false;
        onSelectionChangeRef.current?.('');
        onSelectionDetailChangeRef.current?.(null);
      }
      return;
    }

    const range = sel.getRangeAt(0);
    const inPdf =
      container.contains(range.startContainer) || container.contains(range.endContainer);
    if (!inPdf) {
      if (hadSelectionRef.current) {
        hadSelectionRef.current = false;
        onSelectionDetailChangeRef.current?.(null);
      }
      return;
    }

    const text = normalizePdfText(sel.toString());
    if (text.length < 2) {
      if (hadSelectionRef.current) {
        hadSelectionRef.current = false;
        onSelectionChangeRef.current?.('');
        onSelectionDetailChangeRef.current?.(null);
      }
      return;
    }

    const startEl =
      range.startContainer.nodeType === Node.ELEMENT_NODE
        ? (range.startContainer as HTMLElement)
        : range.startContainer.parentElement;
    const pageHost = startEl?.closest<HTMLElement>('[data-pdf-page]');
    const parsedPage = pageHost ? Number.parseInt(pageHost.dataset.pdfPage ?? '', 10) : Number.NaN;
    const page = Number.isFinite(parsedPage) && parsedPage >= 1 ? parsedPage : currentPageRef.current;

    let rectObj = range.getBoundingClientRect();
    if (rectObj.width === 0 && rectObj.height === 0) {
      const rects = range.getClientRects();
      if (rects.length > 0) rectObj = rects[0];
    }
    const rect: ViewerSelectionRect | undefined =
      rectObj.width > 0 || rectObj.height > 0
        ? {
            top: rectObj.top,
            left: rectObj.left,
            bottom: rectObj.bottom,
            width: rectObj.width,
            height: rectObj.height
          }
        : undefined;

    const numPages = totalPagesRef.current;
    const percent = numPages > 0 ? Math.min(100, Math.max(0, Math.round((page / numPages) * 100))) : undefined;
    const scrollY = Math.round(container.scrollTop);

    hadSelectionRef.current = true;
    onSelectionChangeRef.current?.(text);
    onSelectionDetailChangeRef.current?.({
      text,
      anchor: {
        type: 'selection',
        page,
        percent,
        scrollY,
        quote: text.slice(0, 400)
      },
      rect
    });
  }, []);

  useEffect(() => {
    const handleSelectionChange = () => {
      if (selectionDebounceRef.current !== null) {
        window.clearTimeout(selectionDebounceRef.current);
      }
      selectionDebounceRef.current = window.setTimeout(() => {
        selectionDebounceRef.current = null;
        reportSelection();
      }, 80);
    };
    document.addEventListener('selectionchange', handleSelectionChange);
    return () => {
      document.removeEventListener('selectionchange', handleSelectionChange);
      if (selectionDebounceRef.current !== null) {
        window.clearTimeout(selectionDebounceRef.current);
        selectionDebounceRef.current = null;
      }
    };
  }, [reportSelection]);

  // Respond to runtime focusRequest.anchor.page & quote
  useEffect(() => {
    if (!focusRequest?.anchor || !pdfDoc || loading) return;
    if (focusRequest.nonce === consumedFocusNonceRef.current) return;
    consumedFocusNonceRef.current = focusRequest.nonce;

    const anchor = focusRequest.anchor;
    let targetPage = currentPageRef.current;
    if (typeof anchor.page === 'number' && Number.isFinite(anchor.page)) {
      targetPage = Math.min(totalPages || 1, Math.max(1, Math.round(anchor.page)));
    } else if (typeof anchor.percent === 'number' && totalPages > 0) {
      targetPage = Math.min(totalPages, Math.max(1, Math.round((anchor.percent / 100) * totalPages)));
    }

    setForceRenderPage(targetPage);
    jumpToPage(targetPage, true, true);

    const pageWrapper = pageRefsMap.current.get(targetPage);
    const textLayerEl = pageWrapper?.querySelector<HTMLElement>('.docwb-pdf-text-layer');
    if (textLayerEl && textLayerEl.childElementCount > 0) {
      pendingHighlightRef.current = null;
      highlightQuoteOnPage(targetPage, anchor.quote, true);
    } else {
      pendingHighlightRef.current = {
        page: targetPage,
        quote: anchor.quote,
        nonce: focusRequest.nonce
      };
      // If page has no text layer yet (e.g. scanned PDF or still rendering), flash card after jump if not fulfilled shortly
      window.setTimeout(() => {
        if (pendingHighlightRef.current?.nonce === focusRequest.nonce) {
          const wrapperNow = pageRefsMap.current.get(targetPage);
          const layerNow = wrapperNow?.querySelector<HTMLElement>('.docwb-pdf-text-layer');
          if (!layerNow || layerNow.childElementCount === 0) {
            flashPageCard(targetPage);
          }
        }
      }, 650);
    }
  }, [focusRequest, pdfDoc, loading, totalPages, jumpToPage, highlightQuoteOnPage, flashPageCard]);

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
      if (selectionDebounceRef.current !== null) {
        window.clearTimeout(selectionDebounceRef.current);
      }
      if (activeFlashCleanupRef.current) {
        activeFlashCleanupRef.current();
        activeFlashCleanupRef.current = null;
      }
      onSelectionDetailChangeRef.current?.(null);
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
          onMouseUp={reportSelection}
          onKeyUp={reportSelection}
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
                  forceRender={forceRenderPage === pageNum}
                  isCurrent={pageNum === currentPage}
                  registerPageRef={registerPageRef}
                  onTextLayerRendered={handleTextLayerRendered}
                />
              ))}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
