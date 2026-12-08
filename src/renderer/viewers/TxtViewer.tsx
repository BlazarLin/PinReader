import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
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
import type { ViewerCommonProps } from './types';

interface MatchLocation {
  lineIndex: number;
  start: number;
  end: number;
}

export function TxtViewer({
  doc,
  reloadVersion = 0,
  focusRequest,
  onProgressChange,
  onSelectionChange,
  onReadError
}: ViewerCommonProps) {
  const [content, setContent] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [localReloadTick, setLocalReloadTick] = useState<number>(0);

  const [showLineNumbers, setShowLineNumbers] = useState<boolean>(true);
  const [wordWrap, setWordWrap] = useState<boolean>(true);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [activeMatchIdx, setActiveMatchIdx] = useState<number>(0);
  const [scrollPercent, setScrollPercent] = useState<number>(doc.progress.percent ?? 0);
  const [currentLine, setCurrentLine] = useState<number>(doc.progress.line ?? 1);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const restoredKeyRef = useRef<string>('');
  const isProgrammaticScrollRef = useRef<boolean>(false);
  const rafScrollRef = useRef<number | null>(null);

  const onProgressChangeRef = useRef(onProgressChange);
  onProgressChangeRef.current = onProgressChange;
  const onSelectionChangeRef = useRef(onSelectionChange);
  onSelectionChangeRef.current = onSelectionChange;
  const onReadErrorRef = useRef(onReadError);
  onReadErrorRef.current = onReadError;

  useEffect(() => {
    let cancelled = false;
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

  const scrollToLine = useCallback((lineNumber: number, smooth = true) => {
    const container = scrollContainerRef.current;
    if (!container) return;
    const clamped = Math.max(1, Math.min(lines.length, Math.round(lineNumber)));
    const target = container.querySelector<HTMLElement>(`[data-txt-line="${clamped}"]`);
    if (target) {
      isProgrammaticScrollRef.current = true;
      target.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'center' });
      window.setTimeout(() => {
        isProgrammaticScrollRef.current = false;
      }, 380);
    }
  }, [lines.length]);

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

  // Restore saved reading position on load
  useEffect(() => {
    if (loading || error || !scrollContainerRef.current) return;
    const key = `${doc.id}:${reloadVersion}:${localReloadTick}`;
    if (restoredKeyRef.current === key) return;
    restoredKeyRef.current = key;

    const timer = window.setTimeout(() => {
      const container = scrollContainerRef.current;
      if (!container) return;

      if (focusRequest?.anchor) {
        if (typeof focusRequest.anchor.line === 'number') {
          scrollToLine(focusRequest.anchor.line, false);
          return;
        }
        if (typeof focusRequest.anchor.percent === 'number') {
          const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);
          container.scrollTop = Math.round((focusRequest.anchor.percent / 100) * maxScroll);
          return;
        }
      }

      isProgrammaticScrollRef.current = true;
      window.setTimeout(() => {
        isProgrammaticScrollRef.current = false;
      }, 350);

      if (typeof doc.progress.line === 'number' && doc.progress.line > 1) {
        scrollToLine(doc.progress.line, false);
      } else if (typeof doc.progress.scrollTop === 'number' && doc.progress.scrollTop > 0) {
        container.scrollTop = doc.progress.scrollTop;
      } else if (typeof doc.progress.percent === 'number' && doc.progress.percent > 0) {
        const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);
        container.scrollTop = Math.round((Math.min(100, doc.progress.percent) / 100) * maxScroll);
      }
    }, 50);

    return () => window.clearTimeout(timer);
  }, [loading, error, doc.id, doc.progress, focusRequest, reloadVersion, localReloadTick, scrollToLine]);

  // Respond to runtime focusRequest (e.g. clicking note anchor)
  useEffect(() => {
    if (!focusRequest?.anchor || loading || error) return;
    if (typeof focusRequest.anchor.line === 'number') {
      scrollToLine(focusRequest.anchor.line, true);
    } else if (typeof focusRequest.anchor.percent === 'number' && scrollContainerRef.current) {
      const container = scrollContainerRef.current;
      const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);
      isProgrammaticScrollRef.current = true;
      container.scrollTo({
        top: Math.round((Math.min(100, Math.max(0, focusRequest.anchor.percent)) / 100) * maxScroll),
        behavior: 'smooth'
      });
      window.setTimeout(() => {
        isProgrammaticScrollRef.current = false;
      }, 380);
    }
  }, [focusRequest, loading, error, scrollToLine]);

  const handleScroll = useCallback(() => {
    if (rafScrollRef.current !== null) return;
    rafScrollRef.current = window.requestAnimationFrame(() => {
      rafScrollRef.current = null;
      const container = scrollContainerRef.current;
      if (!container) return;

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

      onProgressChangeRef.current?.({
        progressType: 'line_number',
        progress: {
          line: estimatedLine,
          percent,
          scrollTop: Math.round(top)
        },
        userInteracted: !isProgrammaticScrollRef.current
      });
    });
  }, [lines.length]);

  useEffect(() => {
    return () => {
      if (rafScrollRef.current !== null) {
        window.cancelAnimationFrame(rafScrollRef.current);
      }
    };
  }, []);

  const stepMatch = (delta: number) => {
    if (matches.length === 0) return;
    setActiveMatchIdx((prev) => (prev + delta + matches.length) % matches.length);
  };

  const handleMouseUp = () => {
    const sel = window.getSelection()?.toString().trim() ?? '';
    onSelectionChangeRef.current?.(sel);
  };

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

  return (
    <div className="flex h-full min-h-0 flex-col bg-slate-50/70">
      {/* Compact TXT toolbar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 bg-white px-3 py-1.5 text-xs text-slate-600">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowLineNumbers((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 font-medium transition ${
              showLineNumbers
                ? 'border-indigo-200 bg-indigo-50 text-indigo-700'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
            title="显示或隐藏行号"
          >
            <Hash className="h-3.5 w-3.5" />
            <span>行号</span>
          </button>

          <button
            type="button"
            onClick={() => setWordWrap((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 font-medium transition ${
              wordWrap
                ? 'border-indigo-200 bg-indigo-50 text-indigo-700'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
            title="切换自动换行"
          >
            <WrapText className="h-3.5 w-3.5" />
            <span>自动换行</span>
          </button>

          <span className="hidden text-[11px] tabular-nums text-slate-400 md:inline">
            共 {lines.length} 行 · 第 {currentLine} 行 ({scrollPercent}%)
          </span>
        </div>

        {/* In-page keyword search */}
        <div className="flex items-center gap-1.5">
          <div className="flex items-center rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 focus-within:border-indigo-400 focus-within:bg-white">
            <Search className="mr-1.5 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  stepMatch(e.shiftKey ? -1 : 1);
                } else if (e.key === 'Escape') {
                  setSearchQuery('');
                }
              }}
              placeholder="页内查找..."
              className="w-32 bg-transparent text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none sm:w-44"
            />
            {searchQuery && (
              <>
                <span className="ml-1 text-[11px] tabular-nums text-slate-400">
                  {matches.length > 0 ? `${activeMatchIdx + 1}/${matches.length}` : '0/0'}
                </span>
                <button
                  type="button"
                  onClick={() => stepMatch(-1)}
                  disabled={matches.length === 0}
                  className="ml-1 rounded p-0.5 text-slate-500 hover:bg-slate-200/70 disabled:opacity-35"
                  title="上一匹配项 (Shift+Enter)"
                >
                  <ChevronUp className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => stepMatch(1)}
                  disabled={matches.length === 0}
                  className="rounded p-0.5 text-slate-500 hover:bg-slate-200/70 disabled:opacity-35"
                  title="下一匹配项 (Enter)"
                >
                  <ChevronDown className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="ml-0.5 rounded p-0.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
                  title="清空查找"
                >
                  <X className="h-3 w-3" />
                </button>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={() => setLocalReloadTick((t) => t + 1)}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs text-slate-600 transition hover:bg-slate-50"
            title="从磁盘重新读取"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Text body */}
      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        onMouseUp={handleMouseUp}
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
