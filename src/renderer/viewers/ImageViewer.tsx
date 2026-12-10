import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ExternalLink,
  Grid2x2,
  Loader2,
  Maximize,
  RefreshCw,
  RotateCcw,
  RotateCw,
  ZoomIn,
  ZoomOut
} from 'lucide-react';
import { api } from '@renderer/lib/api';
import type { ViewerCommonProps } from './types';

const MIN_ZOOM = 0.1;
const MAX_ZOOM = 8;
const ZOOM_STEP = 0.25;

const CHECKERBOARD_STYLE: React.CSSProperties = {
  backgroundColor: '#f8fafc',
  backgroundImage:
    'linear-gradient(45deg, #e2e8f0 25%, transparent 25%), linear-gradient(-45deg, #e2e8f0 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #e2e8f0 75%), linear-gradient(-45deg, transparent 75%, #e2e8f0 75%)',
  backgroundSize: '16px 16px',
  backgroundPosition: '0 0, 0 8px, 8px -8px, -8px 0px'
};

function clampZoom(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(value * 1000) / 1000));
}

function normalizeRotation(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  const snapped = Math.round(value / 90) * 90;
  return ((snapped % 360) + 360) % 360;
}

function getFileBasename(filePath: string): string {
  const normalized = filePath.replace(/\\/g, '/');
  const idx = normalized.lastIndexOf('/');
  return idx >= 0 ? normalized.slice(idx + 1) : normalized;
}

function getFileExtension(filePath: string): string {
  const base = getFileBasename(filePath);
  const dot = base.lastIndexOf('.');
  return dot >= 0 ? base.slice(dot + 1).toLowerCase() : '';
}

function defaultCheckerboardForPath(filePath: string): boolean {
  const ext = getFileExtension(filePath);
  return ext === 'png' || ext === 'svg' || ext === 'webp' || ext === 'gif' || ext === 'ico' || ext === 'avif';
}

function buildFallbackProtocolUrl(docId: string, filePath: string): string {
  const base = getFileBasename(filePath) || 'image';
  return `local-doc://${encodeURIComponent(docId)}/${encodeURIComponent(base)}`;
}

function computeFitScale(
  naturalWidth: number,
  naturalHeight: number,
  rotation: number,
  viewportWidth: number,
  viewportHeight: number,
  allowUpscale: boolean
): number {
  if (naturalWidth <= 0 || naturalHeight <= 0 || viewportWidth <= 0 || viewportHeight <= 0) {
    return 1;
  }
  const quarterTurn = rotation % 180 !== 0;
  const effW = quarterTurn ? naturalHeight : naturalWidth;
  const effH = quarterTurn ? naturalWidth : naturalHeight;
  const padding = 40;
  const availW = Math.max(80, viewportWidth - padding);
  const availH = Math.max(80, viewportHeight - padding);
  const rawFit = Math.min(availW / effW, availH / effH);
  return clampZoom(allowUpscale ? rawFit : Math.min(1, rawFit));
}

interface ImageInlineControlsProps {
  naturalSize: { width: number; height: number } | null;
  fileExt: string;
  scale: number;
  fitMode: boolean;
  rotation: number;
  checkerboard: boolean;
  isSplitView: boolean;
  onZoomOut: () => void;
  onZoomIn: () => void;
  onZoomActual: () => void;
  onFitScreen: () => void;
  onRotateCw: () => void;
  onToggleCheckerboard: () => void;
  onResetView: () => void;
}

