import { useState } from 'react';
import {
  FolderPlus,
  FolderSync,
  Loader2,
  RefreshCw,
  Trash2,
  X
} from 'lucide-react';
import type { DocumentCategory } from '@shared/types';
import { useWorkbenchStore } from '@renderer/stores/workbenchStore';
import { CATEGORY_OPTIONS, formatRelativeTime } from './docMeta';

export function WatchFoldersModal() {
  const open = useWorkbenchStore((s) => s.watchModalOpen);
  const watchFolders = useWorkbenchStore((s) => s.watchFolders);
  const setWatchModalOpen = useWorkbenchStore((s) => s.setWatchModalOpen);
  const addWatchFolder = useWorkbenchStore((s) => s.addWatchFolder);
  const updateWatchFolder = useWorkbenchStore((s) => s.updateWatchFolder);
  const deleteWatchFolder = useWorkbenchStore((s) => s.deleteWatchFolder);
  const scanWatchFolderNow = useWorkbenchStore((s) => s.scanWatchFolderNow);

  const [newCategory, setNewCategory] = useState<DocumentCategory>('uncategorized');
  const [newRecursive, setNewRecursive] = useState(true);
  const [adding, setAdding] = useState(false);
  const [scanningId, setScanningId] = useState<string | null>(null);

  if (!open) return null;

  const handleAdd = async () => {
    setAdding(true);
    try {
      await addWatchFolder({
        defaultCategory: newCategory,
        recursive: newRecursive,
        enabled: true
      });
    } finally {
      setAdding(false);
    }
  };

  const handleScanNow = async (id: string) => {
    setScanningId(id);
    try {
      await scanWatchFolderNow(id);
    } finally {
      setScanningId(null);
    }
  };

  return (
    <div
      onClick={() => setWatchModalOpen(false)}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4 backdrop-blur-[2px]"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="wb-modal-enter flex max-h-[84vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200/80 px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
              <FolderSync className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">目录自动监听管理</h2>
              <p className="mt-0.5 text-xs text-slate-500">
                监听本地项目或文档目录，新增 MD / HTML / PDF / TXT 自动加入待读队列
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setWatchModalOpen(false)}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Add Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-slate-50/80 px-5 py-3">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <label className="flex items-center gap-1.5 text-slate-600">
              <span>默认分类：</span>
              <select
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value as DocumentCategory)}
                className="h-7 rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-700 outline-none focus:border-indigo-400"
              >
                {CATEGORY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex cursor-pointer items-center gap-1.5 text-slate-600">
              <input
                type="checkbox"
                checked={newRecursive}
                onChange={(e) => setNewRecursive(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
              />
              <span>递归监听子目录</span>
            </label>
          </div>

          <button
            type="button"
            disabled={adding}
            onClick={() => void handleAdd()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white shadow-xs transition hover:bg-indigo-700 disabled:opacity-50"
          >
            {adding ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <FolderPlus className="h-3.5 w-3.5" />
            )}
            选择本地目录并监听
          </button>
        </div>

        {/* Watched Folders List */}
        <div className="flex-1 overflow-y-auto px-5 py-4">
          {watchFolders.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 py-12 text-center">
              <FolderSync className="mb-2.5 h-8 w-8 text-slate-300" />
              <p className="text-sm font-medium text-slate-600">暂未配置监听目录</p>
              <p className="mt-1 text-xs text-slate-400">
                添加你的需求库、设计文档库或下载目录后，新增文档会自动进入工作台
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {watchFolders.map((folder) => (
                <div
                  key={folder.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/90 bg-white p-3.5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span
                        className={`h-2 w-2 shrink-0 rounded-full ${
                          folder.enabled ? 'bg-emerald-500' : 'bg-slate-300'
                        }`}
                      />
                      <span
                        className="truncate font-mono text-xs font-semibold text-slate-900"
                        title={folder.dirPath}
                      >
                        {folder.dirPath}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                      <span>{folder.recursive ? '包含子目录' : '仅当前目录'}</span>
                      <span>·</span>
                      <span>
                        上次扫描：
                        {folder.lastScanAt ? formatRelativeTime(folder.lastScanAt) : '尚未扫描'}
                      </span>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <select
                      aria-label="修改默认分类"
                      value={folder.defaultCategory}
                      onChange={(e) =>
                        void updateWatchFolder({
                          id: folder.id,
                          defaultCategory: e.target.value as DocumentCategory
                        })
                      }
                      className="h-7 rounded-lg border border-slate-200 bg-slate-50 px-2 text-[11px] text-slate-700 outline-none focus:border-indigo-400"
                    >
                      {CATEGORY_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>

                    {/* Toggle Switch */}
                    <button
                      type="button"
                      role="switch"
                      aria-checked={folder.enabled}
                      title={folder.enabled ? '暂停监听' : '启用监听'}
                      onClick={() =>
                        void updateWatchFolder({ id: folder.id, enabled: !folder.enabled })
                      }
                      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition ${
                        folder.enabled ? 'bg-indigo-600' : 'bg-slate-300'
                      }`}
                    >
                      <span
                        className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition ${
                          folder.enabled ? 'translate-x-4.5' : 'translate-x-1'
                        }`}
                      />
                    </button>

                    <button
                      type="button"
                      disabled={scanningId === folder.id}
                      onClick={() => void handleScanNow(folder.id)}
                      title="立即扫描新增文档"
                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 text-slate-500 transition hover:border-indigo-300 hover:text-indigo-600 disabled:opacity-50"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${scanningId === folder.id ? 'animate-spin' : ''}`}
                      />
                    </button>

                    <button
                      type="button"
                      onClick={() => void deleteWatchFolder(folder.id)}
                      title="移除监听目录"
                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
