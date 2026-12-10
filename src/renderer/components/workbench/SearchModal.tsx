import { Fragment, useEffect, useRef, useState } from 'react';
import {
  Columns2,
  CornerDownLeft,
  Database,
  Loader2,
  RefreshCw,
  Search,
  X
} from 'lucide-react';
import { api } from '@renderer/lib/api';
import type { DocumentCategory, DocumentFileType, SearchHit } from '@shared/types';
import { useWorkbenchStore } from '@renderer/stores/workbenchStore';
import { CATEGORY_MAP, CATEGORY_OPTIONS, FILE_TYPE_META, STATUS_META } from './docMeta';

const MATCHED_IN_LABELS: Record<SearchHit['matchedIn'][number], string> = {
  title: '标题',
  path: '路径',
  tags: '标签',
  notes: '笔记',
  content: '正文'
};

const SEARCH_FILE_TYPE_OPTIONS: Array<{ value: DocumentFileType | 'all'; label: string }> = [
  { value: 'all', label: '全部格式' },
  { value: 'md', label: 'MD' },
  { value: 'html', label: 'HTML' },
  { value: 'pdf', label: 'PDF' },
  { value: 'txt', label: 'TXT' },
  { value: 'image', label: '图片' }
];

function renderHighlightedSnippet(snippet: string, query: string) {
  if (!snippet) return null;

  // Support backend FTS5 <mark>...</mark> markers safely without dangerouslySetInnerHTML
  if (snippet.includes('<mark>') && snippet.includes('</mark>')) {
    const parts = snippet.split(/(<mark>.*?<\/mark>)/gi);
    return parts.map((part, idx) => {
      if (part.toLowerCase().startsWith('<mark>') && part.toLowerCase().endsWith('</mark>')) {
        const inner = part.slice(6, -7);
        return (
          <mark
            key={idx}
            className="rounded bg-amber-200/80 px-0.5 font-medium text-slate-900"
          >
            {inner}
          </mark>
        );
      }
      return <Fragment key={idx}>{part}</Fragment>;
    });
  }

  // Fallback: highlight query terms in plain text
  const tokens = query
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (tokens.length === 0) return snippet;

  const regex = new RegExp(`(${tokens.join('|')})`, 'gi');
  const segments = snippet.split(regex);
  return segments.map((seg, idx) => {
    const matched = tokens.some((tok) => new RegExp(`^${tok}$`, 'i').test(seg));
    if (matched) {
      return (
        <mark key={idx} className="rounded bg-amber-200/80 px-0.5 font-medium text-slate-900">
          {seg}
        </mark>
      );
    }
    return <Fragment key={idx}>{seg}</Fragment>;
  });
}