function ImageInlineControls({
  naturalSize,
  fileExt,
  scale,
  fitMode,
  rotation,
  checkerboard,
  isSplitView,
  onZoomOut,
  onZoomIn,
  onZoomActual,
  onFitScreen,
  onRotateCw,
  onToggleCheckerboard,
  onResetView
}: ImageInlineControlsProps) {
  const dimensionLabel =
    naturalSize && naturalSize.width > 0 && naturalSize.height > 0
      ? `${naturalSize.width} × ${naturalSize.height}`
      : fileExt === 'svg'
        ? 'SVG 矢量'
        : null;

  return (
    <div className="flex shrink-0 items-center gap-1">
      {/* Natural dimensions badge */}
      {dimensionLabel && !isSplitView && (
        <span
          className="hidden h-6 items-center rounded-md border border-slate-200/80 bg-slate-50 px-1.5 text-[11px] font-medium tabular-nums text-slate-500 lg:inline-flex"
          title={`原始尺寸：${dimensionLabel}`}
        >
          {dimensionLabel}
        </span>
      )}

      {/* Zoom pill: - / 100% / + */}
      <div className="inline-flex h-6 items-center rounded-md border border-slate-200 bg-slate-50/70 px-0.5">
        <button
          type="button"
          onClick={onZoomOut}
          disabled={scale <= MIN_ZOOM}
          className="rounded p-0.5 text-slate-600 transition hover:bg-white hover:text-slate-900 disabled:opacity-35"
          title="缩小"
        >
          <ZoomOut className="h-3 w-3" />
        </button>
        <button
          type="button"
          onClick={onZoomActual}
          className="min-w-[38px] rounded px-1 text-center text-[11px] font-medium tabular-nums text-slate-700 transition hover:bg-white"
          title="切换为 1:1 原始尺寸 (100%)"
        >
          {Math.round(scale * 100)}%
        </button>
        <button
          type="button"
          onClick={onZoomIn}
          disabled={scale >= MAX_ZOOM}
          className="rounded p-0.5 text-slate-600 transition hover:bg-white hover:text-slate-900 disabled:opacity-35"
          title="放大"
        >
          <ZoomIn className="h-3 w-3" />
        </button>
      </div>

      {/* Fit to screen */}
      <button
        type="button"
        onClick={onFitScreen}
        className={`inline-flex h-6 items-center gap-0.5 rounded-md border px-1.5 text-[11px] font-medium transition ${
          fitMode
            ? 'border-teal-200 bg-teal-50 text-teal-700'
            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900'
        }`}
        title="适应画布窗口 (双击画布可切换适屏 / 100%)"
      >
        <Maximize className="h-3 w-3 shrink-0" />
        {!isSplitView && <span className="hidden md:inline">适屏</span>}
      </button>

      {/* 1:1 Original size quick button (shown when space permits) */}
      {!isSplitView && (
        <button
          type="button"
          onClick={onZoomActual}
          className={`hidden h-6 items-center rounded-md border px-1.5 text-[11px] font-medium tabular-nums transition xl:inline-flex ${
            !fitMode && Math.abs(scale - 1) < 0.01
              ? 'border-teal-200 bg-teal-50 text-teal-700'
              : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900'
          }`}
          title="1:1 原始像素尺寸"
        >
          1:1
        </button>
      )}

      {/* Rotate 90° clockwise */}
      <button
        type="button"
        onClick={onRotateCw}
        className={`inline-flex h-6 w-6 items-center justify-center rounded-md border transition ${
          rotation !== 0
            ? 'border-indigo-200 bg-indigo-50 text-indigo-700'
            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900'
        }`}
        title={`顺时针旋转 90°（当前 ${rotation}°）`}
      >
        <RotateCw className="h-3 w-3" />
      </button>

      {/* Transparent checkerboard background toggle */}
      <button
        type="button"
        onClick={onToggleCheckerboard}
        className={`inline-flex h-6 w-6 items-center justify-center rounded-md border transition ${
          checkerboard
            ? 'border-teal-200 bg-teal-50 text-teal-700'
            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900'
        }`}
        title={checkerboard ? '关闭透明棋盘格背景' : '开启透明棋盘格背景'}
      >
        <Grid2x2 className="h-3 w-3" />
      </button>

      {/* Reset view */}
      <button
        type="button"
        onClick={onResetView}
        className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-50 hover:text-slate-900"
        title="重置视图（适屏 + 归零旋转与平移）"
      >
        <RotateCcw className="h-3 w-3" />
      </button>
    </div>
  );
}

