import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronUp,
  FileText,
  Hash,
  Loader2,
  RefreshCw,
  Search,
  WrapText,
  X
} from 'lucide-react';
import { api } from '@renderer/lib/api';
import type { NoteAnchor } from '@shared/types';
import type { ViewerCommonProps, ViewerSelectionRect } from './types';

function normalizeTxtSnippet(str: string): string {
  return str.replace(/\s+/g, ' ').trim();
}

function findLineByQuote(lines: string[], rawQuote: string, hintLine?: number): number | null {
  const firstNonEmpty =
    rawQuote
      .replace(/\r\n/g, '\n')
      .split('\n')
      .map((l) => normalizeTxtSnippet(l))
      .find((l) => l.length >= 2) ?? normalizeTxtSnippet(rawQuote);
  if (firstNonEmpty.length < 2) return null;

  const needle = firstNonEmpty.slice(0, 80).toLowerCase();
  const shortNeedle = firstNonEmpty.length > 32 ? firstNonEmpty.slice(0, 32).toLowerCase() : '';

  // Check hintLine first if provided
  if (typeof hintLine === 'number' && hintLine >= 1 && hintLine <= lines.length) {
    const hintText = normalizeTxtSnippet(lines[hintLine - 1]).toLowerCase();
    if (hintText.includes(needle) || (shortNeedle && hintText.includes(shortNeedle))) {
      return hintLine;
    }
  }

  for (let i = 0; i < lines.length; i++) {
    if (normalizeTxtSnippet(lines[i]).toLowerCase().includes(needle)) {
      return i + 1;
    }
  }
  if (shortNeedle) {
    for (let i = 0; i < lines.length; i++) {
      if (normalizeTxtSnippet(lines[i]).toLowerCase().includes(shortNeedle)) {
        return i + 1;
      }
    }
  }
  return null;
}

interface MatchLocation {
  lineIndex: number;
  start: number;
  end: number;
}

interface TxtInlineControlsProps {
  searchOpen: boolean;
  matchCount: number;
  hasQuery: boolean;
  scrollPercent: number;
  isSplitView: boolean;
  onToggleSearch: () => void;
}

function TxtInlineControls({
  searchOpen,
  matchCount,
  hasQuery,
  scrollPercent,
  isSplitView,
  onToggleSearch
}: TxtInlineControlsProps) {
  return (
    <div className="flex shrink-0 items-center gap-1.5">
      <button
        type="button"
        onClick={onToggleSearch}
        className={`inline-flex h-6 items-center gap-1 rounded-md border px-1.5 text-[11px] font-medium transition ${
          searchOpen
            ? 'border-indigo-200 bg-indigo-50 text-indigo-700'
            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900'
        }`}
        title={searchOpen ? '关闭页内查找 (Esc)' : '页内查找 (Ctrl+F)'}
      >
        <Search className="h-3.5 w-3.5 shrink-0" />
        {!isSplitView && <span>查找</span>}
        {hasQuery && (
          <span className="rounded bg-indigo-100 px-1 text-[10px] tabular-nums text-indigo-700">
            {matchCount}
          </span>
        )}
      </button>

      {!isSplitView && (
        <span
          className="min-w-[30px] text-right text-[11px] font-medium tabular-nums text-slate-400"
          title="当前阅读进度"
        >
          {scrollPercent}%
        </span>
      )}
    </div>
  );
}

interface TxtOverflowMenuSectionProps {
  showLineNumbers: boolean;
  wordWrap: boolean;
  lineCount: number;
  currentLine: number;
  scrollPercent: number;
  onToggleLineNumbers: () => void;
  onToggleWordWrap: () => void;
}