export function SearchModal() {
  const open = useWorkbenchStore((s) => s.searchModalOpen);
  const documents = useWorkbenchStore((s) => s.documents);
  const setSearchModalOpen = useWorkbenchStore((s) => s.setSearchModalOpen);
  const openDocument = useWorkbenchStore((s) => s.openDocument);
  const openSplitDocument = useWorkbenchStore((s) => s.openSplitDocument);
  const pushToast = useWorkbenchStore((s) => s.pushToast);

  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<DocumentCategory | 'all'>('all');
  const [fileType, setFileType] = useState<DocumentFileType | 'all'>('all');
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [reindexing, setReindexing] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(0);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const itemRefs = useRef<Array<HTMLDivElement | null>>([]);

  useEffect(() => {
    if (!open) return;
    setSelectedIndex(0);
    setTimeout(() => inputRef.current?.focus(), 20);
  }, [open]);

  useEffect(() => {
    if (!open) return;

    const trimmed = query.trim();
    if (!trimmed) {
      // Show recently opened documents as quick jump suggestions when query is empty
      const recentHits: SearchHit[] = [...documents]
        .filter((doc) => {
          if (category !== 'all' && doc.category !== category) return false;
          if (fileType !== 'all' && doc.fileType !== fileType) return false;
          return doc.status !== 'archived';
        })
        .sort((a, b) => (b.lastOpenedAt ?? b.addedAt) - (a.lastOpenedAt ?? a.addedAt))
        .slice(0, 12)
        .map((doc, idx) => ({
          documentId: doc.id,
          title: doc.title,
          filePath: doc.filePath,
          fileType: doc.fileType,
          category: doc.category,
          status: doc.status,
          snippet: doc.summary || doc.filePath,
          matchedIn: ['title'],
          rank: idx
        }));
      setHits(recentHits);
      setSelectedIndex(0);
      setSearching(false);
      return;
    }

    let cancelled = false;
    setSearching(true);
    const timer = setTimeout(async () => {
      try {
        const res = await api.search.query({
          query: trimmed,
          category,
          fileType,
          limit: 30
        });
        if (!cancelled) {
          setHits(res);
          setSelectedIndex(0);
        }
      } catch {
        // Fallback client-side filter if search service isn't available yet
        if (!cancelled) {
          const q = trimmed.toLowerCase();
          const fallback: SearchHit[] = documents
            .filter((doc) => {
              if (category !== 'all' && doc.category !== category) return false;
              if (fileType !== 'all' && doc.fileType !== fileType) return false;
              return (
                doc.title.toLowerCase().includes(q) ||
                doc.filePath.toLowerCase().includes(q) ||
                doc.summary.toLowerCase().includes(q) ||
                doc.tags.some((t) => t.name.toLowerCase().includes(q))
              );
            })
            .slice(0, 20)
            .map((doc, idx) => ({
              documentId: doc.id,
              title: doc.title,
              filePath: doc.filePath,
              fileType: doc.fileType,
              category: doc.category,
              status: doc.status,
              snippet: doc.summary || doc.filePath,
              matchedIn: ['title'],
              rank: idx
            }));
          setHits(fallback);
          setSelectedIndex(0);
        }
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 160);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, query, category, fileType, documents]);

  useEffect(() => {
    itemRefs.current[selectedIndex]?.scrollIntoView({ block: 'nearest' });
  }, [selectedIndex]);

  if (!open) return null;

  const handleOpenHit = (hit: SearchHit, asSplit = false) => {
    setSearchModalOpen(false);
    if (asSplit) {
      openSplitDocument(hit.documentId);
    } else {
      openDocument(hit.documentId);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((prev) => (hits.length === 0 ? 0 : (prev + 1) % hits.length));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((prev) =>
        hits.length === 0 ? 0 : (prev - 1 + hits.length) % hits.length
      );
    } else if (e.key === 'Enter' && hits[selectedIndex]) {
      e.preventDefault();
      handleOpenHit(hits[selectedIndex], e.shiftKey);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setSearchModalOpen(false);
    }
  };

  const handleReindexAll = async () => {
    if (reindexing) return;
    setReindexing(true);
    try {
      const res = await api.search.reindexAll();
      pushToast({
        tone: 'success',
        title: '全文索引重建完成',
        description: `已索引 ${res.indexedCount} 篇文档${res.failedCount > 0 ? `，失败 ${res.failedCount} 篇` : ''}`
      });
    } catch (error) {
      pushToast({
        tone: 'error',
        title: '重建索引失败',
        description: error instanceof Error ? error.message : String(error)
      });
    } finally {
      setReindexing(false);
    }
  };

  return (
    <div
      onClick={() => setSearchModalOpen(false)}
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-900/35 px-4 pt-[10vh] backdrop-blur-[2px]"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
        className="wb-modal-enter flex max-h-[76vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
      >
        {/* Search Input Header */}
        <div className="flex items-center gap-3 border-b border-slate-200/80 px-4 py-3">
          {searching ? (
            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-indigo-600" />
          ) : (
            <Search className="h-4 w-4 shrink-0 text-slate-400" />
          )}
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索标题、路径、标签、文档正文或阅读笔记..."
            className="w-full bg-transparent text-sm text-slate-900 outline-none placeholder:text-slate-400"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setSearchModalOpen(false)}
            className="rounded-md border border-slate-200 px-1.5 py-0.5 font-mono text-[10px] text-slate-400 hover:bg-slate-50"
          >
            ESC
          </button>
        </div>

        {/* Filter Chips */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-4 py-2 text-[11px]">
          <div className="flex flex-wrap items-center gap-1">
            {SEARCH_FILE_TYPE_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setFileType(opt.value)}
                className={`rounded-md px-2 py-0.5 font-medium transition ${
                  fileType === opt.value
                    ? 'bg-indigo-600 text-white'
                    : 'bg-white text-slate-600 ring-1 ring-slate-200/80 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <select
            aria-label="按分类筛选搜索结果"
            value={category}
            onChange={(e) => setCategory(e.target.value as DocumentCategory | 'all')}
            className="h-6 rounded-md border border-slate-200 bg-white px-2 text-[11px] text-slate-600 outline-none"
          >
            <option value="all">全部分类</option>
            {CATEGORY_OPTIONS.map((cat) => (
              <option key={cat.value} value={cat.value}>
                {cat.label}
              </option>
            ))}
          </select>
        </div>

        {/* Results List */}
        <div className="flex-1 overflow-y-auto p-2">
          {!query.trim() && hits.length > 0 && (
            <div className="px-2.5 py-1 text-[11px] font-medium text-slate-400">
              最近文档快捷直达
            </div>
          )}

          {hits.length === 0 ? (
            <div className="py-12 text-center">
              <p className="text-sm font-medium text-slate-600">
                {query.trim() ? `未找到与「${query.trim()}」匹配的文档` : '工作台暂无可检索的文档'}
              </p>
              <p className="mt-1 text-xs text-slate-400">
                可尝试更换关键词，或点击左下角「重建全文索引」
              </p>
            </div>
          ) : (
            <div className="space-y-1">
              {hits.map((hit, index) => {
                const active = index === selectedIndex;
                const fileMeta = FILE_TYPE_META[hit.fileType] ?? FILE_TYPE_META.txt;
                const catMeta = CATEGORY_MAP[hit.category] ?? CATEGORY_MAP.uncategorized;
                const statusMeta = STATUS_META[hit.status];

                return (
                  <div
                    key={hit.documentId}
                    ref={(el) => {
                      itemRefs.current[index] = el;
                    }}
                    onMouseEnter={() => setSelectedIndex(index)}
                    onClick={() => handleOpenHit(hit, false)}
                    className={`group flex cursor-pointer items-start justify-between gap-3 rounded-xl px-3 py-2.5 transition ${
                      active ? 'bg-indigo-50/90 ring-1 ring-indigo-200/80' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`rounded border px-1 py-0.2 text-[9px] font-bold ${fileMeta.badgeClass}`}
                        >
                          {fileMeta.short}
                        </span>
                        <span className="truncate text-sm font-semibold text-slate-900">
                          {hit.title}
                        </span>
                        <span
                          className={`rounded border px-1.5 py-0.2 text-[10px] ${catMeta.badgeClass}`}
                        >
                          {catMeta.label}
                        </span>
                        <span
                          className={`rounded border px-1.5 py-0.2 text-[10px] ${statusMeta.badgeClass}`}
                        >
                          {statusMeta.label}
                        </span>
                      </div>

                      {hit.snippet && (
                        <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-slate-600">
                          {renderHighlightedSnippet(hit.snippet, query)}
                        </p>
                      )}

                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px] text-slate-400">
                        {query.trim() &&
                          hit.matchedIn.map((source) => (
                            <span
                              key={source}
                              className="rounded bg-slate-100 px-1.5 py-0.2 font-medium text-slate-600"
                            >
                              命中{MATCHED_IN_LABELS[source] ?? source}
                            </span>
                          ))}
                        <span className="truncate">{hit.filePath}</span>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1 pt-0.5">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleOpenHit(hit, true);
                        }}
                        title="在右侧分屏打开 (Shift+Enter)"
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 opacity-0 transition hover:bg-white hover:text-indigo-600 group-hover:opacity-100"
                      >
                        <Columns2 className="h-3.5 w-3.5" />
                      </button>
                      {active && (
                        <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-indigo-600 text-white">
                          <CornerDownLeft className="h-3 w-3" />
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 bg-slate-50/80 px-4 py-2.5 text-[11px] text-slate-500">
          <button
            type="button"
            disabled={reindexing}
            onClick={() => void handleReindexAll()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:border-indigo-300 hover:text-indigo-700 disabled:opacity-50"
          >
            {reindexing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-600" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5 text-slate-400" />
            )}
            <span>重建全文索引</span>
          </button>

          <div className="flex items-center gap-3 text-[11px] text-slate-400">
            <span className="inline-flex items-center gap-1">
              <Database className="h-3 w-3" />
              FTS5 本地全文检索引擎
            </span>
            <span>↑↓ 选择 · Enter 打开 · Shift+Enter 分屏</span>
          </div>
        </div>
      </div>
    </div>
  );
}
