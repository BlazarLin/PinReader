import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Clock,
  CornerDownRight,
  Edit3,
  FilePlus2,
  Layers,
  Loader2,
  Plus,
  Quote,
  Search,
  StickyNote,
  Trash2,
  X
} from 'lucide-react';
import type { DocumentCategory, NoteAnchor, NoteWithDocument } from '@shared/types';
import { api } from '@renderer/lib/api';
import { formatAnchorBadge, resolveNoteDisplay } from '@shared/noteDisplay';
import { useWorkbenchStore } from '@renderer/stores/workbenchStore';
import {
  CATEGORY_MAP,
  CATEGORY_OPTIONS,
  FILE_TYPE_META,
  formatRelativeTime
} from '@renderer/components/workbench/docMeta';

type NotesViewMode = 'timeline' | 'grouped';

interface EditorModalState {
  mode: 'create' | 'edit';
  editingNote: NoteWithDocument | null;
  documentId: string;
  title: string;
  quote: string;
  content: string;
}

function formatFullDateTime(ts: number): string {
  try {
    return new Date(ts).toLocaleString('zh-CN', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return '';
  }
}

function buildUpdatedAnchor(
  existing: NoteAnchor | null,
  quoteInput: string
): NoteAnchor | null {
  const trimmedQuote = quoteInput.trim();
  if (existing) {
    if (trimmedQuote) {
      return {
        ...existing,
        quote: trimmedQuote
      };
    }
    const hasCoords =
      typeof existing.page === 'number' ||
      Boolean(existing.headingId) ||
      Boolean(existing.headingText) ||
      typeof existing.percent === 'number' ||
      typeof existing.scrollY === 'number' ||
      typeof existing.line === 'number';
    if (hasCoords) {
      const { quote: _removed, ...rest } = existing;
      return rest;
    }
    return null;
  }
  return trimmedQuote ? { type: 'selection', quote: trimmedQuote } : null;
}

function isLongText(text: string | null | undefined): boolean {
  if (!text) return false;
  if (text.length > 135) return true;
  let breaks = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (text.charCodeAt(i) === 10) {
      breaks += 1;
      if (breaks >= 2) return true;
    }
  }
  return false;
}