function TxtOverflowMenuSection({
  showLineNumbers,
  wordWrap,
  lineCount,
  currentLine,
  scrollPercent,
  onToggleLineNumbers,
  onToggleWordWrap
}: TxtOverflowMenuSectionProps) {
  return (
    <div className="py-1">
      <div className="px-2.5 pt-1 pb-1 text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
        文本显示
      </div>
      <button
        type="button"
        onClick={onToggleLineNumbers}
        className="flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left text-xs text-slate-700 transition hover:bg-slate-100"
      >
        <span className="inline-flex items-center gap-2">
          <Hash className="h-3.5 w-3.5 text-slate-500" />
          <span>显示行号</span>
        </span>
        <span
          className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-medium ${
            showLineNumbers
              ? 'bg-indigo-50 text-indigo-700'
              : 'bg-slate-100 text-slate-400'
          }`}
        >
          {showLineNumbers && <Check className="h-2.5 w-2.5" />}
          <span>{showLineNumbers ? '开' : '关'}</span>
        </span>
      </button>

      <button
        type="button"
        onClick={onToggleWordWrap}
        className="flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left text-xs text-slate-700 transition hover:bg-slate-100"
      >
        <span className="inline-flex items-center gap-2">
          <WrapText className="h-3.5 w-3.5 text-slate-500" />
          <span>自动换行</span>
        </span>
        <span
          className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-medium ${
            wordWrap
              ? 'bg-indigo-50 text-indigo-700'
              : 'bg-slate-100 text-slate-400'
          }`}
        >
          {wordWrap && <Check className="h-2.5 w-2.5" />}
          <span>{wordWrap ? '开' : '关'}</span>
        </span>
      </button>

      <div className="px-2.5 pt-1.5 pb-1 text-[11px] tabular-nums text-slate-400">
        共 {lineCount} 行 · 第 {currentLine} 行 ({scrollPercent}%)
      </div>
    </div>
  );
}

