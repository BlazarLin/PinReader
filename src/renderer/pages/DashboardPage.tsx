import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Clock,
  FilePlus2,
  FolderPlus,
  Inbox,
  Pin,
  Sparkles,
  X
} from 'lucide-react';
import type { DocumentCategory } from '@shared/types';
import {
  matchesWorkbenchFilters,
  useWorkbenchStore
} from '@renderer/stores/workbenchStore';
import {
  PinnedCompactCard,
  ReadingHeroCard,
  UnreadQueueRow
} from '@renderer/components/workbench/DocumentCard';
import {
  CATEGORY_MAP,
  CATEGORY_OPTIONS,
  FILE_TYPE_META,
  formatFolderName
} from '@renderer/components/workbench/docMeta';

type UnreadSortBy = 'addedAt' | 'title' | 'fileType';

export function DashboardPage() {
  const documents = useWorkbenchStore((s) => s.documents);
  const tags = useWorkbenchStore((s) => s.tags);
  const filters = useWorkbenchStore((s) => s.filters);
  const loading = useWorkbenchStore((s) => s.loading);
  const setFilter = useWorkbenchStore((s) => s.setFilter);
  const resetFilters = useWorkbenchStore((s) => s.resetFilters);
  const setSidebarView = useWorkbenchStore((s) => s.setSidebarView);
  const openHealthModal = useWorkbenchStore((s) => s.openHealthModal);
  const pickAndIngestFiles = useWorkbenchStore((s) => s.pickAndIngestFiles);
  const pickAndScanFolder = useWorkbenchStore((s) => s.pickAndScanFolder);

  const [unreadCategoryTab, setUnreadCategoryTab] = useState<DocumentCategory | 'all'>('all');
  const [unreadSort, setUnreadSort] = useState<UnreadSortBy>('addedAt');

  const hasActiveFilters =
    filters.category !== 'all' ||
    filters.fileType !== 'all' ||
    Boolean(filters.tagId) ||
    Boolean(filters.dirPath) ||
    Boolean(filters.query.trim());

  const stats = useMemo(() => {
    let reading = 0;
    let unread = 0;
    let done = 0;
    let pinned = 0;
    let missing = 0;
    let modified = 0;

    for (const doc of documents) {
      if (doc.status === 'reading') reading += 1;
      if (doc.status === 'unread') unread += 1;
      if (doc.status === 'done') done += 1;
      if (doc.status === 'pinned') pinned += 1;
      if (doc.linkStatus === 'missing') missing += 1;
      if (doc.linkStatus === 'modified') modified += 1;
    }

    return { reading, unread, done, pinned, missing, modified };
  }, [documents]);

  const filteredDocs = useMemo(
    () => documents.filter((doc) => matchesWorkbenchFilters(doc, filters)),
    [documents, filters]
  );

  const readingDocs = useMemo(
    () =>
      filteredDocs
        .filter((doc) => doc.status === 'reading')
        .sort((a, b) => (b.lastOpenedAt ?? b.updatedAt) - (a.lastOpenedAt ?? a.updatedAt)),
    [filteredDocs]
  );

  const allUnreadDocs = useMemo(
    () => filteredDocs.filter((doc) => doc.status === 'unread'),
    [filteredDocs]
  );

  const unreadDocs = useMemo(() => {
    const scoped =
      unreadCategoryTab === 'all'
        ? allUnreadDocs
        : allUnreadDocs.filter((doc) => doc.category === unreadCategoryTab);

    return [...scoped].sort((a, b) => {
      if (unreadSort === 'title') return a.title.localeCompare(b.title, 'zh-CN');
      if (unreadSort === 'fileType') return a.fileType.localeCompare(b.fileType);
      return b.addedAt - a.addedAt;
    });
  }, [allUnreadDocs, unreadCategoryTab, unreadSort]);

  const pinnedDocs = useMemo(
    () =>
      filteredDocs
        .filter((doc) => doc.status === 'pinned')
        .sort((a, b) => (b.lastOpenedAt ?? b.updatedAt) - (a.lastOpenedAt ?? a.updatedAt)),
    [filteredDocs]
  );

  const activeTag = tags.find((t) => t.id === filters.tagId);

  if (loading && documents.length === 0) {
    return (
      <div className="flex h-full items-center justify-center bg-[#f8fafc] text-sm text-slate-500">
        正在加载 PinReader 文档工作台...
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto bg-[#f8fafc]">
      <div className="mx-auto max-w-6xl space-y-6 px-5 py-5 sm:px-7">
        {/* Top Light Stats Strip */}
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white px-4 py-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs">
            <div className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-indigo-500" />
              <span className="text-slate-500">阅读中</span>
              <span className="font-semibold text-slate-900">{stats.reading}</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-amber-500" />
              <span className="text-slate-500">待读</span>
              <span className="font-semibold text-slate-900">{stats.unread}</span>
            </div>
            <button
              type="button"
              onClick={() => setSidebarView('done')}
              className="flex items-center gap-2 transition hover:text-emerald-700"
            >
              <span className="h-2 w-2 rounded-full bg-emerald-500" />
              <span className="text-slate-500">已读</span>
              <span className="font-semibold text-slate-900">{stats.done}</span>
            </button>
            <button
              type="button"
              onClick={() => setSidebarView('pinned')}
              className="flex items-center gap-2 transition hover:text-purple-700"
            >
              <span className="h-2 w-2 rounded-full bg-purple-500" />
              <span className="text-slate-500">常驻</span>
              <span className="font-semibold text-slate-900">{stats.pinned}</span>
            </button>
          </div>

          {stats.missing > 0 || stats.modified > 0 ? (
            <button
              type="button"
              onClick={() => openHealthModal()}
              className="inline-flex items-center gap-2 rounded-xl border border-orange-200 bg-orange-50/90 px-3 py-1.5 text-xs font-medium text-orange-800 transition hover:bg-orange-100"
            >
              <AlertTriangle className="h-3.5 w-3.5 text-orange-600" />
              <span>
                {stats.missing > 0 ? `${stats.missing} 篇失链` : ''}
                {stats.missing > 0 && stats.modified > 0 ? ' · ' : ''}
                {stats.modified > 0 ? `${stats.modified} 篇源文件已更新` : ''}
              </span>
              <ArrowRight className="h-3 w-3" />
            </button>
          ) : (
            <span className="text-[11px] text-slate-400">
              拖入任意本地 MD / HTML / PDF / TXT / 图片（PNG/BMP/SVG/JPG 等）或文件夹即可快速入库
            </span>
          )}
        </section>

        {/* Active Filter Pills Strip */}
        {hasActiveFilters && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-slate-400">当前筛选：</span>
            {filters.category !== 'all' && (
              <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-slate-700">
                分类：{CATEGORY_MAP[filters.category].label}
                <button
                  type="button"
                  onClick={() => setFilter({ category: 'all' })}
                  className="text-slate-400 hover:text-slate-700"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            )}
            {filters.fileType !== 'all' && (
              <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-slate-700">
                格式：{FILE_TYPE_META[filters.fileType].label}
                <button
                  type="button"
                  onClick={() => setFilter({ fileType: 'all' })}
                  className="text-slate-400 hover:text-slate-700"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            )}
            {activeTag && (
              <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-slate-700">
                标签：{activeTag.name}
                <button
                  type="button"
                  onClick={() => setFilter({ tagId: null })}
                  className="text-slate-400 hover:text-slate-700"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            )}
            {filters.dirPath && (
              <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-slate-700">
                目录：{formatFolderName(filters.dirPath)}
                <button
                  type="button"
                  onClick={() => setFilter({ dirPath: null })}
                  className="text-slate-400 hover:text-slate-700"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            )}
            <button
              type="button"
              onClick={resetFilters}
              className="text-indigo-600 hover:text-indigo-700 hover:underline"
            >
              清除全部
            </button>
          </div>
        )}

        {/* Empty Workspace Onboarding when Library is Completely Empty */}
        {documents.length === 0 ? (
          <section className="flex flex-col items-center justify-center rounded-3xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center shadow-2xs">
            <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600">
              <Sparkles className="h-7 w-7" />
            </div>
            <h2 className="text-lg font-semibold text-slate-900">欢迎使用 PinReader 文档工作台</h2>
            <p className="mt-2 max-w-md text-sm leading-relaxed text-slate-500">
              将散落在磁盘各处的 MD / HTML / PDF / TXT 文档与图片（PNG/BMP/SVG/JPG 等）直接拖入窗口，
              随时清晰区分「正在阅读」与「待读队列」，自动保存断点进度。
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => void pickAndIngestFiles()}
                className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white shadow-sm transition hover:bg-indigo-700"
              >
                <FilePlus2 className="h-4 w-4" />
                添加本地文档
              </button>
              <button
                type="button"
                onClick={() => void pickAndScanFolder()}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
              >
                <FolderPlus className="h-4 w-4 text-slate-500" />
                批量导入文件夹
              </button>
            </div>
          </section>
        ) : (
          <>
            {/* UPPER SECTION: Continue Reading */}
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-100/90 text-indigo-600">
                    <BookOpen className="h-4 w-4" />
                  </div>
                  <div>
                    <h2 className="text-sm font-semibold text-slate-900">
                      正在阅读
                      <span className="ml-2 rounded-full bg-indigo-50 px-2 py-0.5 text-xs font-semibold text-indigo-700">
                        {readingDocs.length}
                      </span>
                    </h2>
                  </div>
                </div>
                {readingDocs.length > 0 && (
                  <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                    <Clock className="h-3 w-3" />
                    按最近打开时间排序 · 点击卡片直接续读
                  </span>
                )}
              </div>

              {readingDocs.length === 0 ? (
                <div className="flex items-center justify-between rounded-2xl border border-dashed border-indigo-200/80 bg-white/80 px-5 py-6">
                  <div>
                    <p className="text-sm font-medium text-slate-700">
                      {hasActiveFilters ? '当前筛选下暂无正在阅读的文档' : '当前没有正在阅读的文档'}
                    </p>
                    <p className="mt-1 text-xs text-slate-400">
                      从下方「待读队列」打开任意文档，阅读后将自动归入此处并记录阅读进度
                    </p>
                  </div>
                  {hasActiveFilters && (
                    <button
                      type="button"
                      onClick={resetFilters}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
                    >
                      重置筛选
                    </button>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-3">
                  {readingDocs.map((doc) => (
                    <ReadingHeroCard key={doc.id} doc={doc} />
                  ))}
                </div>
              )}
            </section>

            {/* MIDDLE SECTION: Unread Queue */}
            <section className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-amber-100/90 text-amber-700">
                    <Inbox className="h-4 w-4" />
                  </div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    待读队列
                    <span className="ml-2 rounded-full bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-700">
                      {allUnreadDocs.length}
                    </span>
                  </h2>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {/* Inline category quick tabs */}
                  <div className="flex items-center rounded-lg border border-slate-200/80 bg-white p-0.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setUnreadCategoryTab('all')}
                      className={`rounded-md px-2 py-1 font-medium transition ${
                        unreadCategoryTab === 'all'
                          ? 'bg-slate-900 text-white'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      全部
                    </button>
                    {CATEGORY_OPTIONS.map((cat) => (
                      <button
                        key={cat.value}
                        type="button"
                        onClick={() => setUnreadCategoryTab(cat.value)}
                        className={`rounded-md px-2 py-1 font-medium transition ${
                          unreadCategoryTab === cat.value
                            ? 'bg-slate-900 text-white'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {cat.label}
                      </button>
                    ))}
                  </div>

                  {/* Sort selector */}
                  <select
                    aria-label="待读排序"
                    value={unreadSort}
                    onChange={(e) => setUnreadSort(e.target.value as UnreadSortBy)}
                    className="h-7 rounded-lg border border-slate-200/90 bg-white px-2 text-xs text-slate-600 outline-none focus:border-indigo-400"
                  >
                    <option value="addedAt">按最新添加</option>
                    <option value="title">按标题排序</option>
                    <option value="fileType">按文件格式</option>
                  </select>
                </div>
              </div>

              {unreadDocs.length === 0 ? (
                <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-white/75 px-5 py-8 text-center">
                  <p className="text-xs font-medium text-slate-600">
                    {unreadCategoryTab !== 'all'
                      ? `「${CATEGORY_MAP[unreadCategoryTab].label}」分类下暂无待读文档`
                      : '待读队列已清空 🎉'}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-400">
                    直接将新文档拖入窗口，或点击右上角「添加文件」加入待读队列
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  {unreadDocs.map((doc) => (
                    <UnreadQueueRow key={doc.id} doc={doc} />
                  ))}
                </div>
              )}
            </section>

            {/* BOTTOM COMPACT SECTION: Pinned References */}
            <section className="space-y-3 pb-6">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-purple-100/90 text-purple-700">
                    <Pin className="h-4 w-4" />
                  </div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    常驻参考
                    <span className="ml-2 rounded-full bg-purple-50 px-2 py-0.5 text-xs font-semibold text-purple-700">
                      {pinnedDocs.length}
                    </span>
                  </h2>
                </div>
                {pinnedDocs.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSidebarView('pinned')}
                    className="text-xs font-medium text-purple-600 hover:text-purple-700"
                  >
                    查看全部
                  </button>
                )}
              </div>

              {pinnedDocs.length === 0 ? (
                <div className="rounded-2xl border border-slate-200/70 bg-white/70 px-4 py-4 text-xs text-slate-400">
                  将高频查阅的架构规范、接口文档或速查手册「置顶为常驻参考」，方便随时一键查阅或分屏对照。
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                  {pinnedDocs.map((doc) => (
                    <PinnedCompactCard key={doc.id} doc={doc} />
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </div>
    </div>
  );
}