interface ImageOverflowMenuSectionProps {
  naturalSize: { width: number; height: number } | null;
  fileExt: string;
  scale: number;
  rotation: number;
  checkerboard: boolean;
  onFitScreen: () => void;
  onZoomActual: () => void;
  onRotateCw: () => void;
  onToggleCheckerboard: () => void;
  onResetView: () => void;
  onCloseMenu: () => void;
}

function ImageOverflowMenuSection({
  naturalSize,
  fileExt,
  scale,
  rotation,
  checkerboard,
  onFitScreen,
  onZoomActual,
  onRotateCw,
  onToggleCheckerboard,
  onResetView,
  onCloseMenu
}: ImageOverflowMenuSectionProps) {
  return (
    <div className="space-y-2 px-2.5 py-2">
      <div className="text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
        图片视图
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        <button
          type="button"
          onClick={() => {
            onFitScreen();
            onCloseMenu();
          }}
          className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-700 transition hover:bg-slate-100"
        >
          适应画布
        </button>
        <button
          type="button"
          onClick={() => {
            onZoomActual();
            onCloseMenu();
          }}
          className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-700 transition hover:bg-slate-100"
        >
          1:1 原始尺寸
        </button>
        <button
          type="button"
          onClick={() => {
            onRotateCw();
          }}
          className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-700 transition hover:bg-slate-100"
        >
          顺时针 90°
        </button>
        <button
          type="button"
          onClick={() => {
            onResetView();
            onCloseMenu();
          }}
          className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-700 transition hover:bg-slate-100"
        >
          重置视图
        </button>
      </div>
      <button
        type="button"
        onClick={onToggleCheckerboard}
        className="flex w-full items-center justify-between rounded-md border border-slate-200/80 bg-white px-2 py-1 text-[11px] text-slate-700 transition hover:bg-slate-50"
      >
        <span>透明棋盘格背景</span>
        <span className={checkerboard ? 'font-medium text-teal-700' : 'text-slate-400'}>
          {checkerboard ? '开' : '关'}
        </span>
      </button>
      <div className="rounded-lg border border-slate-200/80 bg-slate-50/80 px-2.5 py-1.5 text-[11px] text-slate-500">
        <div className="flex items-center justify-between">
          <span>像素尺寸</span>
          <span className="font-medium tabular-nums text-slate-700">
            {naturalSize && naturalSize.width > 0
              ? `${naturalSize.width} × ${naturalSize.height}`
              : fileExt === 'svg'
                ? '矢量 (SVG)'
                : '加载中'}
          </span>
        </div>
        <div className="mt-0.5 flex items-center justify-between">
          <span>格式 / 缩放 / 旋转</span>
          <span className="tabular-nums text-slate-700">
            {(fileExt || 'IMG').toUpperCase()} · {Math.round(scale * 100)}% · {rotation}°
          </span>
        </div>
      </div>
    </div>
  );
}

