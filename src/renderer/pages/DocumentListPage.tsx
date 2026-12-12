import { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  LayoutGrid,
  List,
  Search,
  Wrench,
  X
} from 'lucide-react';
import {
  matchesWorkbenchFilters,
  useWorkbenchStore,
  type SidebarView
} from '@renderer/stores/workbenchStore';
import {
  ReadingHeroCard,
  UnreadQueueRow
} from '@renderer/components/workbench/DocumentCard';
import {
  CATEGORY_MAP,
  FILE_TYPE_META,
  formatFolderName
} from '@renderer/components/workbench/docMeta';

type ListSortBy = 'lastOpenedAt' | 'addedAt' | 'updatedAt' | 'title';

const VIEW_META: Record<
  Exclude<SidebarView, 'home' | 'notes'>,
  { title: string; subtitle: string }
> = {
  all: {
    title: '全部文档',
    subtitle: '浏览未归档的全部本地文档与图片（MD / HTML / PDF / TXT / PNG / BMP / SVG / JPG 等）'
  },
  pinned: {
    title: '常驻参考',
    subtitle: '高频查阅的规范文档、手册与参考资料'
  },
  done: {
    title: '已读归档库',
    subtitle: '已完成阅读的文档，可随时回溯或重读'
  },
  archived: {
    title: '已归档文档',
    subtitle: '暂不活跃的历史资料，可随时恢复到待读'
  },
  missing: {
    title: '失链与源文件更新',
    subtitle: '集中处理磁盘路径失效或源文件发生变更的文档'
  }
};