export function NotesManagerPage() {
  const documents = useWorkbenchStore((s) => s.documents);
  const notesRevision = useWorkbenchStore((s) => s.notesRevision);
  const totalNotesCount = useWorkbenchStore((s) => s.totalNotesCount);
  const bumpNotesRevision = useWorkbenchStore((s) => s.bumpNotesRevision);
  const openDocument = useWorkbenchStore((s) => s.openDocument);
  const pickAndIngestFiles = useWorkbenchStore((s) => s.pickAndIngestFiles);
  const pushToast = useWorkbenchStore((s) => s.pushToast);

  const [notes, setNotes] = useState<NoteWithDocument[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [query, setQuery] = useState<string>('');
  const [selectedDocumentId, setSelectedDocumentId] = useState<string>('all');
  const [selectedCategory, setSelectedCategory] = useState<DocumentCategory | 'all'>('all');
  const [viewMode, setViewMode] = useState<NotesViewMode>('timeline');

  const [collapsedGroupIds, setCollapsedGroupIds] = useState<Set<string>>(() => new Set());
  const [expandedNoteIds, setExpandedNoteIds] = useState<Set<string>>(() => new Set());

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const [editor, setEditor] = useState<EditorModalState | null>(null);
  const [savingEditor, setSavingEditor] = useState<boolean>(false);
  const contentTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  const fetchNotes = useCallback(async () => {
    setLoading(true);
    try {
      const list = await api.notes.listAll({
        documentId: selectedDocumentId === 'all' ? undefined : selectedDocumentId,
        category: selectedCategory,
        query: query.trim() || undefined
      });
      setNotes(list);
    } catch (error) {
      pushToast({
        tone: 'error',
        title: '加载笔记列表失败',
        description: error instanceof Error ? error.message : String(error)
      });
    } finally {
      setLoading(false);
    }
  }, [selectedDocumentId, selectedCategory, query, pushToast]);

  useEffect(() => {
    const timer = window.setTimeout(
      () => {
        void fetchNotes();
      },
      query.trim() ? 100 : 0
    );
    return () => window.clearTimeout(timer);
  }, [fetchNotes, notesRevision, query]);

  // Close editor modal on Escape
  useEffect(() => {
    if (!editor) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !savingEditor) {
        e.stopPropagation();
        setEditor(null);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [editor, savingEditor]);

  // Focus textarea when opening editor modal
  useEffect(() => {
    if (!editor) return;
    const raf = window.requestAnimationFrame(() => {
      contentTextareaRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(raf);
  }, [editor?.mode, editor?.editingNote?.id]);

  const sortedDocuments = useMemo(
    () =>
      [...documents].sort(
        (a, b) => (b.lastOpenedAt ?? b.updatedAt) - (a.lastOpenedAt ?? a.updatedAt)
      ),
    [documents]
  );

  const coveredDocumentCount = useMemo(() => {
    const ids = new Set(notes.map((n) => n.documentId));
    return ids.size;
  }, [notes]);

  const groupedNotes = useMemo(() => {
    const groupMap = new Map<
      string,
      {
        documentId: string;
        documentTitle: string;
        documentFileType: NoteWithDocument['documentFileType'];
        documentCategory: NoteWithDocument['documentCategory'];
        documentLinkStatus: NoteWithDocument['documentLinkStatus'];
        documentFilePath: string;
        latestUpdatedAt: number;
        items: NoteWithDocument[];
      }
    >();

    for (const note of notes) {
      const existing = groupMap.get(note.documentId);
      if (existing) {
        existing.items.push(note);
        if (note.updatedAt > existing.latestUpdatedAt) {
          existing.latestUpdatedAt = note.updatedAt;
        }
      } else {
        groupMap.set(note.documentId, {
          documentId: note.documentId,
          documentTitle: note.documentTitle,
          documentFileType: note.documentFileType,
          documentCategory: note.documentCategory,
          documentLinkStatus: note.documentLinkStatus,
          documentFilePath: note.documentFilePath,
          latestUpdatedAt: note.updatedAt,
          items: [note]
        });
      }
    }

    return Array.from(groupMap.values()).sort(
      (a, b) => b.latestUpdatedAt - a.latestUpdatedAt
    );
  }, [notes]);

  const allGroupsCollapsed =
    groupedNotes.length > 0 && groupedNotes.every((g) => collapsedGroupIds.has(g.documentId));

  const toggleGroupCollapsed = (documentId: string) => {
    setCollapsedGroupIds((prev) => {
      const next = new Set(prev);
      if (next.has(documentId)) {
        next.delete(documentId);
      } else {
        next.add(documentId);
      }
      return next;
    });
  };

  const toggleAllGroups = () => {
    if (allGroupsCollapsed) {
      setCollapsedGroupIds(new Set());
    } else {
      setCollapsedGroupIds(new Set(groupedNotes.map((g) => g.documentId)));
    }
  };

  const toggleNoteExpanded = (noteId: string) => {
    setExpandedNoteIds((prev) => {
      const next = new Set(prev);
      if (next.has(noteId)) {
        next.delete(noteId);
      } else {
        next.add(noteId);
      }
      return next;
    });
  };

  const hasActiveFilters =
    Boolean(query.trim()) ||
    selectedDocumentId !== 'all' ||
    selectedCategory !== 'all';

  const resetFilters = () => {
    setQuery('');
    setSelectedDocumentId('all');
    setSelectedCategory('all');
  };

  const openCreateModal = (presetDocumentId?: string) => {
    const defaultDocId =
      presetDocumentId ||
      (selectedDocumentId !== 'all' ? selectedDocumentId : sortedDocuments[0]?.id ?? '');
    setEditor({
      mode: 'create',
      editingNote: null,
      documentId: defaultDocId,
      title: '',
      quote: '',
      content: ''
    });
  };

  const openEditModal = (note: NoteWithDocument) => {
    setConfirmDeleteId(null);
    setEditor({
      mode: 'edit',
      editingNote: note,
      documentId: note.documentId,
      title: note.title,
      quote: note.anchor?.quote ?? '',
      content: note.content
    });
  };

  const handleSaveEditor = async () => {
    if (!editor || savingEditor) return;
    const trimmedContent = editor.content.trim();
    if (!trimmedContent) {
      pushToast({
        tone: 'warning',
        title: '请填写笔记正文',
        durationMs: 2500
      });
      return;
    }

    if (editor.mode === 'create' && !editor.documentId) {
      pushToast({
        tone: 'warning',
        title: '请先选择所属文档',
        durationMs: 2500
      });
      return;
    }

    setSavingEditor(true);
    try {
      if (editor.mode === 'create') {
        const trimmedQuote = editor.quote.trim();
        const anchor: NoteAnchor | null = trimmedQuote
          ? { type: 'selection', quote: trimmedQuote }
          : null;
        await api.notes.create({
          documentId: editor.documentId,
          title: editor.title.trim(),
          content: trimmedContent,
          anchor
        });
        setEditor(null);
        bumpNotesRevision();
        await fetchNotes();
        pushToast({
          tone: 'success',
          title: '已新建笔记',
          durationMs: 2500
        });
      } else if (editor.editingNote) {
        const nextAnchor = buildUpdatedAnchor(editor.editingNote.anchor, editor.quote);
        const updated = await api.notes.update({
          id: editor.editingNote.id,
          title: editor.title.trim(),
          content: trimmedContent,
          anchor: nextAnchor
        });
        setEditor(null);
        if (updated) {
          bumpNotesRevision();
          await fetchNotes();
          pushToast({
            tone: 'success',
            title: '笔记已更新',
            durationMs: 2500
          });
        }
      }
    } catch (error) {
      pushToast({
        tone: 'error',
        title: editor.mode === 'create' ? '新建笔记失败' : '保存笔记失败',
        description: error instanceof Error ? error.message : String(error)
      });
    } finally {
      setSavingEditor(false);
    }
  };

  const handleConfirmDelete = async (noteId: string) => {
    if (deletingId) return;
    setDeletingId(noteId);
    try {
      const res = await api.notes.delete(noteId);
      if (res.ok) {
        setConfirmDeleteId(null);
        setNotes((prev) => prev.filter((item) => item.id !== noteId));
        bumpNotesRevision();
        pushToast({
          tone: 'info',
          title: '笔记已删除',
          durationMs: 2500
        });
      }
    } catch (error) {
      pushToast({
        tone: 'error',
        title: '删除笔记失败',
        description: error instanceof Error ? error.message : String(error)
      });
    } finally {
      setDeletingId(null);
    }
  };

  const handleJumpToSource = (note: NoteWithDocument) => {
    openDocument(note.documentId, note.anchor ?? undefined);
  };

  const renderNoteRow = (note: NoteWithDocument, hideDocMeta = false) => {
    const fileTypeMeta = FILE_TYPE_META[note.documentFileType] ?? FILE_TYPE_META.txt;
    const categoryMeta = CATEGORY_MAP[note.documentCategory] ?? CATEGORY_MAP.uncategorized;
    const anchorBadge = formatAnchorBadge(note.anchor);
    const display = resolveNoteDisplay(note);
    const isExpanded = expandedNoteIds.has(note.id);
    const expandable =
      isLongText(display.excerptBody) ||
      isLongText(display.displayAnnotation) ||
      isLongText(display.displayQuote);
    const isConfirmingDelete = confirmDeleteId === note.id;
    const isDeleting = deletingId === note.id;

    const handleBodyClick = () => {
      if (!expandable) return;
      const selection = window.getSelection()?.toString();
      if (selection && selection.length > 0) return;
      toggleNoteExpanded(note.id);
    };

    return (
      <article
        key={note.id}
        data-testid={`note-card-${note.id}`}
        className="group px-3.5 py-2 transition-colors hover:bg-slate-50/85"
      >
        {/* Row 1: Core Deduplicated Content + Right Compact Actions */}
        <div className="flex items-start justify-between gap-3">
          <div
            onClick={handleBodyClick}
            className={`min-w-0 flex-1 ${expandable ? 'cursor-pointer' : ''}`}
          >
            {display.isPureExcerpt ? (
              <div className="border-l-2 border-amber-400 pl-2.5">
                {display.displayTitle && (
                  <h3 className="mb-0.5 text-[13px] font-semibold leading-snug text-slate-900">
                    {display.displayTitle}
                  </h3>
                )}
                <p
                  className={`whitespace-pre-wrap text-[13px] leading-[1.45] text-slate-700 ${
                    isExpanded ? '' : 'line-clamp-3'
                  }`}
                >
                  {display.excerptBody}
                </p>
              </div>
            ) : (
              <div>
                {display.displayTitle && (
                  <h3 className="mb-0.5 text-[13px] font-semibold leading-snug text-slate-900">
                    {display.displayTitle}
                  </h3>
                )}
                {display.displayQuote && (
                  <blockquote
                    className={`mb-1 rounded-r border-l-2 border-amber-400 bg-amber-50/55 py-0.5 pl-2 pr-1.5 text-[12px] leading-snug text-slate-500 ${
                      isExpanded ? '' : 'line-clamp-2'
                    }`}
                  >
                    {display.displayQuote}
                  </blockquote>
                )}
                {display.displayAnnotation && (
                  <p
                    className={`whitespace-pre-wrap text-[13px] leading-[1.45] text-slate-800 ${
                      isExpanded ? '' : 'line-clamp-3'
                    }`}
                  >
                    {display.displayAnnotation}
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Right Compact Inline Actions */}
          <div className="flex shrink-0 items-center gap-1 pt-0.5">
            {isConfirmingDelete ? (
              <div className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[11px]">
                <span className="font-medium text-rose-700">删除?</span>
                <button
                  type="button"
                  disabled={isDeleting}
                  onClick={() => void handleConfirmDelete(note.id)}
                  className="inline-flex items-center gap-0.5 rounded bg-rose-600 px-1.5 py-0.5 text-[11px] font-medium text-white transition hover:bg-rose-700 disabled:opacity-50"
                >
                  {isDeleting && <Loader2 className="h-2.5 w-2.5 animate-spin" />}
                  <span>确认</span>
                </button>
                <button
                  type="button"
                  disabled={isDeleting}
                  onClick={() => setConfirmDeleteId(null)}
                  className="rounded bg-white px-1.5 py-0.5 text-[11px] text-slate-600 ring-1 ring-slate-200 transition hover:bg-slate-50"
                >
                  取消
                </button>
              </div>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => handleJumpToSource(note)}
                  title="跳转至原文对应位置并高亮"
                  className="inline-flex items-center gap-0.5 rounded-md border border-amber-200/80 bg-amber-50/65 px-2 py-0.5 text-[11px] font-medium text-amber-800 transition hover:border-amber-300 hover:bg-amber-100/80"
                >
                  <CornerDownRight className="h-3 w-3" />
                  <span>跳转</span>
                </button>
                <button
                  type="button"
                  aria-label="编辑笔记"
                  title="编辑笔记"
                  onClick={() => openEditModal(note)}
                  className="rounded-md p-1 text-slate-400 transition hover:bg-indigo-50 hover:text-indigo-600"
                >
                  <Edit3 className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="删除笔记"
                  title="删除笔记"
                  onClick={() => setConfirmDeleteId(note.id)}
                  className="rounded-md p-1 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </>
            )}
          </div>
        </div>

        {/* Row 2: Ultra-thin Meta Line */}
        <div className="mt-1 flex items-center justify-between gap-2 text-[11px] leading-none text-slate-400">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            {!hideDocMeta && (
              <>
                <span
                  className={`inline-flex shrink-0 items-center rounded border px-1 py-[1px] text-[10px] font-semibold leading-tight ${fileTypeMeta.badgeClass}`}
                >
                  {fileTypeMeta.short}
                </span>
                <button
                  type="button"
                  onClick={() => handleJumpToSource(note)}
                  title={`打开《${note.documentTitle}》`}
                  className="max-w-[240px] truncate text-[11px] font-medium text-slate-500 transition hover:text-indigo-600 hover:underline sm:max-w-[340px]"
                >
                  {note.documentTitle}
                </button>
                <span className="text-slate-300">·</span>
                <span className="inline-flex shrink-0 items-center gap-1 text-[11px] text-slate-400">
                  <span className={`h-1.5 w-1.5 rounded-full ${categoryMeta.dotClass}`} />
                  <span>{categoryMeta.label}</span>
                </span>
                {note.documentLinkStatus === 'missing' && (
                  <span className="inline-flex shrink-0 items-center gap-0.5 rounded bg-rose-50 px-1 py-0.5 text-[10px] font-medium text-rose-600">
                    <AlertTriangle className="h-2.5 w-2.5" />
                    失链
                  </span>
                )}
              </>
            )}

            {anchorBadge && (
              <button
                type="button"
                onClick={() => handleJumpToSource(note)}
                title="点击跳转至原文对应位置并高亮"
                className="inline-flex max-w-[200px] items-center gap-0.5 truncate rounded bg-indigo-50/85 px-1.5 py-0.5 text-[10px] font-medium text-indigo-700 transition hover:bg-indigo-100"
              >
                <Bookmark className="h-2.5 w-2.5 shrink-0" />
                <span className="truncate">{anchorBadge}</span>
              </button>
            )}

            {expandable && (
              <button
                type="button"
                onClick={() => toggleNoteExpanded(note.id)}
                className="text-[10px] font-medium text-indigo-500 transition hover:text-indigo-700"
              >
                {isExpanded ? '收起' : '展开全文'}
              </button>
            )}
          </div>

          <span
            title={`更新于 ${formatFullDateTime(note.updatedAt)}`}
            className="inline-flex shrink-0 items-center gap-1 text-[10px] text-slate-400"
          >
            <Clock className="h-2.5 w-2.5" />
            <span>{formatRelativeTime(note.updatedAt)}</span>
          </span>
        </div>
      </article>
    );
  };

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[#f8fafc]">
      {/* Compact Sticky Control Bar (~48px single row) */}
      <header
        data-testid="notes-toolbar"
        className="shrink-0 border-b border-slate-200/85 bg-white/95 px-4 py-2 backdrop-blur-sm sm:px-6"
      >
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2">
          {/* Title & Compact Counters */}
          <div className="flex items-center gap-1.5">
            <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-amber-100/90 text-amber-700">
              <StickyNote className="h-3.5 w-3.5" />
            </span>
            <h1 className="text-[14px] font-semibold text-slate-900">全部笔记</h1>
            <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700 ring-1 ring-indigo-200/60">
              {hasActiveFilters ? `${notes.length} / ${totalNotesCount}` : totalNotesCount}
            </span>
            <span className="hidden text-[11px] text-slate-400 sm:inline">
              · {coveredDocumentCount} 篇文档
            </span>
          </div>

          {/* Inline Search, Filters, View Switch & Primary Action */}
          <div className="flex flex-1 flex-wrap items-center justify-end gap-1.5">
            {/* Search Input */}
            <div className="flex h-7 min-w-[160px] max-w-[260px] flex-1 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50/80 px-2 focus-within:border-indigo-400 focus-within:bg-white">
              <Search className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              <input
                type="text"
                aria-label="搜索笔记"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜索笔记、摘录或文档..."
                className="w-full bg-transparent text-xs text-slate-800 outline-none placeholder:text-slate-400"
              />
              {query && (
                <button
                  type="button"
                  aria-label="清空搜索"
                  onClick={() => setQuery('')}
                  className="text-slate-400 hover:text-slate-700"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>

            {/* Document Filter */}
            <select
              aria-label="按所属文档筛选"
              value={selectedDocumentId}
              onChange={(e) => setSelectedDocumentId(e.target.value)}
              className="h-7 max-w-[168px] rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-700 outline-none focus:border-indigo-400"
            >
              <option value="all">全部文档 ({documents.length})</option>
              {sortedDocuments.map((doc) => (
                <option key={doc.id} value={doc.id}>
                  [{FILE_TYPE_META[doc.fileType]?.short ?? doc.fileType.toUpperCase()}] {doc.title}
                </option>
              ))}
            </select>

            {/* Category Compact Filter */}
            <select
              aria-label="按分类筛选"
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value as DocumentCategory | 'all')}
              className="h-7 rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-700 outline-none focus:border-indigo-400"
            >
              <option value="all">全部分类</option>
              {CATEGORY_OPTIONS.map((cat) => (
                <option key={cat.value} value={cat.value}>
                  {cat.label}
                </option>
              ))}
            </select>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="h-7 rounded-lg px-2 text-[11px] font-medium text-indigo-600 transition hover:bg-indigo-50"
              >
                重置
              </button>
            )}

            {/* View Mode Toggle */}
            <div className="flex h-7 items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5">
              <button
                type="button"
                data-testid="view-mode-timeline"
                onClick={() => setViewMode('timeline')}
                className={`inline-flex h-full items-center gap-1 rounded-md px-2 text-[11px] font-medium transition ${
                  viewMode === 'timeline'
                    ? 'bg-white text-indigo-700 shadow-2xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <Clock className="h-3 w-3" />
                <span>时间流</span>
              </button>
              <button
                type="button"
                data-testid="view-mode-grouped"
                onClick={() => setViewMode('grouped')}
                className={`inline-flex h-full items-center gap-1 rounded-md px-2 text-[11px] font-medium transition ${
                  viewMode === 'grouped'
                    ? 'bg-white text-indigo-700 shadow-2xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <Layers className="h-3 w-3" />
                <span>按文档分组</span>
              </button>
            </div>

            {/* Expand/Collapse All (Grouped View Only) */}
            {viewMode === 'grouped' && groupedNotes.length > 0 && (
              <button
                type="button"
                data-testid="toggle-all-groups-btn"
                onClick={toggleAllGroups}
                className="inline-flex h-7 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-[11px] font-medium text-slate-600 transition hover:border-indigo-200 hover:bg-indigo-50/70 hover:text-indigo-700"
              >
                {allGroupsCollapsed ? (
                  <>
                    <ChevronsUpDown className="h-3.5 w-3.5" />
                    <span>全部展开</span>
                  </>
                ) : (
                  <>
                    <ChevronsDownUp className="h-3.5 w-3.5" />
                    <span>全部折叠</span>
                  </>
                )}
              </button>
            )}

            {/* New Note Button */}
            <button
              type="button"
              onClick={() => openCreateModal()}
              className="inline-flex h-7 items-center gap-1 rounded-lg bg-indigo-600 px-2.5 text-xs font-medium text-white shadow-2xs transition hover:bg-indigo-700"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>新建</span>
            </button>
          </div>
        </div>
      </header>

      {/* Scrollable Notes Review Canvas */}
      <div data-testid="notes-scroll-container" className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-6xl px-4 py-3 sm:px-6">
          {loading && notes.length === 0 ? (
            <div className="flex items-center justify-center rounded-xl border border-slate-200/80 bg-white py-14 text-xs text-slate-500">
              <Loader2 className="mr-2 h-4 w-4 animate-spin text-indigo-500" />
              <span>正在加载笔记...</span>
            </div>
          ) : notes.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300/90 bg-white px-6 py-12 text-center">
              <div className="mx-auto mb-2.5 flex h-11 w-11 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
                <StickyNote className="h-5 w-5" />
              </div>
              <h2 className="text-sm font-semibold text-slate-800">
                {hasActiveFilters ? '没有匹配当前筛选条件的笔记' : '还没有任何阅读笔记'}
              </h2>
              <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-slate-500">
                {hasActiveFilters
                  ? '可以尝试调整关键词、切换文档或重置分类筛选。'
                  : '在阅读文档时划选文字可一键摘录并绑定段落锚点，也可以直接在这里为任意文档新建笔记。'}
              </p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                {hasActiveFilters ? (
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
                  >
                    重置筛选
                  </button>
                ) : documents.length === 0 ? (
                  <button
                    type="button"
                    onClick={() => void pickAndIngestFiles()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-medium text-white shadow-2xs transition hover:bg-indigo-700"
                  >
                    <FilePlus2 className="h-3.5 w-3.5" />
                    <span>先导入文档</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => openCreateModal()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-medium text-white shadow-2xs transition hover:bg-indigo-700"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>写下第一条笔记</span>
                  </button>
                )}
              </div>
            </div>
          ) : viewMode === 'timeline' ? (
            <div
              data-testid="notes-timeline-list"
              className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200/85 bg-white shadow-2xs"
            >
              {notes.map((note) => renderNoteRow(note, false))}
            </div>
          ) : (
            <div data-testid="notes-grouped-list" className="space-y-2.5">
              {groupedNotes.map((group) => {
                const fileTypeMeta =
                  FILE_TYPE_META[group.documentFileType] ?? FILE_TYPE_META.txt;
                const categoryMeta =
                  CATEGORY_MAP[group.documentCategory] ?? CATEGORY_MAP.uncategorized;
                const isCollapsed = collapsedGroupIds.has(group.documentId);

                return (
                  <section
                    key={group.documentId}
                    data-testid={`note-group-${group.documentId}`}
                    className="overflow-hidden rounded-xl border border-slate-200/90 bg-white shadow-2xs"
                  >
                    {/* Collapsible Document Group Header */}
                    <div
                      className={`flex items-center justify-between gap-2 bg-slate-50/85 px-3 py-2 transition-colors hover:bg-slate-100/80 ${
                        isCollapsed ? '' : 'border-b border-slate-200/80'
                      }`}
                    >
                      <button
                        type="button"
                        data-testid={`group-toggle-${group.documentId}`}
                        aria-expanded={!isCollapsed}
                        onClick={() => toggleGroupCollapsed(group.documentId)}
                        className="flex min-w-0 flex-1 items-center gap-2 text-left"
                      >
                        {isCollapsed ? (
                          <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
                        ) : (
                          <ChevronDown className="h-4 w-4 shrink-0 text-slate-500" />
                        )}
                        <span
                          className={`inline-flex shrink-0 items-center rounded border px-1.5 py-0.5 text-[10px] font-semibold leading-none ${fileTypeMeta.badgeClass}`}
                        >
                          {fileTypeMeta.short}
                        </span>
                        <span className="truncate text-[13px] font-semibold text-slate-900">
                          {group.documentTitle}
                        </span>
                        <span
                          className={`inline-flex shrink-0 items-center rounded-full border px-1.5 py-0.5 text-[10px] font-medium leading-none ${categoryMeta.badgeClass}`}
                        >
                          {categoryMeta.label}
                        </span>
                        {group.documentLinkStatus === 'missing' && (
                          <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[10px] font-medium text-rose-700">
                            <AlertTriangle className="h-2.5 w-2.5" />
                            已失链
                          </span>
                        )}
                        <span className="shrink-0 rounded-full bg-slate-200/75 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                          {group.items.length} 条笔记
                        </span>
                      </button>

                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openCreateModal(group.documentId)}
                          title="为该文档追加笔记"
                          className="inline-flex items-center gap-0.5 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-600 transition hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700"
                        >
                          <Plus className="h-3 w-3" />
                          <span>追加</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openDocument(group.documentId)}
                          title="打开文档"
                          className="inline-flex items-center gap-0.5 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
                        >
                          <CornerDownRight className="h-3 w-3" />
                          <span>打开</span>
                        </button>
                      </div>
                    </div>

                    {/* Group Notes List (hidden when collapsed; no redundant doc metadata inside) */}
                    {!isCollapsed && (
                      <div
                        data-testid={`group-items-${group.documentId}`}
                        className="divide-y divide-slate-100 bg-white"
                      >
                        {group.items.map((note) => renderNoteRow(note, true))}
                      </div>
                    )}
                  </section>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Create / Edit Note Modal */}
      {editor && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={editor.mode === 'create' ? '新建笔记' : '编辑笔记'}
          onClick={() => {
            if (!savingEditor) setEditor(null);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4 backdrop-blur-[2px]"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
          >
            {/* Modal Header */}
            <div className="flex items-center justify-between border-b border-slate-200/80 px-5 py-3.5">
              <div className="flex items-center gap-2">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
                  {editor.mode === 'create' ? (
                    <Plus className="h-4 w-4" />
                  ) : (
                    <Edit3 className="h-4 w-4" />
                  )}
                </span>
                <h2 className="text-sm font-semibold text-slate-900">
                  {editor.mode === 'create' ? '新建阅读笔记' : '编辑阅读笔记'}
                </h2>
              </div>
              <button
                type="button"
                disabled={savingEditor}
                onClick={() => setEditor(null)}
                aria-label="关闭弹窗"
                className="rounded-lg p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Modal Body */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSaveEditor();
              }}
              className="space-y-3.5 p-5"
            >
              {/* Target Document Selector / Info */}
              {editor.mode === 'create' ? (
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700">
                    所属文档 <span className="text-rose-500">*</span>
                  </label>
                  {sortedDocuments.length === 0 ? (
                    <div className="flex items-center justify-between rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2.5 text-xs text-amber-900">
                      <span>文档库为空，请先导入至少一篇文档后再新建笔记。</span>
                      <button
                        type="button"
                        onClick={() => {
                          setEditor(null);
                          void pickAndIngestFiles();
                        }}
                        className="shrink-0 rounded-lg bg-amber-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-amber-700"
                      >
                        导入文档
                      </button>
                    </div>
                  ) : (
                    <select
                      aria-label="选择所属文档"
                      value={editor.documentId}
                      onChange={(e) =>
                        setEditor((prev) =>
                          prev ? { ...prev, documentId: e.target.value } : prev
                        )
                      }
                      className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs text-slate-800 outline-none focus:border-indigo-400 focus:bg-white"
                    >
                      {sortedDocuments.map((doc) => (
                        <option key={doc.id} value={doc.id}>
                          [{FILE_TYPE_META[doc.fileType]?.short ?? doc.fileType.toUpperCase()}]{' '}
                          {doc.title}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              ) : (
                editor.editingNote && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50 px-3 py-2 text-xs">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span
                        className={`inline-flex shrink-0 items-center rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${
                          (FILE_TYPE_META[editor.editingNote.documentFileType] ?? FILE_TYPE_META.txt)
                            .badgeClass
                        }`}
                      >
                        {(FILE_TYPE_META[editor.editingNote.documentFileType] ?? FILE_TYPE_META.txt)
                          .short}
                      </span>
                      <span className="truncate font-medium text-slate-800">
                        {editor.editingNote.documentTitle}
                      </span>
                    </div>
                    {formatAnchorBadge(editor.editingNote.anchor) && (
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-700">
                        <Bookmark className="h-3 w-3" />
                        <span>{formatAnchorBadge(editor.editingNote.anchor)}</span>
                      </span>
                    )}
                  </div>
                )
              )}

              {/* Note Title */}
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">
                  笔记标题 <span className="font-normal text-slate-400">（可选）</span>
                </label>
                <input
                  type="text"
                  value={editor.title}
                  onChange={(e) =>
                    setEditor((prev) => (prev ? { ...prev, title: e.target.value } : prev))
                  }
                  onKeyDown={(e) => {
                    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                      e.preventDefault();
                      void handleSaveEditor();
                    }
                  }}
                  placeholder="例如：架构核心约束、待确认接口细节..."
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs text-slate-800 placeholder:text-slate-400 outline-none focus:border-indigo-400 focus:bg-white"
                />
              </div>

              {/* Excerpt Quote */}
              <div>
                <label className="mb-1.5 flex items-center gap-1 text-xs font-medium text-slate-700">
                  <Quote className="h-3.5 w-3.5 text-amber-500" />
                  <span>原文摘录引文</span>
                  <span className="font-normal text-slate-400">（可选，保留原定位锚点）</span>
                </label>
                <textarea
                  rows={2}
                  value={editor.quote}
                  onChange={(e) =>
                    setEditor((prev) => (prev ? { ...prev, quote: e.target.value } : prev))
                  }
                  onKeyDown={(e) => {
                    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                      e.preventDefault();
                      void handleSaveEditor();
                    }
                  }}
                  placeholder="粘贴或编辑关联的原文摘录段落..."
                  className="w-full resize-none rounded-xl border border-amber-200/90 bg-amber-50/40 px-3 py-2 text-xs leading-relaxed text-slate-800 placeholder:text-slate-400 outline-none focus:border-amber-400 focus:bg-white"
                />
              </div>

              {/* Note Content */}
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">
                  笔记正文 <span className="text-rose-500">*</span>
                </label>
                <textarea
                  ref={contentTextareaRef}
                  rows={5}
                  value={editor.content}
                  onChange={(e) =>
                    setEditor((prev) => (prev ? { ...prev, content: e.target.value } : prev))
                  }
                  onKeyDown={(e) => {
                    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                      e.preventDefault();
                      void handleSaveEditor();
                    }
                  }}
                  placeholder="记录阅读思考、结论摘要或待办事项（Ctrl+Enter 快速保存）..."
                  className="w-full resize-y rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs leading-relaxed text-slate-800 placeholder:text-slate-400 outline-none focus:border-indigo-400 focus:bg-white"
                />
              </div>

              {/* Modal Footer */}
              <div className="flex items-center justify-between border-t border-slate-100 pt-3">
                <span className="text-[11px] text-slate-400">快捷键：Ctrl + Enter 保存</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={savingEditor}
                    onClick={() => setEditor(null)}
                    className="rounded-xl border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-50"
                  >
                    取消
                  </button>
                  <button
                    type="submit"
                    disabled={
                      savingEditor ||
                      !editor.content.trim() ||
                      (editor.mode === 'create' && !editor.documentId)
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-1.5 text-xs font-medium text-white shadow-xs transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {savingEditor ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Check className="h-3.5 w-3.5" />
                    )}
                    <span>{editor.mode === 'create' ? '保存笔记' : '保存修改'}</span>
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
