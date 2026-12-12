import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ExternalLink,
  Globe,
  Hash,
  Loader2,
  RefreshCw,
  ShieldCheck
} from 'lucide-react';
import { api } from '@renderer/lib/api';
import type { NoteAnchor } from '@shared/types';
import type { ViewerCommonProps, ViewerSelectionRect } from './types';

interface HtmlAnchorItem {
  id: string;
  label: string;
}

interface HtmlOverflowMenuSectionProps {
  anchors: HtmlAnchorItem[];
  pageTitle: string;
  scrollPercent: number | null;
  crossOriginLimited: boolean;
  bridgeConnected: boolean;
  onJumpAnchor: (headingId: string) => void;
  onCloseMenu: () => void;
}

function HtmlOverflowMenuSection({
  anchors,
  pageTitle,
  scrollPercent,
  crossOriginLimited,
  bridgeConnected,
  onJumpAnchor,
  onCloseMenu
}: HtmlOverflowMenuSectionProps) {
  const [hashInput, setHashInput] = useState<string>('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = hashInput.trim().replace(/^#/, '');
    if (!cleaned) return;
    onJumpAnchor(cleaned);
    setHashInput('');
    onCloseMenu();
  };

  return (
    <div className="space-y-2 px-2.5 py-2">
      <div className="text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
        HTML 视图
      </div>

      {anchors.length > 0 && (
        <div className="flex items-center gap-1.5">
          <Hash className="h-3.5 w-3.5 shrink-0 text-slate-400" />
          <select
            aria-label="页内锚点跳转"
            defaultValue=""
            onChange={(e) => {
              if (e.target.value) {
                onJumpAnchor(e.target.value);
                onCloseMenu();
              }
            }}
            className="h-7 min-w-0 flex-1 rounded-md border border-slate-200 bg-slate-50 px-2 text-xs text-slate-700 focus:border-indigo-400 focus:bg-white focus:outline-none"
          >
            <option value="">选择页内锚点 ({anchors.length})</option>
            {anchors.map((a) => (
              <option key={a.id} value={a.id}>
                #{a.label}
              </option>
            ))}
          </select>
        </div>
      )}

      <form onSubmit={handleSubmit} className="flex items-center gap-1.5">
        <Hash className="h-3.5 w-3.5 shrink-0 text-slate-400" />
        <input
          type="text"
          value={hashInput}
          onChange={(e) => setHashInput(e.target.value)}
          placeholder="输入锚点 ID 回车跳转"
          className="h-7 min-w-0 flex-1 rounded-md border border-slate-200 bg-slate-50 px-2 text-xs text-slate-700 placeholder:text-slate-400 focus:border-indigo-400 focus:bg-white focus:outline-none"
        />
        <button
          type="submit"
          disabled={!hashInput.trim()}
          className="h-7 shrink-0 rounded-md bg-slate-800 px-2 text-[11px] font-medium text-white transition hover:bg-slate-900 disabled:opacity-40"
        >
          跳转
        </button>
      </form>

      <div className="rounded-lg border border-emerald-200/80 bg-emerald-50/70 px-2.5 py-2 text-[11px] text-emerald-800">
        <div className="flex items-center justify-between gap-2 font-medium">
          <span className="inline-flex items-center gap-1">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
            <span>沙箱隔离运行</span>
          </span>
          {scrollPercent !== null && (!crossOriginLimited || bridgeConnected) ? (
            <span className="tabular-nums text-emerald-700">{Math.round(scrollPercent)}%</span>
          ) : (
            <span className="inline-flex items-center gap-1 text-[10px] text-emerald-700/80">
              <Globe className="h-3 w-3" />
              <span>独立源视图</span>
            </span>
          )}
        </div>
        <p className="mt-1 text-[10px] leading-relaxed text-emerald-700/85">
          运行于独立 local-doc:// 沙箱源，安全支持同目录相对 CSS/JS/图片资源。
        </p>
        {pageTitle && (
          <p className="mt-1 truncate text-[10px] text-emerald-700/75" title={pageTitle}>
            页面标题：{pageTitle}
          </p>
        )}
      </div>
    </div>
  );
}