export function ImageViewer({
  doc,
  reloadVersion = 0,
  isSplitView = false,
  onProgressChange,
  onReadError,
  onToolbarSlotsChange
}: ViewerCommonProps) {
  const hasSavedZoom =
    typeof doc.progress.zoom === 'number' &&
    doc.progress.zoom >= MIN_ZOOM &&
    doc.progress.zoom <= MAX_ZOOM;

  const [baseUrlEntry, setBaseUrlEntry] = useState<{ docId: string; url: string }>(() => ({
    docId: doc.id,
    url: buildFallbackProtocolUrl(doc.id, doc.filePath)
  }));
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [localReloadTick, setLocalReloadTick] = useState<number>(0);

  const [naturalSize, setNaturalSize] = useState<{ width: number; height: number } | null>(null);
  const [scale, setScale] = useState<number>(() =>
    hasSavedZoom ? clampZoom(doc.progress.zoom!) : 1
  );
  const [fitMode, setFitMode] = useState<boolean>(() => !hasSavedZoom);
  const [rotation, setRotation] = useState<number>(() => normalizeRotation(doc.progress.rotation));
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [dragging, setDragging] = useState<boolean>(false);
  const [animateTransform, setAnimateTransform] = useState<boolean>(false);
  const [checkerboard, setCheckerboard] = useState<boolean>(() =>
    defaultCheckerboardForPath(doc.filePath)
  );

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const dragStartRef = useRef<{ pointerX: number; pointerY: number; panX: number; panY: number } | null>(
    null
  );
  const scaleRef = useRef<number>(scale);
  scaleRef.current = scale;
  const rotationRef = useRef<number>(rotation);
  rotationRef.current = rotation;
  const panRef = useRef<{ x: number; y: number }>(pan);
  panRef.current = pan;
  const fitModeRef = useRef<boolean>(fitMode);
  fitModeRef.current = fitMode;
  const naturalSizeRef = useRef<{ width: number; height: number } | null>(naturalSize);
  naturalSizeRef.current = naturalSize;
  const docRef = useRef(doc);
  docRef.current = doc;
  const reportedOpenDocIdRef = useRef<string>('');
  const animTimerRef = useRef<number | null>(null);

  const onProgressChangeRef = useRef(onProgressChange);
  onProgressChangeRef.current = onProgressChange;
  const onReadErrorRef = useRef(onReadError);
  onReadErrorRef.current = onReadError;
  const onToolbarSlotsChangeRef = useRef(onToolbarSlotsChange);
  onToolbarSlotsChangeRef.current = onToolbarSlotsChange;

  const fileExt = useMemo(() => getFileExtension(doc.filePath), [doc.filePath]);

  const triggerSmoothTransform = useCallback(() => {
    setAnimateTransform(true);
    if (animTimerRef.current !== null) {
      window.clearTimeout(animTimerRef.current);
    }
    animTimerRef.current = window.setTimeout(() => {
      animTimerRef.current = null;
      setAnimateTransform(false);
    }, 150);
  }, []);

  useEffect(() => {
    return () => {
      if (animTimerRef.current !== null) {
        window.clearTimeout(animTimerRef.current);
      }
    };
  }, []);

  const emitProgress = useCallback(
    (nextZoom: number, nextRotation: number, userInteracted: boolean) => {
      onProgressChangeRef.current?.({
        progressType: 'image_view',
        progress: {
          percent: 100,
          zoom: Math.round(nextZoom * 100) / 100,
          rotation: nextRotation
        },
        userInteracted
      });
    },
    []
  );

  // Reset per-document view state when doc.id changes
  useEffect(() => {
    const savedZoom = docRef.current.progress.zoom;
    const validSavedZoom =
      typeof savedZoom === 'number' && savedZoom >= MIN_ZOOM && savedZoom <= MAX_ZOOM;
    const savedRot = normalizeRotation(docRef.current.progress.rotation);

    setNaturalSize(null);
    setScale(validSavedZoom ? clampZoom(savedZoom) : 1);
    setFitMode(!validSavedZoom);
    setRotation(savedRot);
    setPan({ x: 0, y: 0 });
    setCheckerboard(defaultCheckerboardForPath(docRef.current.filePath));
  }, [doc.id]);

  // Fetch canonical protocolUrl from main process
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    api.docs
      .readContent(doc.id, false)
      .then((payload) => {
        if (cancelled) return;
        const url = payload.protocolUrl || buildFallbackProtocolUrl(doc.id, doc.filePath);
        setBaseUrlEntry({ docId: doc.id, url });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : '无法读取本地图片文件';
        setError(msg);
        setLoading(false);
        onReadErrorRef.current?.(msg);
      });

    return () => {
      cancelled = true;
    };
  }, [doc.id, doc.filePath, reloadVersion, localReloadTick]);

  const imageSrc = useMemo(() => {
    const baseUrl =
      baseUrlEntry.docId === doc.id
        ? baseUrlEntry.url
        : buildFallbackProtocolUrl(doc.id, doc.filePath);
    const version = reloadVersion + localReloadTick;
    if (version <= 0) return baseUrl;
    const sep = baseUrl.includes('?') ? '&' : '?';
    return `${baseUrl}${sep}_r=${version}`;
  }, [baseUrlEntry, doc.id, doc.filePath, reloadVersion, localReloadTick]);

  const measureFitScale = useCallback((rot: number, allowUpscale = false): number => {
    const viewport = viewportRef.current;
    const size = naturalSizeRef.current;
    if (!viewport || !size) return 1;
    return computeFitScale(
      size.width,
      size.height,
      rot,
      viewport.clientWidth,
      viewport.clientHeight,
      allowUpscale
    );
  }, []);

  // Re-fit smoothly on container resize when in fitMode
  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport || typeof ResizeObserver === 'undefined') return;

    const observer = new ResizeObserver(() => {
      if (!fitModeRef.current || !naturalSizeRef.current) return;
      const next = computeFitScale(
        naturalSizeRef.current.width,
        naturalSizeRef.current.height,
        rotationRef.current,
        viewport.clientWidth,
        viewport.clientHeight,
        false
      );
      setScale(next);
      setPan({ x: 0, y: 0 });
    });

    observer.observe(viewport);
    return () => observer.disconnect();
  }, []);

  const handleImageLoad = useCallback(
    (e: React.SyntheticEvent<HTMLImageElement>) => {
      const img = e.currentTarget;
      const natW = img.naturalWidth || img.width || 0;
      const natH = img.naturalHeight || img.height || 0;
      const nextSize = natW > 0 && natH > 0 ? { width: natW, height: natH } : null;
      naturalSizeRef.current = nextSize;
      setNaturalSize(nextSize);
      setLoading(false);
      setError(null);

      let effectiveZoom = scaleRef.current;
      if (fitModeRef.current && nextSize && viewportRef.current) {
        effectiveZoom = computeFitScale(
          nextSize.width,
          nextSize.height,
          rotationRef.current,
          viewportRef.current.clientWidth,
          viewportRef.current.clientHeight,
          false
        );
        setScale(effectiveZoom);
        setPan({ x: 0, y: 0 });
      }

      // Report initial view on first open so unread images transition to reading and persist state
      const currentDoc = docRef.current;
      if (reportedOpenDocIdRef.current !== currentDoc.id) {
        reportedOpenDocIdRef.current = currentDoc.id;
        const needsInitialPersist =
          currentDoc.status === 'unread' || typeof currentDoc.progress.zoom !== 'number';
        emitProgress(effectiveZoom, rotationRef.current, needsInitialPersist);
      }
    },
    [emitProgress]
  );

  const handleImageError = useCallback(() => {
    const msg = '图片解码失败或文件已损坏/丢失';
    setError(msg);
    setLoading(false);
    onReadErrorRef.current?.(msg);
  }, []);

  const applyZoom = useCallback(
    (nextZoom: number, options?: { anchorX?: number; anchorY?: number; smooth?: boolean }) => {
      const prevZoom = scaleRef.current;
      const clamped = clampZoom(nextZoom);
      if (Math.abs(clamped - prevZoom) < 0.001 && !fitModeRef.current) return;

      if (options?.smooth) {
        triggerSmoothTransform();
      } else {
        setAnimateTransform(false);
      }

      setFitMode(false);
      setScale(clamped);

      if (
        typeof options?.anchorX === 'number' &&
        typeof options?.anchorY === 'number' &&
        viewportRef.current
      ) {
        const rect = viewportRef.current.getBoundingClientRect();
        const dx = options.anchorX - (rect.left + rect.width / 2);
        const dy = options.anchorY - (rect.top + rect.height / 2);
        const ratio = clamped / prevZoom;
        const prevPan = panRef.current;
        setPan({
          x: dx - (dx - prevPan.x) * ratio,
          y: dy - (dy - prevPan.y) * ratio
        });
      }

      emitProgress(clamped, rotationRef.current, true);
    },
    [emitProgress, triggerSmoothTransform]
  );

  const handleFitScreen = useCallback(() => {
    triggerSmoothTransform();
    const next = measureFitScale(rotationRef.current, false);
    setFitMode(true);
    setScale(next);
    setPan({ x: 0, y: 0 });
    emitProgress(next, rotationRef.current, true);
  }, [emitProgress, measureFitScale, triggerSmoothTransform]);

  const handleZoomActual = useCallback(() => {
    triggerSmoothTransform();
    setFitMode(false);
    setScale(1);
    setPan({ x: 0, y: 0 });
    emitProgress(1, rotationRef.current, true);
  }, [emitProgress, triggerSmoothTransform]);

  const handleRotateCw = useCallback(() => {
    triggerSmoothTransform();
    const nextRot = (rotationRef.current + 90) % 360;
    setRotation(nextRot);
    let nextZoom = scaleRef.current;
    if (fitModeRef.current) {
      nextZoom = measureFitScale(nextRot, false);
      setScale(nextZoom);
      setPan({ x: 0, y: 0 });
    }
    emitProgress(nextZoom, nextRot, true);
  }, [emitProgress, measureFitScale, triggerSmoothTransform]);

  const handleResetView = useCallback(() => {
    triggerSmoothTransform();
    const nextZoom = measureFitScale(0, false);
    setRotation(0);
    setFitMode(true);
    setScale(nextZoom);
    setPan({ x: 0, y: 0 });
    emitProgress(nextZoom, 0, true);
  }, [emitProgress, measureFitScale, triggerSmoothTransform]);

  const handleToggleCheckerboard = useCallback(() => {
    setCheckerboard((prev) => !prev);
  }, []);

  // Smooth wheel / Ctrl+wheel zoom anchored at mouse cursor
  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (e.deltaY === 0) return;
      const factor = e.deltaY < 0 ? 1.14 : 1 / 1.14;
      const nextZoom = scaleRef.current * factor;
      applyZoom(nextZoom, {
        anchorX: e.clientX,
        anchorY: e.clientY,
        smooth: false
      });
    };

    viewport.addEventListener('wheel', onWheel, { passive: false });
    return () => viewport.removeEventListener('wheel', onWheel);
  }, [applyZoom]);

  // Determine whether the scaled image currently overflows the viewport (enabling pan)
  const canPan = useMemo(() => {
    if (Math.abs(pan.x) > 1 || Math.abs(pan.y) > 1) return true;
    const viewport = viewportRef.current;
    if (!viewport || !naturalSize) return scale > 1;
    const quarterTurn = rotation % 180 !== 0;
    const effW = (quarterTurn ? naturalSize.height : naturalSize.width) * scale;
    const effH = (quarterTurn ? naturalSize.width : naturalSize.height) * scale;
    return effW > viewport.clientWidth - 8 || effH > viewport.clientHeight - 8;
  }, [naturalSize, pan.x, pan.y, rotation, scale]);

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0 || !canPan) return;
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      setAnimateTransform(false);
      setDragging(true);
      dragStartRef.current = {
        pointerX: e.clientX,
        pointerY: e.clientY,
        panX: panRef.current.x,
        panY: panRef.current.y
      };
    },
    [canPan]
  );

  const handlePointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const start = dragStartRef.current;
    if (!start) return;
    setPan({
      x: start.panX + (e.clientX - start.pointerX),
      y: start.panY + (e.clientY - start.pointerY)
    });
  }, []);

  const handlePointerUp = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStartRef.current) return;
    dragStartRef.current = null;
    setDragging(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore if pointer already released
    }
  }, []);

  const handleDoubleClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (fitModeRef.current || Math.abs(scaleRef.current - 1) > 0.04) {
        applyZoom(1, { anchorX: e.clientX, anchorY: e.clientY, smooth: true });
      } else {
        handleFitScreen();
      }
    },
    [applyZoom, handleFitScreen]
  );

  // Inject compact controls into the single-row 36px ReaderToolbar
  useEffect(() => {
    onToolbarSlotsChangeRef.current?.({
      inlineControls: (
        <ImageInlineControls
          naturalSize={naturalSize}
          fileExt={fileExt}
          scale={scale}
          fitMode={fitMode}
          rotation={rotation}
          checkerboard={checkerboard}
          isSplitView={isSplitView}
          onZoomOut={() => applyZoom(scale - ZOOM_STEP, { smooth: true })}
          onZoomIn={() => applyZoom(scale + ZOOM_STEP, { smooth: true })}
          onZoomActual={handleZoomActual}
          onFitScreen={handleFitScreen}
          onRotateCw={handleRotateCw}
          onToggleCheckerboard={handleToggleCheckerboard}
          onResetView={handleResetView}
        />
      ),
      extraMenuContent: ({ closeMenu }) => (
        <ImageOverflowMenuSection
          naturalSize={naturalSize}
          fileExt={fileExt}
          scale={scale}
          rotation={rotation}
          checkerboard={checkerboard}
          onFitScreen={handleFitScreen}
          onZoomActual={handleZoomActual}
          onRotateCw={handleRotateCw}
          onToggleCheckerboard={handleToggleCheckerboard}
          onResetView={handleResetView}
          onCloseMenu={closeMenu}
        />
      )
    });
  }, [
    naturalSize,
    fileExt,
    scale,
    fitMode,
    rotation,
    checkerboard,
    isSplitView,
    applyZoom,
    handleZoomActual,
    handleFitScreen,
    handleRotateCw,
    handleToggleCheckerboard,
    handleResetView
  ]);

  useEffect(() => {
    return () => {
      onToolbarSlotsChangeRef.current?.(null);
    };
  }, []);

  return (
    <div
      ref={viewportRef}
      style={checkerboard ? CHECKERBOARD_STYLE : undefined}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onDoubleClick={handleDoubleClick}
      className={`relative flex h-full min-h-0 w-full items-center justify-center overflow-hidden select-none ${
        checkerboard ? '' : 'bg-slate-100/90'
      } ${dragging ? 'cursor-grabbing' : canPan ? 'cursor-grab' : 'cursor-default'}`}
    >
      {error ? (
        <div className="z-10 max-w-md rounded-xl border border-rose-200 bg-white p-5 text-center shadow-xs">
          <AlertCircle className="mx-auto mb-2 h-8 w-8 text-rose-500" />
          <div className="text-sm font-medium text-slate-800">无法加载图片文件</div>
          <p className="mt-1 text-xs text-slate-500">{error}</p>
          <div className="mt-3 flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => setLocalReloadTick((t) => t + 1)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              重试
            </button>
            <button
              type="button"
              onClick={() => void api.system.openExternal(doc.filePath)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              外部程序打开
            </button>
          </div>
        </div>
      ) : (
        <>
          {loading && (
            <div className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-slate-50/70 text-sm text-slate-500">
              <Loader2 className="h-6 w-6 animate-spin text-teal-600" />
              <span>正在加载图片...</span>
            </div>
          )}

          <div
            style={{
              transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${scale}) rotate(${rotation}deg)`,
              transformOrigin: 'center center',
              transition: animateTransform && !dragging ? 'transform 140ms ease-out' : 'none'
            }}
            className="will-change-transform"
          >
            <img
              key={`${doc.id}-${reloadVersion}-${localReloadTick}`}
              src={imageSrc}
              alt={doc.title}
              draggable={false}
              onLoad={handleImageLoad}
              onError={handleImageError}
              className="block max-w-none select-none shadow-sm"
            />
          </div>
        </>
      )}
    </div>
  );
}