export function DocumentListPage() {
  const documents = useWorkbenchStore((s) => s.documents);
  const tags = useWorkbenchStore((s) => s.tags);
  const sidebarView = useWorkbenchStore((s) => s.sidebarView);
  const filters = useWorkbenchStore((s) => s.filters);
  const healthChecking = useWorkbenchStore((s) => s.healthChecking);
  const setFilter = useWorkbenchStore((s) => s.setFilter);
  const resetFilters = useWorkbenchStore((s) => s.resetFilters);
  const runHealthCheck = useWorkbenchStore((s) => s.runHealthCheck);
  const openHealthModal = useWorkbenchStore((s) => s.openHealthModal);

  const [viewMode, setViewMode] = useState<'list' | 'grid'>('list');
  const [sortBy, setSortBy] = useState<ListSortBy>('lastOpenedAt');

  const currentView: Exclude<SidebarView, 'home' | 'notes'> =
    sidebarView === 'home' || sidebarView === 'notes' ? 'all' : sidebarView;
  const meta = VIEW_META[currentView];

  const scopedDocs = useMemo(() => {
    const base = documents.filter((doc) => {
      switch (currentView) {
        case 'all':
          return doc.status !== 'archived';
        case 'pinned':
          return doc.status === 'pinned';
        case 'done':
          return doc.status === 'done';
        case 'archived':
          return doc.status === 'archived';
        case 'missing':
          return doc.linkStatus !== 'ok';
      }
    });

    const filtered = base.filter((doc) => matchesWorkbenchFilters(doc, filters));

    return [...filtered].sort((a, b) => {
      if (sortBy === 'title') return a.title.localeCompare(b.title, 'zh-CN');
      if (sortBy === 'addedAt') return b.addedAt - a.addedAt;
      if (sortBy === 'updatedAt') return b.updatedAt - a.updatedAt;
      return (b.lastOpenedAt ?? b.addedAt) - (a.lastOpenedAt ?? a.addedAt);
    });
  }, [documents, currentView, filters, sortBy]);

  const activeTag = tags.find((t) => t.id === filters.tagId);
  const hasActiveFilters =
    filters.category !== 'all' ||
    filters.fileType !== 'all' ||
    Boolean(filters.tagId) ||
    Boolean(filters.dirPath) ||
    Boolean(filters.query.trim());

  return (
    <div className="h-full overflow-y-auto bg-[#f8fafc]">
      <div className="mx-auto max-w-6xl space-y-4 px-5 py-5 sm:px-7">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-lg font-semibold text-slate-900">{meta.title}</h1>
              <span className="rounded-full bg-slate-200/80 px-2 py-0.5 text-xs font-semibold text-slate-700">
                {scopedDocs.length}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-slate-500">{meta.subtitle}</p>
          </div>

          {currentView === 'missing' && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={healthChecking}
                onClick={() => void runHealthCheck()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
              >
                <Activity className="h-3.5 w-3.5 text-indigo-500" />
                重新巡检
              </button>
              <button
                type="button"
                onClick={() => openHealthModal()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-orange-600 px-3 py-1.5 text-xs font-medium text-white shadow-xs hover:bg-orange-700"
              >
                <Wrench className="h-3.5 w-3.5" />
                打开修复向导
              </button>
            </div>
          )}
        </div>

        {/* Local Search & Controls Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-slate-200/80 bg-white p-3 shadow-2xs">
          <div className="flex min-w-[220px] flex-1 items-center gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-1.5 focus-within:border-indigo-400 focus-within:bg-white">
            <Search className="h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={filters.query}
              onChange={(e) => setFilter({ query: e.target.value })}
              placeholder="在当前列表快速过滤标题、路径、摘要或标签..."
              className="w-full bg-transparent text-xs text-slate-800 outline-none placeholder:text-slate-400"
            />
            {filters.query && (
              <button
                type="button"
                onClick={() => setFilter({ query: '' })}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <select
              aria-label="排序方式"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as ListSortBy)}
              className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-600 outline-none focus:border-indigo-400"
            >
              <option value="lastOpenedAt">最近阅读</option>
              <option value="addedAt">最新添加</option>
              <option value="updatedAt">最近更新</option>
              <option value="title">按标题 A-Z</option>
            </select>

            <div className="flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5">
              <button
                type="button"
                onClick={() => setViewMode('list')}
                title="列表视图"
                className={`inline-flex h-7 w-7 items-center justify-center rounded-md transition ${
                  viewMode === 'list'
                    ? 'bg-white text-indigo-600 shadow-2xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <List className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                title="卡片视图"
                className={`inline-flex h-7 w-7 items-center justify-center rounded-md transition ${
                  viewMode === 'grid'
                    ? 'bg-white text-indigo-600 shadow-2xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <LayoutGrid className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* Active Filters */}
        {hasActiveFilters && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-slate-400">已启用筛选：</span>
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
              className="text-indigo-600 hover:underline"
            >
              清除全部
            </button>
          </div>
        )}

        {/* Documents Content */}
        {scopedDocs.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-white py-16 text-center">
            {currentView === 'missing' ? (
              <>
                <AlertTriangle className="mb-3 h-8 w-8 text-emerald-500" />
                <p className="text-sm font-medium text-slate-700">暂无失链或未处理的变更文档</p>
                <p className="mt-1 text-xs text-slate-400">所有本地文档路径均健康可用</p>
              </>
            ) : (
              <>
                <p className="text-sm font-medium text-slate-700">当前视图暂无符合条件的文档</p>
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="mt-3 rounded-lg bg-indigo-50 px-3 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-100"
                  >
                    清除筛选条件
                  </button>
                )}
              </>
            )}
          </div>
        ) : viewMode === 'grid' ? (
          <div className="grid grid-cols-1 gap-3.5 pb-6 md:grid-cols-2 xl:grid-cols-3">
            {scopedDocs.map((doc) => (
              <ReadingHeroCard key={doc.id} doc={doc} showStatusBadge />
            ))}
          </div>
        ) : (
          <div className="space-y-2 pb-6">
            {scopedDocs.map((doc) => (
              <UnreadQueueRow key={doc.id} doc={doc} showStatusBadge />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