function getFileBasename(filePath: string): string {
  const normalized = filePath.replace(/\\/g, '/');
  const idx = normalized.lastIndexOf('/');
  return idx >= 0 ? normalized.slice(idx + 1) : normalized;
}

function buildFallbackProtocolUrl(docId: string, filePath: string): string {
  const base = getFileBasename(filePath) || 'index.html';
  return `local-doc://${encodeURIComponent(docId)}/${encodeURIComponent(base)}`;
}

export function HtmlViewer({
  doc,
  reloadVersion = 0,
  focusRequest,
  onProgressChange,
  onSelectionChange,
  onSelectionDetailChange,
  onReadError,
  onToolbarSlotsChange
}: ViewerCommonProps) {
  const [baseUrlEntry, setBaseUrlEntry] = useState<{ docId: string; url: string }>(() => ({
    docId: doc.id,
    url: buildFallbackProtocolUrl(doc.id, doc.filePath)
  }));
  const [iframeReady, setIframeReady] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [localReloadTick, setLocalReloadTick] = useState<number>(0);
  const [anchors, setAnchors] = useState<HtmlAnchorItem[]>([]);
  const [pageTitle, setPageTitle] = useState<string>('');
  const [scrollPercent, setScrollPercent] = useState<number | null>(
    typeof doc.progress.percent === 'number' ? doc.progress.percent : null
  );
  const [crossOriginLimited, setCrossOriginLimited] = useState<boolean>(false);
  const [bridgeConnected, setBridgeConnected] = useState<boolean>(false);

  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const cleanupListenersRef = useRef<(() => void) | null>(null);
  const isProgrammaticScrollRef = useRef<boolean>(false);
  const bridgeConnectedRef = useRef<boolean>(false);
  const userHasScrolledRef = useRef<boolean>(false);
  const consumedFocusNonceRef = useRef<number>(0);

  const latestDocIdRef = useRef<string>(doc.id);
  latestDocIdRef.current = doc.id;
  const latestProgressRef = useRef(doc.progress);
  if (!userHasScrolledRef.current) {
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

  // Reset per-document transient bridge state when doc.id changes
  useEffect(() => {
    setAnchors([]);
    setPageTitle('');
    setBridgeConnected(false);
    bridgeConnectedRef.current = false;
    userHasScrolledRef.current = false;
    consumedFocusNonceRef.current = 0;
    latestProgressRef.current = doc.progress;
    setScrollPercent(typeof doc.progress.percent === 'number' ? doc.progress.percent : null);
    onSelectionChangeRef.current?.('');
    onSelectionDetailChangeRef.current?.(null);
  }, [doc.id]);

  // Reset per-reload user scroll lock so explicit reloads can restore position cleanly
  useEffect(() => {
    userHasScrolledRef.current = false;
    setBridgeConnected(false);
    bridgeConnectedRef.current = false;
  }, [reloadVersion, localReloadTick]);

  // Fetch canonical protocolUrl from main process (verifies readability as well)
  useEffect(() => {
    let cancelled = false;
    setLoadError(null);
    setIframeReady(false);

    api.docs
      .readContent(doc.id, false)
      .then((payload) => {
        if (cancelled) return;
        const url = payload.protocolUrl || buildFallbackProtocolUrl(doc.id, doc.filePath);
        setBaseUrlEntry({ docId: doc.id, url });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : '无法访问 HTML 本地文件';
        setLoadError(msg);
        onReadErrorRef.current?.(msg);
      });

    return () => {
      cancelled = true;
    };
  }, [doc.id, doc.filePath, reloadVersion, localReloadTick]);

  const baseUrl = useMemo(
    () =>
      baseUrlEntry.docId === doc.id
        ? baseUrlEntry.url
        : buildFallbackProtocolUrl(doc.id, doc.filePath),
    [baseUrlEntry, doc.id, doc.filePath]
  );

  // Construct iframe src with cache-busting parameter only on explicit reloads
  const iframeSrc = useMemo(() => {
    const version = reloadVersion + localReloadTick;
    if (version <= 0) return baseUrl;
    const sep = baseUrl.includes('?') ? '&' : '?';
    return `${baseUrl}${sep}_r=${version}`;
  }, [baseUrl, reloadVersion, localReloadTick]);

  // Clean up any attached iframe DOM listeners
  const detachIframeListeners = useCallback(() => {
    if (cleanupListenersRef.current) {
      cleanupListenersRef.current();
      cleanupListenersRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => detachIframeListeners();
  }, [detachIframeListeners]);

  // Send restore or initial focus-anchor instruction to cross-origin iframe bridge
  const postRestoreToIframe = useCallback(() => {
    const win = iframeRef.current?.contentWindow;
    if (!win) return;

    const currentFocus = latestFocusRequestRef.current;
    if (currentFocus?.anchor && currentFocus.nonce !== consumedFocusNonceRef.current) {
      consumedFocusNonceRef.current = currentFocus.nonce;
      const anchor = currentFocus.anchor;
      const cleanId = anchor.headingId ? anchor.headingId.replace(/^#/, '') : undefined;
      if (
        anchor.quote ||
        cleanId ||
        typeof anchor.scrollY === 'number' ||
        typeof anchor.percent === 'number'
      ) {
        win.postMessage(
          {
            __docWorkbench: true,
            docId: latestDocIdRef.current,
            type: 'jump-quote',
            quote: anchor.quote,
            headingId: cleanId,
            scrollY: anchor.scrollY,
            percent: anchor.percent
          },
          '*'
        );
        return;
      }
    }

    if (userHasScrolledRef.current) return;

    const progress = latestProgressRef.current;
    const savedScrollY =
      typeof progress.scrollY === 'number' && progress.scrollY > 0
        ? progress.scrollY
        : typeof progress.scrollTop === 'number' && progress.scrollTop > 0
          ? progress.scrollTop
          : undefined;
    const savedPercent =
      typeof progress.percent === 'number' && progress.percent > 0 ? progress.percent : undefined;
    const savedHeadingId = progress.headingId || undefined;

    if (savedScrollY !== undefined || savedPercent !== undefined || savedHeadingId) {
      win.postMessage(
        {
          __docWorkbench: true,
          docId: latestDocIdRef.current,
          type: 'restore',
          percent: savedPercent,
          scrollY: savedScrollY,
          scrollTop: savedScrollY,
          headingId: savedHeadingId
        },
        '*'
      );
    }
  }, []);

  // Listen for cross-origin postMessage bridge events injected by local-doc:// protocol
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      const data = event.data as
        | {
            __docWorkbench?: boolean;
            docId?: string;
            type?: string;
            title?: string;
            percent?: number;
            scrollY?: number;
            scrollTop?: number;
            headingId?: string;
            headingText?: string;
            text?: string;
            rect?: {
              top?: number;
              left?: number;
              bottom?: number;
              width?: number;
              height?: number;
            };
            anchors?: Array<{ id?: string; label?: string; text?: string }>;
          }
        | null
        | undefined;

      if (!data || data.__docWorkbench !== true) return;
      if (data.docId !== latestDocIdRef.current) return;

      const iframeWin = iframeRef.current?.contentWindow;
      if (iframeWin && event.source && event.source !== iframeWin) return;

      bridgeConnectedRef.current = true;
      setBridgeConnected(true);

      if (typeof data.title === 'string' && data.title.trim()) {
        setPageTitle(data.title.trim());
      }

      if (data.type === 'ready') {
        setIframeReady(true);
        postRestoreToIframe();
        return;
      }

      if (data.type === 'anchors' && Array.isArray(data.anchors)) {
        const normalized: HtmlAnchorItem[] = [];
        const seen = new Set<string>();
        for (const item of data.anchors) {
          if (!item || typeof item !== 'object') continue;
          const rawId = typeof item.id === 'string' ? item.id.trim() : '';
          if (!rawId || seen.has(rawId)) continue;
          seen.add(rawId);
          const rawLabel =
            (typeof item.label === 'string' && item.label.trim()) ||
            (typeof item.text === 'string' && item.text.trim()) ||
            rawId;
          normalized.push({ id: rawId, label: rawLabel.slice(0, 60) });
          if (normalized.length >= 60) break;
        }
        setAnchors(normalized);
        return;
      }

      if (data.type === 'selection') {
        const cleanText = typeof data.text === 'string' ? data.text.trim() : '';
        onSelectionChangeRef.current?.(cleanText);
        if (cleanText.length < 2) {
          onSelectionDetailChangeRef.current?.(null);
          return;
        }

        const iframeRect = iframeRef.current?.getBoundingClientRect();
        let translatedRect: ViewerSelectionRect | undefined;
        if (
          iframeRect &&
          data.rect &&
          typeof data.rect.top === 'number' &&
          Number.isFinite(data.rect.top) &&
          typeof data.rect.left === 'number' &&
          Number.isFinite(data.rect.left)
        ) {
          const width =
            typeof data.rect.width === 'number' && Number.isFinite(data.rect.width)
              ? data.rect.width
              : 0;
          const height =
            typeof data.rect.height === 'number' && Number.isFinite(data.rect.height)
              ? data.rect.height
              : 0;
          const bottomLocal =
            typeof data.rect.bottom === 'number' && Number.isFinite(data.rect.bottom)
              ? data.rect.bottom
              : data.rect.top + height;
          translatedRect = {
            top: iframeRect.top + data.rect.top,
            left: iframeRect.left + data.rect.left,
            bottom: iframeRect.top + bottomLocal,
            width,
            height
          };
        }

        const anchor: NoteAnchor = {
          type: 'selection',
          quote: cleanText.slice(0, 400),
          headingId:
            typeof data.headingId === 'string' && data.headingId.trim()
              ? data.headingId.trim()
              : undefined,
          headingText:
            typeof data.headingText === 'string' && data.headingText.trim()
              ? data.headingText.trim()
              : undefined,
          scrollY:
            typeof data.scrollY === 'number' && Number.isFinite(data.scrollY)
              ? Math.max(0, Math.round(data.scrollY))
              : undefined,
          percent:
            typeof data.percent === 'number' && Number.isFinite(data.percent)
              ? Math.min(100, Math.max(0, Math.round(data.percent * 10) / 10))
              : undefined
        };

        onSelectionDetailChangeRef.current?.({
          text: cleanText,
          anchor,
          rect: translatedRect
        });
        return;
      }

      if (data.type === 'scroll') {
        const rawPercent =
          typeof data.percent === 'number' && Number.isFinite(data.percent)
            ? Math.min(100, Math.max(0, Math.round(data.percent * 10) / 10))
            : undefined;
        const rawScrollY =
          typeof data.scrollY === 'number' && Number.isFinite(data.scrollY)
            ? Math.max(0, Math.round(data.scrollY))
            : typeof data.scrollTop === 'number' && Number.isFinite(data.scrollTop)
              ? Math.max(0, Math.round(data.scrollTop))
              : undefined;
        const headingId =
          typeof data.headingId === 'string' && data.headingId.trim()
            ? data.headingId.trim()
            : undefined;

        userHasScrolledRef.current = true;
        if (rawPercent !== undefined) {
          setScrollPercent(rawPercent);
        }

        const nextProgress = {
          percent: rawPercent,
          scrollY: rawScrollY,
          scrollTop: rawScrollY,
          headingId
        };
        latestProgressRef.current = nextProgress;

        onProgressChangeRef.current?.({
          progressType: 'scroll_percent',
          progress: nextProgress,
          userInteracted: true
        });
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [postRestoreToIframe]);

  const jumpToAnchorInIframe = useCallback(
    (anchor: NoteAnchor) => {
      const iframe = iframeRef.current;
      if (!iframe) return;

      const cleanId = anchor.headingId ? anchor.headingId.replace(/^#/, '') : '';
      const quote = anchor.quote?.trim() || undefined;
      const scrollY =
        typeof anchor.scrollY === 'number' && Number.isFinite(anchor.scrollY)
          ? anchor.scrollY
          : undefined;
      const percent =
        typeof anchor.percent === 'number' && Number.isFinite(anchor.percent)
          ? anchor.percent
          : undefined;

      // Always prefer the injected bridge when available so quote search + amber flash run natively inside the page
      const win = iframe.contentWindow;
      if (win && bridgeConnectedRef.current) {
        if (quote || scrollY !== undefined || cleanId || percent !== undefined) {
          win.postMessage(
            {
              __docWorkbench: true,
              docId: latestDocIdRef.current,
              type: quote || scrollY !== undefined ? 'jump-quote' : 'jump-anchor',
              quote,
              anchorId: cleanId || undefined,
              headingId: cleanId || undefined,
              scrollY,
              percent
            },
            '*'
          );
          return;
        }
      }

      // Direct same-origin DOM access fallback (when bridge isn't injected)
      try {
        const iframeDoc = iframe.contentDocument;
        if (win && iframeDoc) {
          isProgrammaticScrollRef.current = true;
          window.setTimeout(() => {
            isProgrammaticScrollRef.current = false;
          }, 400);

          if (cleanId) {
            const el =
              iframeDoc.getElementById(cleanId) ??
              iframeDoc.querySelector<HTMLElement>(`[name="${CSS.escape(cleanId)}"]`);
            if (el) {
              el.scrollIntoView({ behavior: 'smooth', block: 'center' });
              return;
            }
          }

          if (scrollY !== undefined) {
            win.scrollTo({ top: Math.max(0, Math.round(scrollY)), behavior: 'smooth' });
            return;
          }

          if (percent !== undefined) {
            const docEl = iframeDoc.documentElement;
            const body = iframeDoc.body;
            const scrollHeight = Math.max(docEl?.scrollHeight ?? 0, body?.scrollHeight ?? 0);
            const maxScroll = Math.max(0, scrollHeight - win.innerHeight);
            win.scrollTo({
              top: Math.round((Math.min(100, Math.max(0, percent)) / 100) * maxScroll),
              behavior: 'smooth'
            });
            return;
          }
        }
      } catch {
        // Cross-origin restriction (local-doc:// vs app origin) -> fall through to postMessage bridge
      }

      if (win && (quote || cleanId || scrollY !== undefined || percent !== undefined)) {
        win.postMessage(
          {
            __docWorkbench: true,
            docId: latestDocIdRef.current,
            type: 'jump-quote',
            quote,
            headingId: cleanId || undefined,
            scrollY,
            percent
          },
          '*'
        );
        return;
      }

      // Last-resort hash fallback only when bridge is unavailable
      if (cleanId && !bridgeConnectedRef.current) {
        const hashBase = baseUrl.split('#')[0];
        iframe.src = `${hashBase}#${encodeURIComponent(cleanId)}`;
      }
    },
    [baseUrl]
  );

  // Handle runtime focusRequest (e.g. clicking note anchor in side drawer)
  useEffect(() => {
    if (!focusRequest?.anchor || !iframeReady) return;
    if (focusRequest.nonce === consumedFocusNonceRef.current) return;
    consumedFocusNonceRef.current = focusRequest.nonce;
    jumpToAnchorInIframe(focusRequest.anchor);
  }, [focusRequest, iframeReady, jumpToAnchorInIframe]);

  const handleIframeLoad = useCallback(() => {
    setIframeReady(true);
    detachIframeListeners();

    const iframe = iframeRef.current;
    if (!iframe) return;

    // Attempt to bind same-origin scroll & anchor tracking; degrade gracefully on cross-origin
    try {
      const win = iframe.contentWindow;
      const iframeDoc = iframe.contentDocument;
      if (!win || !iframeDoc) {
        setCrossOriginLimited(true);
        postRestoreToIframe();
        return;
      }

      // Access title to verify same-origin read permission
      const titleText = iframeDoc.title?.trim() ?? '';
      setPageTitle(titleText);
      setCrossOriginLimited(false);

      // Extract in-page headings/anchors for quick navigation
      const found: HtmlAnchorItem[] = [];
      const seen = new Set<string>();
      const candidates = iframeDoc.querySelectorAll<HTMLElement>(
        'h1[id], h2[id], h3[id], section[id], a[name]'
      );
      for (const el of candidates) {
        const id = el.getAttribute('id') || el.getAttribute('name') || '';
        if (!id || seen.has(id)) continue;
        seen.add(id);
        const label = (el.textContent || id).trim().slice(0, 60);
        found.push({ id, label: label || id });
        if (found.length >= 60) break;
      }
      setAnchors(found);

      // Restore initial reading position if saved
      const progress = latestProgressRef.current;
      const savedScrollY = progress.scrollY ?? progress.scrollTop;
      const savedPercent = progress.percent;
      const currentFocus = latestFocusRequestRef.current;
      if (currentFocus?.anchor && currentFocus.nonce !== consumedFocusNonceRef.current) {
        consumedFocusNonceRef.current = currentFocus.nonce;
        jumpToAnchorInIframe(currentFocus.anchor);
      } else if (typeof savedScrollY === 'number' && savedScrollY > 0) {
        isProgrammaticScrollRef.current = true;
        win.scrollTo(0, savedScrollY);
        window.setTimeout(() => {
          isProgrammaticScrollRef.current = false;
        }, 300);
      } else if (typeof savedPercent === 'number' && savedPercent > 0) {
        const scrollHeight = Math.max(
          iframeDoc.documentElement?.scrollHeight ?? 0,
          iframeDoc.body?.scrollHeight ?? 0
        );
        const maxScroll = Math.max(0, scrollHeight - win.innerHeight);
        if (maxScroll > 0) {
          isProgrammaticScrollRef.current = true;
          win.scrollTo(0, Math.round((Math.min(100, savedPercent) / 100) * maxScroll));
          window.setTimeout(() => {
            isProgrammaticScrollRef.current = false;
          }, 300);
        }
      }

      let rafId: number | null = null;
      const handleScroll = () => {
        if (rafId !== null) return;
        rafId = win.requestAnimationFrame(() => {
          rafId = null;
          try {
            const scrollHeight = Math.max(
              iframeDoc.documentElement?.scrollHeight ?? 0,
              iframeDoc.body?.scrollHeight ?? 0
            );
            const maxScroll = Math.max(0, scrollHeight - win.innerHeight);
            const top = win.scrollY || iframeDoc.documentElement?.scrollTop || 0;
            const percent =
              maxScroll <= 0
                ? 100
                : Math.min(100, Math.max(0, Math.round((top / maxScroll) * 1000) / 10));
            setScrollPercent(percent);
            if (!isProgrammaticScrollRef.current) {
              userHasScrolledRef.current = true;
              const nextProgress = {
                percent,
                scrollY: Math.round(top),
                scrollTop: Math.round(top),
                headingId: win.location.hash ? win.location.hash.slice(1) : undefined
              };
              latestProgressRef.current = nextProgress;
              onProgressChangeRef.current?.({
                progressType: 'scroll_percent',
                progress: nextProgress,
                userInteracted: true
              });
            }
          } catch {
            setCrossOriginLimited(true);
          }
        });
      };

      const handleSelection = () => {
        if (bridgeConnectedRef.current) return;
        try {
          const sel = win.getSelection();
          const text = sel && !sel.isCollapsed ? sel.toString().replace(/\s+/g, ' ').trim() : '';
          onSelectionChangeRef.current?.(text);
          if (!sel || sel.rangeCount === 0 || text.length < 2) {
            onSelectionDetailChangeRef.current?.(null);
            return;
          }
          const range = sel.getRangeAt(0);
          const r = range.getBoundingClientRect();
          const iframeRect = iframe.getBoundingClientRect();
          const top = win.scrollY || iframeDoc.documentElement?.scrollTop || 0;
          const scrollHeight = Math.max(
            iframeDoc.documentElement?.scrollHeight ?? 0,
            iframeDoc.body?.scrollHeight ?? 0
          );
          const maxScroll = Math.max(0, scrollHeight - win.innerHeight);
          const percent =
            maxScroll <= 0 ? 100 : Math.min(100, Math.max(0, Math.round((top / maxScroll) * 1000) / 10));
          onSelectionDetailChangeRef.current?.({
            text,
            anchor: {
              type: 'selection',
              quote: text.slice(0, 400),
              scrollY: Math.round(top),
              percent
            },
            rect:
              r.width > 0 || r.height > 0
                ? {
                    top: iframeRect.top + r.top,
                    left: iframeRect.left + r.left,
                    bottom: iframeRect.top + r.bottom,
                    width: r.width,
                    height: r.height
                  }
                : undefined
          });
        } catch {
          // ignore cross-origin error
        }
      };

      win.addEventListener('scroll', handleScroll, { passive: true });
      iframeDoc.addEventListener('mouseup', handleSelection);

      cleanupListenersRef.current = () => {
        try {
          if (rafId !== null) win.cancelAnimationFrame(rafId);
          win.removeEventListener('scroll', handleScroll);
          iframeDoc.removeEventListener('mouseup', handleSelection);
        } catch {
          // iframe may already be unloaded
        }
      };
    } catch {
      // Cross-origin isolation (local-doc:// vs app origin) is expected in Electron; use postMessage bridge
      setCrossOriginLimited(true);
      postRestoreToIframe();
    }
  }, [detachIframeListeners, jumpToAnchorInIframe, postRestoreToIframe]);

  const handleOpenInBrowser = () => {
    void api.system.openExternal(doc.filePath);
  };

  // Register HTML overflow menu items (anchor jump + sandbox status) into ReaderToolbar
  useEffect(() => {
    onToolbarSlotsChangeRef.current?.({
      extraMenuContent: ({ closeMenu }) => (
        <HtmlOverflowMenuSection
          anchors={anchors}
          pageTitle={pageTitle}
          scrollPercent={scrollPercent}
          crossOriginLimited={crossOriginLimited}
          bridgeConnected={bridgeConnected}
          onJumpAnchor={(headingId) => jumpToAnchorInIframe({ type: 'heading', headingId })}
          onCloseMenu={closeMenu}
        />
      )
    });
  }, [anchors, pageTitle, scrollPercent, crossOriginLimited, bridgeConnected, jumpToAnchorInIframe]);

  useEffect(() => {
    return () => {
      onSelectionDetailChangeRef.current?.(null);
      onToolbarSlotsChangeRef.current?.(null);
    };
  }, []);

  return (
    <div className="relative h-full min-h-0 w-full bg-white">
      {loadError ? (
        <div className="flex h-full items-center justify-center bg-slate-50 p-6">
          <div className="max-w-md rounded-xl border border-rose-200 bg-white p-5 text-center shadow-xs">
            <AlertCircle className="mx-auto mb-2 h-8 w-8 text-rose-500" />
            <div className="text-sm font-medium text-slate-800">无法加载 HTML 页面</div>
            <p className="mt-1 text-xs text-slate-500">{loadError}</p>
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
                onClick={handleOpenInBrowser}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                外部浏览器打开
              </button>
            </div>
          </div>
        </div>
      ) : (
        <>
          {!iframeReady && (
            <div className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-white/85 text-sm text-slate-500">
              <Loader2 className="h-6 w-6 animate-spin text-indigo-500" />
              <span>正在沙箱中渲染 HTML 文档...</span>
            </div>
          )}
          <iframe
            key={`${doc.id}-${reloadVersion}-${localReloadTick}`}
            ref={iframeRef}
            src={iframeSrc}
            title={doc.title}
            sandbox="allow-scripts allow-same-origin allow-popups allow-forms"
            onLoad={handleIframeLoad}
            className="h-full w-full border-0 bg-white"
          />
        </>
      )}
    </div>
  );
}
