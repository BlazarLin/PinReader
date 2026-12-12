import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  Check,
  Clock,
  CornerDownRight,
  Edit3,
  FilePlus2,
  FolderOpen,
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

function formatAnchorBadge(anchor: NoteAnchor | null | undefined): string {
  if (!anchor) return '';
  if (typeof anchor.page === 'number') return `第 ${anchor.page} 页`;
  if (anchor.headingText) return `§ ${anchor.headingText}`;
  if (anchor.headingId) return `§ ${anchor.headingId}`;
  if (typeof anchor.line === 'number') return `第 ${anchor.line} 行`;
  if (typeof anchor.percent === 'number') return `${Math.round(anchor.percent)}%`;
  if (anchor.quote) return '选区摘录';
  return '文档锚点';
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

  const renderNoteCard = (note: NoteWithDocument, hideDocMeta = false) => {
    const fileTypeMeta = FILE_TYPE_META[note.documentFileType] ?? FILE_TYPE_META.txt;
    const categoryMeta = CATEGORY_MAP[note.documentCategory] ?? CATEGORY_MAP.uncategorized;
    const anchorBadge = formatAnchorBadge(note.anchor);
    const quoteText = note.anchor?.quote?.trim() ?? '';
    const hasSeparateAnnotation =
      !quoteText ||
      note.content.replace(/\s+/g, ' ').trim() !== quoteText.replace(/\s+/g, ' ').trim();
    const isConfirmingDelete = confirmDeleteId === note.id;
    const isDeleting = deletingId === note.id;

    return (
      <article
        key={note.id}
        data-testid={`note-card-${note.id}`}
        className="group rounded-2xl border border-slate-200/85 bg-white p-4 shadow-2xs transition hover:border-indigo-200/90 hover:shadow-xs"
      >
        {/* Top Meta Row */}
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            {!hideDocMeta && (
              <>
                <span
                  className={`inline-flex shrink-0 items-center rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${fileTypeMeta.badgeClass}`}
                >
                  {fileTypeMeta.short}
                </span>
                <button
                  type="button"
                  onClick={() => handleJumpToSource(note)}
                  title={`打开《${note.documentTitle}》`}
                  className="max-w-[260px] truncate text-xs font-medium text-slate-700 transition hover:text-indigo-600 hover:underline sm:max-w-[360px]"
                >
                  {note.documentTitle}
                </button>
                <span
                  className={`inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-[10px] font-medium ${categoryMeta.badgeClass}`}
                >
                  {categoryMeta.label}
                </span>
                {note.documentLinkStatus === 'missing' && (
                  <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[10px] font-medium text-rose-700">
                    <AlertTriangle className="h-2.5 w-2.5" />
                    已失链
                  </span>
                )}
              </>
            )}

            {anchorBadge && (
              <button
                type="button"
                onClick={() => handleJumpToSource(note)}
                title="点击跳转至原文对应位置并高亮"
                className="inline-flex max-w-[220px] items-center gap-1 truncate rounded-full border border-indigo-200/80 bg-indigo-50/80 px-2 py-0.5 text-[11px] font-medium text-indigo-700 transition hover:bg-indigo-100"
              >
                <Bookmark className="h-3 w-3 shrink-0" />
                <span className="truncate">{anchorBadge}</span>
              </button>
            )}
          </div>

          <span
            title={`更新于 ${formatFullDateTime(note.updatedAt)}`}
            className="inline-flex shrink-0 items-center gap-1 text-[11px] text-slate-400"
          >
            <Clock className="h-3 w-3" />
            <span>{formatRelativeTime(note.updatedAt)}</span>
          </span>
        </div>

        {/* Note Title */}
        {note.title && (
          <h3 className="mb-2 text-sm font-semibold text-slate-900">{note.title}</h3>
        )}

        {/* Excerpt Blockquote */}
        {quoteText && (
          <blockquote className="mb-2.5 rounded-r-xl border-l-[3px] border-amber-400 bg-amber-50/75 px-3 py-2 text-xs leading-relaxed text-slate-700">
            <div className="mb-0.5 flex items-center gap-1 text-[10px] font-medium text-amber-700/90">
              <Quote className="h-3 w-3" />
              <span>原文摘录</span>
            </div>
            <p className="whitespace-pre-wrap">{quoteText}</p>
          </blockquote>
        )}

        {/* Annotation Body */}
        {hasSeparateAnnotation && (
          <p className="whitespace-pre-wrap text-[13px] leading-relaxed text-slate-700">
            {note.content}
          </p>
        )}

        {/* Footer Actions */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
          <button
            type="button"
            onClick={() => handleJumpToSource(note)}
            className="inline-flex items-center gap-1 rounded-lg border border-amber-200/90 bg-amber-50/70 px-2.5 py-1 text-xs font-medium text-amber-800 transition hover:border-amber-300 hover:bg-amber-100/80"
          >
            <CornerDownRight className="h-3.5 w-3.5" />
            <span>跳转原文</span>
          </button>

          <div className="flex items-center gap-1.5">
            {isConfirmingDelete ? (
              <div className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50/80 px-2 py-1 text-xs">
                <span className="text-[11px] font-medium text-rose-700">确定删除？</span>
                <button
                  type="button"
                  disabled={isDeleting}
                  onClick={() => void handleConfirmDelete(note.id)}
                  className="inline-flex items-center gap-1 rounded-md bg-rose-600 px-2 py-0.5 text-[11px] font-medium text-white transition hover:bg-rose-700 disabled:opacity-50"
                >
                  {isDeleting && <Loader2 className="h-3 w-3 animate-spin" />}
                  <span>确认删除</span>
                </button>
                <button
                  type="button"
                  disabled={isDeleting}
                  onClick={() => setConfirmDeleteId(null)}
                  className="rounded-md bg-white px-2 py-0.5 text-[11px] font-medium text-slate-600 ring-1 ring-slate-200 transition hover:bg-slate-50"
                >
                  取消
                </button>
              </div>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => openEditModal(note)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 transition hover:border-indigo-200 hover:bg-indigo-50/60 hover:text-indigo-700"
                >
                  <Edit3 className="h-3.5 w-3.5" />
                  <span>编辑</span>
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteId(note.id)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>删除</span>
                </button>
              </>
            )}
          </div>
        </div>
      </article>
    );
  };

  return (
    <div className="h-full overflow-y-auto bg-[#f8fafc]">
      <div className="mx-auto max-w-6xl space-y-4 px-5 py-5 sm:px-7">
        {/* Header & Summary Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-amber-100/90 text-amber-700">
                <StickyNote className="h-4 w-4" />
              </div>
              <h1 className="text-lg font-semibold text-slate-900">全部笔记</h1>
              <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-indigo-700 ring-1 ring-indigo-200/70">
                {hasActiveFilters ? `${notes.length} / ${totalNotesCount}` : totalNotesCount}
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              跨文档集中管理所有阅读批注与原文摘录 · 当前展示 {notes.length} 条笔记，覆盖{' '}
              {coveredDocumentCount} 篇文档
            </p>
          </div>

          <button
            type="button"
            onClick={() => openCreateModal()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-medium text-white shadow-xs transition hover:bg-indigo-700"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>新建笔记</span>
          </button>
        </div>

        {/* Filter & Search Bar */}
        <div className="space-y-2.5 rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-2xs">
          <div className="flex flex-wrap items-center gap-2.5">
            {/* Search Input */}
            <div className="flex min-w-[220px] flex-1 items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-1.5 focus-within:border-indigo-400 focus-within:bg-white">
              <Search className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              <input
                type="text"
                aria-label="搜索笔记"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="实时搜索笔记标题、批注正文、原文摘录或所属文档名..."
                className="w-full bg-transparent text-xs text-slate-800 outline-none placeholder:text-slate-400"
              />
              {query && (
                <button
                  type="button"
                  aria-label="清空搜索"
                  onClick={() => setQuery('')}
                  className="text-slate-400 hover:text-slate-700"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {/* Document Select */}
            <select
              aria-label="按所属文档筛选"
              value={selectedDocumentId}
              onChange={(e) => setSelectedDocumentId(e.target.value)}
              className="h-8 max-w-[240px] rounded-xl border border-slate-200 bg-white px-2.5 text-xs text-slate-700 outline-none focus:border-indigo-400"
            >
              <option value="all">全部所属文档 ({documents.length})</option>
              {sortedDocuments.map((doc) => (
                <option key={doc.id} value={doc.id}>
                  [{FILE_TYPE_META[doc.fileType]?.short ?? doc.fileType.toUpperCase()}] {doc.title}
                </option>
              ))}
            </select>

            {/* View Mode Toggle */}
            <div className="flex items-center rounded-xl border border-slate-200 bg-slate-50 p-0.5">
              <button
                type="button"
                onClick={() => setViewMode('timeline')}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                  viewMode === 'timeline'
                    ? 'bg-white text-indigo-700 shadow-2xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <Clock className="h-3.5 w-3.5" />
                <span>时间流</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('grouped')}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                  viewMode === 'grouped'
                    ? 'bg-white text-indigo-700 shadow-2xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <Layers className="h-3.5 w-3.5" />
                <span>按文档分组</span>
              </button>
            </div>
          </div>

          {/* Category Filter Pills */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-0.5 text-[11px] font-medium text-slate-400">分类：</span>
              <button
                type="button"
                onClick={() => setSelectedCategory('all')}
                className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition ${
                  selectedCategory === 'all'
                    ? 'border-indigo-300 bg-indigo-50 text-indigo-700'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                全部
              </button>
              {CATEGORY_OPTIONS.map((cat) => {
                const active = selectedCategory === cat.value;
                return (
                  <button
                    key={cat.value}
                    type="button"
                    onClick={() => setSelectedCategory(cat.value)}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition ${
                      active
                        ? 'border-indigo-300 bg-indigo-50 text-indigo-700'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${cat.dotClass}`} />
                    <span>{cat.label}</span>
                  </button>
                );
              })}
            </div>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="text-xs font-medium text-indigo-600 transition hover:text-indigo-700"
              >
                清空全部筛选
              </button>
            )}
          </div>
        </div>

        {/* Main Notes Content */}
        {loading && notes.length === 0 ? (
          <div className="flex items-center justify-center rounded-2xl border border-slate-200/80 bg-white py-16 text-xs text-slate-500">
            <Loader2 className="mr-2 h-4 w-4 animate-spin text-indigo-500" />
            <span>正在加载笔记...</span>
          </div>
        ) : notes.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300/90 bg-white px-6 py-14 text-center">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-50 text-amber-600">
              <StickyNote className="h-6 w-6" />
            </div>
            <h2 className="text-sm font-semibold text-slate-800">
              {hasActiveFilters ? '没有匹配当前筛选条件的笔记' : '还没有任何阅读笔记'}
            </h2>
            <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-slate-500">
              {hasActiveFilters
                ? '可以尝试调整关键词、切换文档或重置分类筛选。'
                : '在阅读文档时划选文字可一键摘录并绑定段落锚点，也可以直接在这里为任意文档新建笔记。'}
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              {hasActiveFilters ? (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
                >
                  重置筛选
                </button>
              ) : documents.length === 0 ? (
                <button
                  type="button"
                  onClick={() => void pickAndIngestFiles()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-medium text-white shadow-xs transition hover:bg-indigo-700"
                >
                  <FilePlus2 className="h-3.5 w-3.5" />
                  <span>先导入文档</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => openCreateModal()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-medium text-white shadow-xs transition hover:bg-indigo-700"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>写下第一条笔记</span>
                </button>
              )}
            </div>
          </div>
        ) : viewMode === 'timeline' ? (
          <div className="space-y-3">{notes.map((note) => renderNoteCard(note, false))}</div>
        ) : (
          <div className="space-y-5">
            {groupedNotes.map((group) => {
              const fileTypeMeta =
                FILE_TYPE_META[group.documentFileType] ?? FILE_TYPE_META.txt;
              const categoryMeta =
                CATEGORY_MAP[group.documentCategory] ?? CATEGORY_MAP.uncategorized;
              return (
                <section
                  key={group.documentId}
                  className="overflow-hidden rounded-2xl border border-slate-200/90 bg-slate-50/70"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 bg-white px-4 py-3">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <FolderOpen className="h-4 w-4 shrink-0 text-indigo-500" />
                      <span
                        className={`inline-flex shrink-0 items-center rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${fileTypeMeta.badgeClass}`}
                      >
                        {fileTypeMeta.short}
                      </span>
                      <button
                        type="button"
                        onClick={() => openDocument(group.documentId)}
                        className="max-w-[320px] truncate text-sm font-semibold text-slate-900 transition hover:text-indigo-600 hover:underline sm:max-w-[460px]"
                      >
                        {group.documentTitle}
                      </button>
                      <span
                        className={`inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-[10px] font-medium ${categoryMeta.badgeClass}`}
                      >
                        {categoryMeta.label}
                      </span>
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                        {group.items.length} 条笔记
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openCreateModal(group.documentId)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-600 transition hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700"
                      >
                        <Plus className="h-3 w-3" />
                        <span>追加笔记</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => openDocument(group.documentId)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
                      >
                        <CornerDownRight className="h-3 w-3" />
                        <span>打开文档</span>
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2.5 p-3">
                    {group.items.map((note) => renderNoteCard(note, true))}
                  </div>
                </section>
              );
            })}
          </div>
        )}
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
