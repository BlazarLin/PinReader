import { useEffect, useMemo, useState } from 'react';
import { Check, FolderInput, Loader2, Search, X } from 'lucide-react';
import type { DocumentCategory, DocumentFileType } from '@shared/types';
import { useWorkbenchStore } from '@renderer/stores/workbenchStore';
import { CATEGORY_OPTIONS, FILE_TYPE_META, formatFileSize } from './docMeta';

export function FolderImportModal() {
  const folderImportState = useWorkbenchStore((s) => s.folderImportState);
  const tags = useWorkbenchStore((s) => s.tags);
  const defaultCategory = useWorkbenchStore((s) => s.settings.defaultCategory);
  const confirmFolderImport = useWorkbenchStore((s) => s.confirmFolderImport);
  const closeFolderImportModal = useWorkbenchStore((s) => s.closeFolderImportModal);

  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set());
  const [category, setCategory] = useState<DocumentCategory>(defaultCategory ?? 'uncategorized');
  const [selectedTagIds, setSelectedTagIds] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<DocumentFileType | 'all'>('all');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!folderImportState) return;
    const initial = new Set(
      folderImportState.entries.filter((e) => !e.alreadyExists).map((e) => e.filePath)
    );
    setSelectedPaths(initial);
    setCategory(defaultCategory ?? 'uncategorized');
    setSelectedTagIds([]);
    setSearch('');
    setTypeFilter('all');
    setSubmitting(false);
  }, [folderImportState, defaultCategory]);

  const filteredEntries = useMemo(() => {
    if (!folderImportState) return [];
    const q = search.trim().toLowerCase();
    return folderImportState.entries.filter((entry) => {
      if (typeFilter !== 'all' && entry.fileType !== typeFilter) return false;
      if (
        q &&
        !entry.relativePath.toLowerCase().includes(q) &&
        !entry.fileName.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [folderImportState, search, typeFilter]);

  if (!folderImportState) return null;

  const newCount = folderImportState.entries.filter((e) => !e.alreadyExists).length;
  const existingCount = folderImportState.entries.length - newCount;

  const toggleEntry = (filePath: string) => {
    setSelectedPaths((prev) => {
      const next = new Set(prev);
      if (next.has(filePath)) next.delete(filePath);
      else next.add(filePath);
      return next;
    });
  };

  const selectAllNew = () => {
    setSelectedPaths(
      new Set(filteredEntries.filter((e) => !e.alreadyExists).map((e) => e.filePath))
    );
  };

  const selectAllVisible = () => {
    setSelectedPaths(new Set(filteredEntries.map((e) => e.filePath)));
  };

  const clearSelection = () => {
    setSelectedPaths(new Set());
  };

  const toggleTag = (tagId: string) => {
    setSelectedTagIds((prev) =>
      prev.includes(tagId) ? prev.filter((id) => id !== tagId) : [...prev, tagId]
    );
  };

  const handleConfirm = async () => {
    if (selectedPaths.size === 0 || submitting) return;
    setSubmitting(true);
    try {
      await confirmFolderImport(Array.from(selectedPaths), category, selectedTagIds);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      onClick={closeFolderImportModal}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4 backdrop-blur-[2px]"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="wb-modal-enter flex max-h-[86vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200/80 px-5 py-4">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
              <FolderInput className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-slate-900">文件夹递归导入</h2>
              <p className="mt-0.5 truncate text-xs text-slate-500" title={folderImportState.dirPath}>
                {folderImportState.dirPath} · 发现 {folderImportState.entries.length} 个文件（新增{' '}
                {newCount}，已在库中 {existingCount} · 支持 MD / HTML / PDF / TXT / 图片）
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={closeFolderImportModal}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Category & Tag Assignment Bar */}
        <div className="space-y-3 border-b border-slate-100 bg-slate-50/70 px-5 py-3">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-xs font-medium text-slate-600">批量指定分类：</span>
            <div className="flex flex-wrap gap-1.5">
              {CATEGORY_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setCategory(opt.value)}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                    category === opt.value
                      ? 'border-indigo-500 bg-indigo-600 text-white shadow-2xs'
                      : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {tags.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-slate-600">附加标签：</span>
              <div className="flex flex-wrap gap-1.5">
                {tags.map((tag) => {
                  const active = selectedTagIds.includes(tag.id);
                  return (
                    <button
                      key={tag.id}
                      type="button"
                      onClick={() => toggleTag(tag.id)}
                      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition ${
                        active
                          ? 'border-indigo-400 bg-indigo-50 text-indigo-700'
                          : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
                      }`}
                    >
                      <span
                        className="h-1.5 w-1.5 rounded-full"
                        style={{ backgroundColor: tag.color || '#6366f1' }}
                      />
                      {tag.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Filter & Selection Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-2.5">
          <div className="flex min-w-[200px] flex-1 items-center gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-2.5 py-1.5">
            <Search className="h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="按文件名或相对路径过滤..."
              className="w-full bg-transparent text-xs text-slate-800 outline-none placeholder:text-slate-400"
            />
          </div>

          <div className="flex items-center gap-1.5 text-xs">
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as DocumentFileType | 'all')}
              className="h-7 rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-600 outline-none"
            >
              <option value="all">全部格式</option>
              <option value="md">Markdown</option>
              <option value="html">HTML</option>
              <option value="pdf">PDF</option>
              <option value="txt">TXT</option>
              <option value="image">图片（PNG/BMP/SVG/JPG 等）</option>
            </select>
            <button
              type="button"
              onClick={selectAllNew}
              className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-slate-600 hover:bg-slate-50"
            >
              仅选新增
            </button>
            <button
              type="button"
              onClick={selectAllVisible}
              className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-slate-600 hover:bg-slate-50"
            >
              全选
            </button>
            <button
              type="button"
              onClick={clearSelection}
              className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-slate-600 hover:bg-slate-50"
            >
              清空
            </button>
          </div>
        </div>

        {/* File Checklist */}
        <div className="flex-1 overflow-y-auto px-5 py-2">
          {filteredEntries.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-400">没有匹配过滤条件的文档</div>
          ) : (
            <div className="divide-y divide-slate-100">
              {filteredEntries.map((entry) => {
                const checked = selectedPaths.has(entry.filePath);
                const meta = FILE_TYPE_META[entry.fileType] ?? FILE_TYPE_META.txt;
                return (
                  <label
                    key={entry.filePath}
                    className="flex cursor-pointer items-center justify-between gap-3 py-2.5 hover:bg-slate-50/70"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={checked}
                        onClick={() => toggleEntry(entry.filePath)}
                        className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border transition ${
                          checked
                            ? 'border-indigo-600 bg-indigo-600 text-white'
                            : 'border-slate-300 bg-white'
                        }`}
                      >
                        {checked && <Check className="h-3 w-3" />}
                      </button>
                      <span
                        className={`inline-flex w-10 shrink-0 justify-center rounded border px-1 py-0.5 text-[10px] font-bold ${meta.badgeClass}`}
                      >
                        {meta.short}
                      </span>
                      <div className="min-w-0">
                        <div className="truncate text-xs font-medium text-slate-800">
                          {entry.fileName}
                        </div>
                        <div className="truncate text-[11px] text-slate-400">
                          {entry.relativePath}
                        </div>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      {entry.alreadyExists && (
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-500">
                          已在库中
                        </span>
                      )}
                      <span className="text-[11px] text-slate-400">
                        {formatFileSize(entry.fileSize)}
                      </span>
                    </div>
                  </label>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-slate-200/80 bg-slate-50/70 px-5 py-3.5">
          <span className="text-xs text-slate-600">
            已勾选 <strong className="text-indigo-700">{selectedPaths.size}</strong> 个文档导入至待读队列
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={closeFolderImportModal}
              className="rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
            >
              取消
            </button>
            <button
              type="button"
              disabled={selectedPaths.size === 0 || submitting}
              onClick={() => void handleConfirm()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-1.5 text-xs font-medium text-white shadow-xs transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              批量入库 ({selectedPaths.size})
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