export function TxtViewer({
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
  const [content, setContent] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [localReloadTick, setLocalReloadTick] = useState<number>(0);

  const [showLineNumbers, setShowLineNumbers] = useState<boolean>(true);
  const [wordWrap, setWordWrap] = useState<boolean>(true);
  const [searchOpen, setSearchOpen] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [activeMatchIdx, setActiveMatchIdx] = useState<number>(0);
  const [scrollPercent, setScrollPercent] = useState<number>(doc.progress.percent ?? 0);
  const [currentLine, setCurrentLine] = useState<number>(
    doc.progress.line ?? doc.progress.lineNumber ?? 1
  );

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const restoredKeyRef = useRef<string>('');
  const isProgrammaticScrollRef = useRef<boolean>(false);
  const isRestoringRef = useRef<boolean>(true);
  const userScrolledRef = useRef<boolean>(false);
  const consumedFocusNonceRef = useRef<number>(0);
  const restoreReleaseTimerRef = useRef<number | null>(null);
  const rafScrollRef = useRef<number | null>(null);
  const selectionDebounceRef = useRef<number | null>(null);
  const activeFlashCleanupRef = useRef<(() => void) | null>(null);
  const hadSelectionRef = useRef<boolean>(false);

  const latestProgressRef = useRef(doc.progress);
  if (!userScrolledRef.current) {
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

  // Reset per-document progress state when doc.id changes
  useEffect(() => {
    isRestoringRef.current = true;
    userScrolledRef.current = false;
    consumedFocusNonceRef.current = 0;
    restoredKeyRef.current = '';
    hadSelectionRef.current = false;
    latestProgressRef.current = doc.progress;
    setScrollPercent(doc.progress.percent ?? 0);
    setCurrentLine(doc.progress.line ?? doc.progress.lineNumber ?? 1);
    onSelectionChangeRef.current?.('');
    onSelectionDetailChangeRef.current?.(null);
  }, [doc.id]);

  const handleToggleSearch = useCallback(() => {
    setSearchOpen((prev) => {
      const next = !prev;
      if (!next) {
        setSearchQuery('');
      }
      return next;
    });
  }, []);

  const handleCloseSearch = useCallback(() => {
    setSearchOpen(false);
    setSearchQuery('');
  }, []);

  // Auto-focus search input when floating capsule opens
  useEffect(() => {
    if (!searchOpen) return;
    const raf = window.requestAnimationFrame(() => {
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
    });
    return () => window.cancelAnimationFrame(raf);
  }, [searchOpen]);

  // Support Ctrl+F in single-pane TXT reading to open floating search capsule
  useEffect(() => {
    if (isSplitView) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setSearchOpen(true);
        window.requestAnimationFrame(() => {
          searchInputRef.current?.focus();
          searchInputRef.current?.select();
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isSplitView]);

  useEffect(() => {
    let cancelled = false;
    isRestoringRef.current = true;
    setLoading(true);
    setError(null);

    api.docs
      .readContent(doc.id, false)
      .then((payload) => {
        if (cancelled) return;
        setContent(payload.text ?? '');
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : '无法读取纯文本文件内容';
        setError(msg);
        setLoading(false);
        isRestoringRef.current = false;
        onReadErrorRef.current?.(msg);
      });

    return () => {
      cancelled = true;
    };
  }, [doc.id, reloadVersion, localReloadTick]);

  const lines = useMemo(() => content.replace(/\r\n/g, '\n').split('\n'), [content]);

  // Compute all case-insensitive keyword matches across lines
  const { matches, matchesByLine } = useMemo(() => {
    const q = searchQuery.trim();
    const list: MatchLocation[] = [];
    const byLine = new Map<number, Array<{ start: number; end: number; globalIndex: number }>>();
    if (!q) {
      return { matches: list, matchesByLine: byLine };
    }

    const lowerQ = q.toLowerCase();
    for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
      const lowerLine = lines[lineIndex].toLowerCase();
      let pos = 0;
      while (pos <= lowerLine.length - lowerQ.length) {
        const found = lowerLine.indexOf(lowerQ, pos);
        if (found === -1) break;
        const globalIndex = list.length;
        const loc = { lineIndex, start: found, end: found + lowerQ.length };
        list.push(loc);
        const arr = byLine.get(lineIndex) ?? [];
        arr.push({ start: loc.start, end: loc.end, globalIndex });
        byLine.set(lineIndex, arr);
        pos = found + Math.max(1, lowerQ.length);
      }
    }
    return { matches: list, matchesByLine: byLine };
  }, [lines, searchQuery]);

  // Reset active match index when query changes
  useEffect(() => {
    setActiveMatchIdx(0);
  }, [searchQuery, content]);

  const flashLineElement = useCallback((el: HTMLElement) => {
    if (activeFlashCleanupRef.current) {
      activeFlashCleanupRef.current();
      activeFlashCleanupRef.current = null;
    }

    const prevBg = el.style.backgroundColor;
    const prevShadow = el.style.boxShadow;
    const prevTransition = el.style.transition;
    let fadeTimer: number | null = null;
    let clearTimer: number | null = null;
    let cleaned = false;

    const restore = () => {
      if (cleaned) return;
      cleaned = true;
      if (fadeTimer !== null) window.clearTimeout(fadeTimer);
      if (clearTimer !== null) window.clearTimeout(clearTimer);
      el.style.backgroundColor = prevBg;
      el.style.boxShadow = prevShadow;
      el.style.transition = prevTransition;
    };

    activeFlashCleanupRef.current = restore;
    el.style.transition = 'background-color 0.25s ease, box-shadow 0.25s ease';
    el.style.backgroundColor = 'rgba(251, 191, 36, 0.36)';
    el.style.boxShadow = 'inset 3px 0 0 0 rgba(245, 158, 11, 0.9)';

    fadeTimer = window.setTimeout(() => {
      if (cleaned) return;
      el.style.transition = 'background-color 0.9s ease, box-shadow 0.9s ease';
      el.style.backgroundColor = 'rgba(251, 191, 36, 0)';
      el.style.boxShadow = 'inset 3px 0 0 0 rgba(245, 158, 11, 0)';
    }, 1450);

    clearTimer = window.setTimeout(() => {
      restore();
      if (activeFlashCleanupRef.current === restore) {
        activeFlashCleanupRef.current = null;
      }
    }, 2400);
  }, []);

  const scrollToLine = useCallback(
    (lineNumber: number, smooth = true, highlight = false) => {
      const container = scrollContainerRef.current;
      if (!container) return;
      const clamped = Math.max(1, Math.min(lines.length, Math.round(lineNumber)));
      const target = container.querySelector<HTMLElement>(`[data-txt-line="${clamped}"]`);
      if (target) {
        isProgrammaticScrollRef.current = true;
        target.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'center' });
        if (highlight) {
          flashLineElement(target);
        }
        setCurrentLine(clamped);
        window.setTimeout(() => {
          isProgrammaticScrollRef.current = false;
        }, 380);
      }
    },
    [lines.length, flashLineElement]
  );

  const jumpToAnchor = useCallback(
    (anchor: NoteAnchor, smooth = true) => {
      const container = scrollContainerRef.current;
      if (!container) return;

      let targetLine: number | null = null;
      if (anchor.quote) {
        targetLine = findLineByQuote(lines, anchor.quote, anchor.line);
      }
      if (targetLine === null && typeof anchor.line === 'number' && Number.isFinite(anchor.line)) {
        targetLine = Math.max(1, Math.min(lines.length, Math.round(anchor.line)));
      }
      if (targetLine !== null) {
        scrollToLine(targetLine, smooth, true);
        return;
      }

      const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);
      if (typeof anchor.scrollY === 'number' && Number.isFinite(anchor.scrollY) && anchor.scrollY >= 0) {
        isProgrammaticScrollRef.current = true;
        container.scrollTo({
          top: maxScroll > 0 ? Math.min(maxScroll, Math.round(anchor.scrollY)) : Math.round(anchor.scrollY),
          behavior: smooth ? 'smooth' : 'auto'
        });
        window.setTimeout(() => {
          isProgrammaticScrollRef.current = false;
        }, 380);
        return;
      }

      if (typeof anchor.percent === 'number' && Number.isFinite(anchor.percent)) {
        isProgrammaticScrollRef.current = true;
        container.scrollTo({
          top: Math.round((Math.min(100, Math.max(0, anchor.percent)) / 100) * maxScroll),
          behavior: smooth ? 'smooth' : 'auto'
        });
        window.setTimeout(() => {
          isProgrammaticScrollRef.current = false;
        }, 380);
      }
    },
    [lines, scrollToLine]
  );

  // Scroll to active search highlight when navigating matches
  useEffect(() => {
    if (matches.length === 0) return;
    const safeIdx = Math.min(matches.length - 1, Math.max(0, activeMatchIdx));
    const match = matches[safeIdx];
    if (!match) return;
    const container = scrollContainerRef.current;
    if (!container) return;
    const markEl = container.querySelector<HTMLElement>(`[data-match-idx="${safeIdx}"]`);
    if (markEl) {
      markEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } else {
      scrollToLine(match.lineIndex + 1, true);
    }
  }, [activeMatchIdx, matches, scrollToLine]);

  // Restore saved reading position once lines are rendered to DOM, suppressing 0% overwrite
  useEffect(() => {
    if (loading || error || !scrollContainerRef.current) return;
    const key = `${doc.id}:${reloadVersion}:${localReloadTick}`;
    if (restoredKeyRef.current === key) return;

    let cancelled = false;
    let raf1: number | null = null;
    let raf2: number | null = null;

    raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        if (cancelled) return;
        const container = scrollContainerRef.current;
        if (!container) return;

        restoredKeyRef.current = key;
        isRestoringRef.current = true;
        isProgrammaticScrollRef.current = true;

        const release = () => {
          if (restoreReleaseTimerRef.current !== null) {
            window.clearTimeout(restoreReleaseTimerRef.current);
          }
          restoreReleaseTimerRef.current = window.setTimeout(() => {
            restoreReleaseTimerRef.current = null;
            isRestoringRef.current = false;
            isProgrammaticScrollRef.current = false;
          }, 350);
        };

        const currentFocus = latestFocusRequestRef.current;
        if (currentFocus?.anchor && currentFocus.nonce !== consumedFocusNonceRef.current) {
          consumedFocusNonceRef.current = currentFocus.nonce;
          jumpToAnchor(currentFocus.anchor, false);
          release();
          return;
        }

        const progress = latestProgressRef.current;
        const savedTop =
          typeof progress.scrollY === 'number' && progress.scrollY > 0
            ? progress.scrollY
            : typeof progress.scrollTop === 'number' && progress.scrollTop > 0
              ? progress.scrollTop
              : undefined;
        const savedPercent =
          typeof progress.percent === 'number' && progress.percent > 0 ? progress.percent : undefined;
        const savedLine = progress.line ?? progress.lineNumber;
        const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);

        if (savedTop !== undefined && maxScroll > 0) {
          const clampedTop = Math.min(maxScroll, savedTop);
          container.scrollTop = clampedTop;
          const pct = Math.min(100, Math.max(0, Math.round((clampedTop / maxScroll) * 100)));
          setScrollPercent(pct);
          if (typeof savedLine === 'number' && savedLine >= 1) {
            setCurrentLine(Math.min(lines.length, Math.round(savedLine)));
          }
        } else if (savedPercent !== undefined && maxScroll > 0) {
          container.scrollTop = Math.round((Math.min(100, savedPercent) / 100) * maxScroll);
          setScrollPercent(Math.min(100, Math.max(0, Math.round(savedPercent))));
          if (typeof savedLine === 'number' && savedLine >= 1) {
            setCurrentLine(Math.min(lines.length, Math.round(savedLine)));
          }
        } else if (typeof savedLine === 'number' && savedLine > 1) {
          scrollToLine(savedLine, false);
          setCurrentLine(Math.min(lines.length, Math.round(savedLine)));
        }

        release();
      });
    });

    return () => {
      cancelled = true;
      if (raf1 !== null) window.cancelAnimationFrame(raf1);
      if (raf2 !== null) window.cancelAnimationFrame(raf2);
    };
  }, [loading, error, doc.id, reloadVersion, localReloadTick, lines.length, scrollToLine, jumpToAnchor]);

  // Respond to runtime focusRequest (e.g. clicking note anchor)
  useEffect(() => {
    if (!focusRequest?.anchor || loading || error) return;
    if (focusRequest.nonce === consumedFocusNonceRef.current) return;
    consumedFocusNonceRef.current = focusRequest.nonce;
    jumpToAnchor(focusRequest.anchor, true);
  }, [focusRequest, loading, error, jumpToAnchor]);

  const handleScroll = useCallback(() => {
    if (loading || isRestoringRef.current || isProgrammaticScrollRef.current) return;
    if (rafScrollRef.current !== null) return;
    rafScrollRef.current = window.requestAnimationFrame(() => {
      rafScrollRef.current = null;
      if (isRestoringRef.current || isProgrammaticScrollRef.current) return;
      const container = scrollContainerRef.current;
      if (!container) return;

      userScrolledRef.current = true;
      const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);
      const top = container.scrollTop;
      const percent =
        maxScroll <= 0 ? 100 : Math.min(100, Math.max(0, Math.round((top / maxScroll) * 100)));
      const estimatedLine = Math.max(
        1,
        Math.min(lines.length, Math.round((percent / 100) * Math.max(1, lines.length - 1)) + 1)
      );

      setScrollPercent(percent);
      setCurrentLine(estimatedLine);

      const nextProgress = {
        line: estimatedLine,
        lineNumber: estimatedLine,
        percent,
        scrollTop: Math.round(top),
        scrollY: Math.round(top)
      };
      latestProgressRef.current = nextProgress;

      onProgressChangeRef.current?.({
        progressType: 'line_number',
        progress: nextProgress,
        userInteracted: true
      });
    });
  }, [loading, lines.length]);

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

  const stepMatch = (delta: number) => {
    if (matches.length === 0) return;
    setActiveMatchIdx((prev) => (prev + delta + matches.length) % matches.length);
  };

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
    const inTxt =
      container.contains(range.startContainer) || container.contains(range.endContainer);
    if (!inTxt) {
      if (hadSelectionRef.current) {
        hadSelectionRef.current = false;
        onSelectionDetailChangeRef.current?.(null);
      }
      return;
    }

    const text = normalizeTxtSnippet(sel.toString());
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
    const lineHost = startEl?.closest<HTMLElement>('[data-txt-line]');
    const parsedLine = lineHost ? Number.parseInt(lineHost.dataset.txtLine ?? '', 10) : Number.NaN;
    const line = Number.isFinite(parsedLine) && parsedLine >= 1 ? parsedLine : currentLine;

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

    const scrollY = Math.round(container.scrollTop);
    const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);
    const percent =
      maxScroll > 0
        ? Math.min(100, Math.max(0, Math.round((container.scrollTop / maxScroll) * 1000) / 10))
        : scrollPercent;

    hadSelectionRef.current = true;
    onSelectionChangeRef.current?.(text);
    onSelectionDetailChangeRef.current?.({
      text,
      anchor: {
        type: 'selection',
        line,
        percent,
        scrollY,
        quote: text.slice(0, 400)
      },
      rect
    });
  }, [currentLine, scrollPercent]);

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

  const renderHighlightedLine = (text: string, lineIndex: number) => {
    const lineMatches = matchesByLine.get(lineIndex);
    if (!lineMatches || lineMatches.length === 0) {
      return text || '\u00A0';
    }

    const parts: React.ReactNode[] = [];
    let cursor = 0;
    for (const m of lineMatches) {
      if (m.start > cursor) {
        parts.push(text.slice(cursor, m.start));
      }
      const isCurrentMatch = m.globalIndex === activeMatchIdx;
      parts.push(
        <mark
          key={`${lineIndex}-${m.globalIndex}`}
          data-match-idx={m.globalIndex}
          className={`rounded-xs px-0.5 ${
            isCurrentMatch
              ? 'bg-amber-400 text-slate-950 ring-2 ring-amber-500/70'
              : 'bg-yellow-200/90 text-slate-900'
          }`}
        >
          {text.slice(m.start, m.end)}
        </mark>
      );
      cursor = m.end;
    }
    if (cursor < text.length) {
      parts.push(text.slice(cursor));
    }
    return parts;
  };

  const handleToggleLineNumbers = useCallback(() => {
    setShowLineNumbers((v) => !v);
  }, []);

  const handleToggleWordWrap = useCallback(() => {
    setWordWrap((v) => !v);
  }, []);

  // Register TXT search icon button (inline) + Line Numbers & Word Wrap toggles (overflow menu)
  useEffect(() => {
    onToolbarSlotsChangeRef.current?.({
      inlineControls: (
        <TxtInlineControls
          searchOpen={searchOpen}
          matchCount={matches.length}
          hasQuery={searchQuery.trim().length > 0}
          scrollPercent={scrollPercent}
          isSplitView={isSplitView}
          onToggleSearch={handleToggleSearch}
        />
      ),
      extraMenuContent: () => (
        <TxtOverflowMenuSection
          showLineNumbers={showLineNumbers}
          wordWrap={wordWrap}
          lineCount={lines.length}
          currentLine={currentLine}
          scrollPercent={scrollPercent}
          onToggleLineNumbers={handleToggleLineNumbers}
          onToggleWordWrap={handleToggleWordWrap}
        />
      )
    });
  }, [
    searchOpen,
    matches.length,
    searchQuery,
    scrollPercent,
    isSplitView,
    handleToggleSearch,
    showLineNumbers,
    wordWrap,
    lines.length,
    currentLine,
    handleToggleLineNumbers,
    handleToggleWordWrap
  ]);

  useEffect(() => {
    return () => {
      onToolbarSlotsChangeRef.current?.(null);
    };
  }, []);

  return (
    <div className="relative flex h-full min-h-0 flex-col bg-slate-50/70">
      {/* On-demand floating search capsule (top-right, zero permanent row height) */}
      {searchOpen && (
        <div className="absolute top-3 right-5 z-20 flex items-center gap-1 rounded-xl border border-slate-200/90 bg-white/95 px-2.5 py-1.5 text-xs shadow-lg backdrop-blur-xs">
          <Search className="h-3.5 w-3.5 shrink-0 text-slate-400" />
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                stepMatch(e.shiftKey ? -1 : 1);
              } else if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                handleCloseSearch();
              }
            }}
            placeholder="页内查找..."
            className="w-36 bg-transparent text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none sm:w-44"
          />
          {searchQuery && (
            <span className="shrink-0 px-1 text-[11px] tabular-nums text-slate-400">
              {matches.length > 0 ? `${activeMatchIdx + 1}/${matches.length}` : '0/0'}
            </span>
          )}
          <button
            type="button"
            onClick={() => stepMatch(-1)}
            disabled={matches.length === 0}
            className="rounded p-0.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 disabled:opacity-35"
            title="上一匹配项 (Shift+Enter)"
          >
            <ChevronUp className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => stepMatch(1)}
            disabled={matches.length === 0}
            className="rounded p-0.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 disabled:opacity-35"
            title="下一匹配项 (Enter)"
          >
            <ChevronDown className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={handleCloseSearch}
            className="ml-0.5 rounded p-0.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
            title="关闭查找 (Esc)"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Text body */}
      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        onMouseUp={reportSelection}
        onKeyUp={reportSelection}
        className="min-h-0 flex-1 overflow-auto p-4 sm:p-6"
      >
        {loading ? (
          <div className="flex h-64 flex-col items-center justify-center gap-2 text-sm text-slate-500">
            <Loader2 className="h-6 w-6 animate-spin text-indigo-500" />
            <span>正在加载纯文本文档...</span>
          </div>
        ) : error ? (
          <div className="mx-auto mt-10 max-w-md rounded-xl border border-rose-200 bg-white p-5 text-center shadow-xs">
            <AlertCircle className="mx-auto mb-2 h-8 w-8 text-rose-500" />
            <div className="text-sm font-medium text-slate-800">读取 TXT 文档失败</div>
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
        ) : !content ? (
          <div className="flex h-64 flex-col items-center justify-center gap-2 text-sm text-slate-400">
            <FileText className="h-7 w-7 text-slate-300" />
            <span>该文本文件当前为空</span>
          </div>
        ) : (
          <div className="mx-auto max-w-4xl rounded-xl border border-slate-200/80 bg-white py-4 shadow-xs">
            <div className="font-mono text-[13.5px] leading-6 text-slate-800">
              {lines.map((lineText, idx) => (
                <div
                  key={idx}
                  data-txt-line={idx + 1}
                  className="flex hover:bg-slate-50/80"
                >
                  {showLineNumbers && (
                    <span className="w-14 shrink-0 select-none border-r border-slate-100 pr-3 text-right text-xs tabular-nums text-slate-400">
                      {idx + 1}
                    </span>
                  )}
                  <span
                    className={`min-w-0 flex-1 px-4 ${
                      wordWrap ? 'whitespace-pre-wrap break-words' : 'whitespace-pre'
                    }`}
                  >
                    {renderHighlightedLine(lineText, idx)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
