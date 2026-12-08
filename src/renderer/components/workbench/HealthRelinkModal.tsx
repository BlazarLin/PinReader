import { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  FileSearch,
  FolderSearch,
  FolderSync,
  Loader2,
  RefreshCw,
  Wrench,
  X
} from 'lucide-react';
import { useWorkbenchStore } from '@renderer/stores/workbenchStore';
import { FILE_TYPE_META, formatRelativeTime } from './docMeta';

export function HealthRelinkModal() {
  const open = useWorkbenchStore((s) => s.healthModalOpen);
  const focusDocId = useWorkbenchStore((s) => s.healthModalFocusDocId);
  const documents = useWorkbenchStore((s) => s.documents);
  const healthReport = useWorkbenchStore((s) => s.healthReport);
  const healthChecking = useWorkbenchStore((s) => s.healthChecking);

  const closeHealthModal = useWorkbenchStore((s) => s.closeHealthModal);
  const runHealthCheck = useWorkbenchStore((s) => s.runHealthCheck);
  const relocateOne = useWorkbenchStore((s) => s.relocateOne);
  const relocateDir = useWorkbenchStore((s) => s.relocateDir);
  const autoFindMissing = useWorkbenchStore((s) => s.autoFindMissing);
  const acknowledgeModified = useWorkbenchStore((s) => s.acknowledgeModified);
  const openDocument = useWorkbenchStore((s) => s.openDocument);

  const [busyKey, setBusyKey] = useState<string | null>(null);

  const missingDocs = useMemo(() => {
    const list = documents.filter((doc) => doc.linkStatus === 'missing');
    if (focusDocId) {
      return [...list].sort((a, b) => (a.id === focusDocId ? -1 : b.id === focusDocId ? 1 : 0));
    }
    return list;
  }, [documents, focusDocId]);

  const modifiedDocs = useMemo(
    () => documents.filter((doc) => doc.linkStatus === 'modified'),
    [documents]
  );

  const missingByDir = useMemo(() => {
    const counts = new Map<string, number>();
    for (const doc of missingDocs) {
      counts.set(doc.dirPath, (counts.get(doc.dirPath) ?? 0) + 1);
    }
    return counts;
  }, [missingDocs]);

  if (!open) return null;

  const runAction = async (key: string, fn: () => Promise<unknown>) => {
    setBusyKey(key);
    try {
      await fn();
    } finally {
      setBusyKey(null);
    }
  };

  const handleMarkAllModifiedUnread = async () => {
    await runAction('mark-all-modified', async () => {
      for (const doc of modifiedDocs) {
        await acknowledgeModified(doc.id, true);
      }
    });
  };

  return (
    <div
      onClick={closeHealthModal}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4 backdrop-blur-[2px]"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="wb-modal-enter flex max-h-[86vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200/80 px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-orange-50 text-orange-600">
              <Wrench className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">失链与源文件变更修复</h2>
              <p className="mt-0.5 text-xs text-slate-500">
                当前 {missingDocs.length} 篇已失链 · {modifiedDocs.length} 篇源文件已更新
                {healthReport && ` · 上次巡检 ${formatRelativeTime(healthReport.checkedAt)}`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={healthChecking}
              onClick={() => void runHealthCheck()}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              {healthChecking ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-600" />
              ) : (
                <Activity className="h-3.5 w-3.5 text-indigo-500" />
              )}
              全库重新巡检
            </button>
            <button
              type="button"
              onClick={closeHealthModal}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-6 overflow-y-auto px-5 py-4">
          {missingDocs.length === 0 && modifiedDocs.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-14 text-center">
              <CheckCircle2 className="mb-3 h-10 w-10 text-emerald-500" />
              <h3 className="text-sm font-semibold text-slate-900">全部文档链接健康</h3>
              <p className="mt-1 text-xs text-slate-500">
                所有文档均位于磁盘原路径且内容指纹与上次同步一致。
              </p>
            </div>
          ) : (
            <>
              {/* Section 1: Missing Links */}
              <section className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="h-4 w-4 text-rose-500" />
                    <h3 className="text-sm font-semibold text-slate-900">
                      已失链文档 ({missingDocs.length})
                    </h3>
                  </div>

                  {missingDocs.length > 0 && (
                    <button
                      type="button"
                      disabled={busyKey !== null}
                      onClick={() =>
                        void runAction('auto-find-all', () =>
                          autoFindMissing(missingDocs.map((d) => d.id))
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white shadow-xs transition hover:bg-indigo-700 disabled:opacity-50"
                    >
                      {busyKey === 'auto-find-all' ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <FolderSearch className="h-3.5 w-3.5" />
                      )}
                      指定根目录指纹自动找回
                    </button>
                  )}
                </div>

                {missingDocs.length === 0 ? (
                  <div className="rounded-xl border border-slate-200/70 bg-slate-50/70 px-4 py-3 text-xs text-slate-500">
                    无失链文档
                  </div>
                ) : (
                  <div className="space-y-2">
                    {missingDocs.map((doc) => {
                      const sameDirCount = missingByDir.get(doc.dirPath) ?? 1;
                      const fileMeta = FILE_TYPE_META[doc.fileType];
                      const isFocused = focusDocId === doc.id;
                      return (
                        <div
                          key={doc.id}
                          className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3 ${
                            isFocused
                              ? 'border-rose-300 bg-rose-50/40 ring-1 ring-rose-200'
                              : 'border-slate-200/90 bg-white'
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span
                                className={`rounded border px-1.5 py-0.2 text-[10px] font-bold ${fileMeta.badgeClass}`}
                              >
                                {fileMeta.short}
                              </span>
                              <span className="truncate text-xs font-semibold text-slate-900">
                                {doc.title}
                              </span>
                            </div>
                            <p
                              className="mt-1 truncate font-mono text-[11px] text-rose-600/80"
                              title={doc.filePath}
                            >
                              原路径：{doc.filePath}
                            </p>
                          </div>

                          <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              disabled={busyKey !== null}
                              onClick={() =>
                                void runAction(`relocate-${doc.id}`, () => relocateOne(doc.id))
                              }
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:border-indigo-300 hover:text-indigo-700 disabled:opacity-50"
                            >
                              {busyKey === `relocate-${doc.id}` ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                <FileSearch className="h-3 w-3" />
                              )}
                              单文件重定位
                            </button>

                            <button
                              type="button"
                              disabled={busyKey !== null}
                              onClick={() =>
                                void runAction(`relocate-dir-${doc.dirPath}`, () =>
                                  relocateDir(doc.dirPath)
                                )
                              }
                              title={`将 ${doc.dirPath} 下共 ${sameDirCount} 篇失链文档批量迁移到新目录`}
                              className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50/70 px-2.5 py-1 text-xs font-medium text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
                            >
                              <FolderSync className="h-3 w-3" />
                              同目录批量重定位{sameDirCount > 1 ? ` (${sameDirCount})` : ''}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* Section 2: Modified Source Files */}
              <section className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <RefreshCw className="h-4 w-4 text-orange-500" />
                    <h3 className="text-sm font-semibold text-slate-900">
                      源文件已更新 ({modifiedDocs.length})
                    </h3>
                  </div>

                  {modifiedDocs.length > 0 && (
                    <button
                      type="button"
                      disabled={busyKey !== null}
                      onClick={() => void handleMarkAllModifiedUnread()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-orange-500 px-3 py-1.5 text-xs font-medium text-white shadow-xs transition hover:bg-orange-600 disabled:opacity-50"
                    >
                      {busyKey === 'mark-all-modified' ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="h-3.5 w-3.5" />
                      )}
                      一键全部重标为待读
                    </button>
                  )}
                </div>

                {modifiedDocs.length === 0 ? (
                  <div className="rounded-xl border border-slate-200/70 bg-slate-50/70 px-4 py-3 text-xs text-slate-500">
                    无检测到内容更新的文档
                  </div>
                ) : (
                  <div className="space-y-2">
                    {modifiedDocs.map((doc) => {
                      const fileMeta = FILE_TYPE_META[doc.fileType];
                      return (
                        <div
                          key={doc.id}
                          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-orange-200/80 bg-orange-50/25 p-3"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span
                                className={`rounded border px-1.5 py-0.2 text-[10px] font-bold ${fileMeta.badgeClass}`}
                              >
                                {fileMeta.short}
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  closeHealthModal();
                                  openDocument(doc.id);
                                }}
                                className="truncate text-left text-xs font-semibold text-slate-900 hover:text-indigo-700 hover:underline"
                              >
                                {doc.title}
                              </button>
                            </div>
                            <p className="mt-1 truncate text-[11px] text-slate-500">
                              {doc.filePath}
                            </p>
                          </div>

                          <div className="flex shrink-0 items-center gap-1.5">
                            <button
                              type="button"
                              disabled={busyKey !== null}
                              onClick={() =>
                                void runAction(`ack-unread-${doc.id}`, () =>
                                  acknowledgeModified(doc.id, true)
                                )
                              }
                              className="rounded-lg bg-orange-500 px-2.5 py-1 text-xs font-medium text-white hover:bg-orange-600 disabled:opacity-50"
                            >
                              重标为待读
                            </button>
                            <button
                              type="button"
                              disabled={busyKey !== null}
                              onClick={() =>
                                void runAction(`ack-ok-${doc.id}`, () =>
                                  acknowledgeModified(doc.id, false)
                                )
                              }
                              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-50"
                            >
                              忽略变更
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
