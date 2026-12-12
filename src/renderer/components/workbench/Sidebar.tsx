import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Folder,
  FolderSync,
  Home,
  Layers,
  Pin,
  Plus,
  StickyNote,
  X
} from 'lucide-react';
import type { DocumentCategory } from '@shared/types';
import { useWorkbenchStore, type SidebarView } from '@renderer/stores/workbenchStore';
import { CATEGORY_OPTIONS, formatFolderName, TAG_COLOR_PALETTE } from './docMeta';

export function Sidebar() {
  const documents = useWorkbenchStore((s) => s.documents);
  const tags = useWorkbenchStore((s) => s.tags);
  const directories = useWorkbenchStore((s) => s.directories);
  const watchFolders = useWorkbenchStore((s) => s.watchFolders);
  const totalNotesCount = useWorkbenchStore((s) => s.totalNotesCount);
  const sidebarView = useWorkbenchStore((s) => s.sidebarView);
  const sidebarCollapsed = useWorkbenchStore((s) => s.sidebarCollapsed);
  const readingSidebarOpen = useWorkbenchStore((s) => s.readingSidebarOpen);
  const readerFocusMode = useWorkbenchStore((s) => s.readerFocusMode);
  const autoCollapseSidebarOnRead = useWorkbenchStore(
    (s) => s.settings.autoCollapseSidebarOnRead !== false
  );
  const activeTabId = useWorkbenchStore((s) => s.activeTabId);
  const filters = useWorkbenchStore((s) => s.filters);

  const setSidebarView = useWorkbenchStore((s) => s.setSidebarView);
  const setReadingSidebarOpen = useWorkbenchStore((s) => s.setReadingSidebarOpen);
  const setFilter = useWorkbenchStore((s) => s.setFilter);
  const createTag = useWorkbenchStore((s) => s.createTag);
  const deleteTag = useWorkbenchStore((s) => s.deleteTag);
  const setWatchModalOpen = useWorkbenchStore((s) => s.setWatchModalOpen);

  const [creatingTag, setCreatingTag] = useState(false);
  const [newTagName, setNewTagName] = useState('');
  const [newTagColor, setNewTagColor] = useState<string>(TAG_COLOR_PALETTE[0]);

  const counts = useMemo(() => {
    let all = 0;
    let pinned = 0;
    let done = 0;
    let archived = 0;
    let missing = 0;
    const categoryCounts: Record<DocumentCategory, number> = {
      tech: 0,
      requirement: 0,
      dev: 0,
      uncategorized: 0
    };

    for (const doc of documents) {
      if (doc.status !== 'archived') all += 1;
      if (doc.status === 'pinned') pinned += 1;
      if (doc.status === 'done') done += 1;
      if (doc.status === 'archived') archived += 1;
      if (doc.linkStatus !== 'ok') missing += 1;
      categoryCounts[doc.category] = (categoryCounts[doc.category] ?? 0) + 1;
    }

    return { all, pinned, done, archived, missing, categoryCounts };
  }, [documents]);

  const activeWatcherCount = watchFolders.filter((w) => w.enabled).length;

  const navItems: Array<{
    id: SidebarView;
    label: string;
    icon: typeof Home;
    count?: number;
    alert?: boolean;
  }> = [
    { id: 'home', label: '工作台主页', icon: Home },
    { id: 'all', label: '全部文档', icon: Layers, count: counts.all },
    { id: 'notes', label: '全部笔记', icon: StickyNote, count: totalNotesCount },
    { id: 'pinned', label: '常驻参考', icon: Pin, count: counts.pinned },
    { id: 'done', label: '已读', icon: CheckCircle2, count: counts.done },
    { id: 'archived', label: '已归档', icon: Archive, count: counts.archived },
    {
      id: 'missing',
      label: '失链与更新',
      icon: AlertTriangle,
      count: counts.missing,
      alert: counts.missing > 0
    }
  ];

  const handleCreateTag = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTagName.trim()) return;
    const created = await createTag(newTagName.trim(), newTagColor);
    if (created) {
      setNewTagName('');
      setCreatingTag(false);
    }
  };

  const isReading = activeTabId !== 'home';
  const isReadingDrawerMode = isReading && autoCollapseSidebarOnRead;

  // Reading mode with auto-collapse enabled: occupy 0px when closed
  if (isReadingDrawerMode && !readingSidebarOpen) {
    return null;
  }

  // Reading mode with persistent sidebar disabled in focus mode
  if (isReading && !autoCollapseSidebarOnRead && readerFocusMode) {
    return null;
  }

  if (!isReadingDrawerMode && sidebarCollapsed) {
    return (
      <aside className="flex w-14 shrink-0 flex-col items-center justify-between border-r border-slate-200/90 bg-white py-3 select-none">
        <div className="flex flex-col items-center gap-1.5">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTabId === 'home' && sidebarView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                title={item.count !== undefined ? `${item.label} (${item.count})` : item.label}
                onClick={() => setSidebarView(item.id)}
                className={`relative flex h-9 w-9 items-center justify-center rounded-xl transition ${
                  active
                    ? 'bg-indigo-50 text-indigo-600 ring-1 ring-indigo-200/80'
                    : 'text-slate-500 hover:bg-slate-100 hover:text-slate-800'
                }`}
              >
                <Icon className="h-4 w-4" />
                {item.alert && (
                  <span className="absolute top-1 right-1 h-2 w-2 rounded-full bg-orange-500 ring-2 ring-white" />
                )}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => setWatchModalOpen(true)}
          title={`目录监听管理 (${activeWatcherCount} 个启用)`}
          className="relative flex h-9 w-9 items-center justify-center rounded-xl text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
        >
          <FolderSync className="h-4 w-4" />
          {activeWatcherCount > 0 && (
            <span className="absolute right-1 bottom-1 h-2 w-2 rounded-full bg-emerald-500 ring-2 ring-white" />
          )}
        </button>
      </aside>
    );
  }

  const sidebarBody = (
    <>
      <div className="flex-1 space-y-5 overflow-y-auto px-3 py-3.5">
        {/* Primary Navigation */}
        <nav className="space-y-0.5">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTabId === 'home' && sidebarView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSidebarView(item.id)}
                className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-xs font-medium transition ${
                  active
                    ? 'bg-indigo-50/90 text-indigo-700'
                    : 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900'
                }`}
              >
                <span className="flex items-center gap-2.5 truncate">
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      item.alert
                        ? 'text-orange-500'
                        : active
                          ? 'text-indigo-600'
                          : 'text-slate-400'
                    }`}
                  />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.count !== undefined && item.count > 0 && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                      item.alert
                        ? 'bg-orange-100 text-orange-700'
                        : active
                          ? 'bg-indigo-100 text-indigo-700'
                          : 'bg-slate-100 text-slate-500'
                    }`}
                  >
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Categories */}
        <div>
          <div className="mb-1.5 flex items-center justify-between px-2.5">
            <span className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
              分类筛选
            </span>
            {filters.category !== 'all' && (
              <button
                type="button"
                onClick={() => setFilter({ category: 'all' })}
                className="text-[11px] text-indigo-600 hover:text-indigo-700"
              >
                重置
              </button>
            )}
          </div>
          <div className="space-y-0.5">
            {CATEGORY_OPTIONS.map((cat) => {
              const active = filters.category === cat.value;
              const count = counts.categoryCounts[cat.value] ?? 0;
              return (
                <button
                  key={cat.value}
                  type="button"
                  onClick={() => {
                    setFilter({ category: active ? 'all' : cat.value });
                    if (activeTabId !== 'home') {
                      setSidebarView(sidebarView);
                    }
                  }}
                  className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs transition ${
                    active
                      ? 'bg-slate-100 font-medium text-slate-900'
                      : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <span className={`h-2 w-2 rounded-full ${cat.dotClass}`} />
                    <span>{cat.label}</span>
                  </span>
                  <span className="text-[11px] text-slate-400">{count}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Custom Tags */}
        <div>
          <div className="mb-1.5 flex items-center justify-between px-2.5">
            <span className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
              自定义标签
            </span>
            <button
              type="button"
              onClick={() => setCreatingTag((v) => !v)}
              title="新建标签"
              className="inline-flex h-5 w-5 items-center justify-center rounded text-slate-400 transition hover:bg-slate-100 hover:text-indigo-600"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>

          {creatingTag && (
            <form
              onSubmit={(e) => void handleCreateTag(e)}
              className="mb-2 space-y-2 rounded-lg border border-slate-200 bg-slate-50/80 p-2"
            >
              <input
                type="text"
                value={newTagName}
                onChange={(e) => setNewTagName(e.target.value)}
                placeholder="输入标签名..."
                autoFocus
                className="w-full rounded-md border border-slate-200 bg-white px-2 py-1 text-xs text-slate-800 outline-none focus:border-indigo-400"
              />
              <div className="flex items-center justify-between gap-1">
                <div className="flex items-center gap-1">
                  {TAG_COLOR_PALETTE.map((color) => (
                    <button
                      key={color}
                      type="button"
                      onClick={() => setNewTagColor(color)}
                      style={{ backgroundColor: color }}
                      className={`h-3.5 w-3.5 rounded-full transition ${
                        newTagColor === color ? 'ring-2 ring-slate-700 ring-offset-1' : 'opacity-75 hover:opacity-100'
                      }`}
                    />
                  ))}
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setCreatingTag(false)}
                    className="rounded px-1.5 py-0.5 text-[11px] text-slate-500 hover:bg-slate-200/70"
                  >
                    取消
                  </button>
                  <button
                    type="submit"
                    className="rounded bg-indigo-600 px-2 py-0.5 text-[11px] font-medium text-white hover:bg-indigo-700"
                  >
                    创建
                  </button>
                </div>
              </div>
            </form>
          )}

          {tags.length === 0 ? (
            <p className="px-2.5 text-[11px] text-slate-400">暂无标签，点击 + 新建</p>
          ) : (
            <div className="flex flex-wrap gap-1.5 px-2">
              {tags.map((tag) => {
                const active = filters.tagId === tag.id;
                return (
                  <div
                    key={tag.id}
                    className={`group inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] transition ${
                      active
                        ? 'border-indigo-300 bg-indigo-50 font-medium text-indigo-700'
                        : 'border-slate-200/80 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setFilter({ tagId: active ? null : tag.id });
                        if (activeTabId !== 'home') {
                          setSidebarView(sidebarView);
                        }
                      }}
                      className="inline-flex items-center gap-1"
                    >
                      <span
                        className="h-1.5 w-1.5 rounded-full"
                        style={{ backgroundColor: tag.color || '#6366f1' }}
                      />
                      <span className="max-w-[110px] truncate">{tag.name}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void deleteTag(tag.id)}
                      title="删除标签"
                      className="hidden text-slate-400 hover:text-rose-500 group-hover:inline-flex"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Source Directories */}
        <div>
          <div className="mb-1.5 flex items-center justify-between px-2.5">
            <span className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
              来源项目目录
            </span>
            {filters.dirPath && (
              <button
                type="button"
                onClick={() => setFilter({ dirPath: null })}
                className="text-[11px] text-indigo-600 hover:text-indigo-700"
              >
                清除
              </button>
            )}
          </div>

          {directories.length === 0 ? (
            <p className="px-2.5 text-[11px] text-slate-400">拖入文档后将自动按目录聚合</p>
          ) : (
            <div className="space-y-0.5">
              {directories.slice(0, 12).map((dir) => {
                const active = filters.dirPath === dir.dirPath;
                return (
                  <button
                    key={dir.dirPath}
                    type="button"
                    title={dir.dirPath}
                    onClick={() => {
                      setFilter({ dirPath: active ? null : dir.dirPath });
                      if (activeTabId !== 'home') {
                        setSidebarView('all');
                      }
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition ${
                      active
                        ? 'bg-indigo-50/90 font-medium text-indigo-700'
                        : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <Folder className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                      <span className="truncate">{formatFolderName(dir.dirPath)}</span>
                    </span>
                    <span className="flex shrink-0 items-center gap-1 text-[10px]">
                      {dir.unreadCount > 0 && (
                        <span className="rounded bg-amber-100/90 px-1 py-0.2 font-medium text-amber-700">
                          {dir.unreadCount}
                        </span>
                      )}
                      <span className="text-slate-400">{dir.count}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Footer: Watch Folder Manager */}
      <div className="border-t border-slate-200/80 p-2.5">
        <button
          type="button"
          onClick={() => {
            if (isReadingDrawerMode) {
              setReadingSidebarOpen(false);
            }
            setWatchModalOpen(true);
          }}
          className="flex w-full items-center justify-between rounded-lg border border-slate-200/80 bg-slate-50/70 px-2.5 py-2 text-xs font-medium text-slate-700 transition hover:border-indigo-200 hover:bg-indigo-50/50 hover:text-indigo-700"
        >
          <span className="flex items-center gap-2">
            <FolderSync className="h-3.5 w-3.5 text-indigo-500" />
            <span>目录自动监听</span>
          </span>
          <span className="inline-flex items-center gap-1 rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-600 ring-1 ring-slate-200/80">
            {activeWatcherCount}/{watchFolders.length}
          </span>
        </button>
      </div>
    </>
  );

  if (isReadingDrawerMode) {
    return (
      <>
        <div
          onClick={() => setReadingSidebarOpen(false)}
          aria-hidden="true"
          className="absolute inset-0 z-40 bg-slate-900/25 backdrop-blur-[1px]"
        />
        <aside
          role="dialog"
          aria-label="侧边栏导航抽屉"
          className="absolute inset-y-0 left-0 z-50 flex w-60 flex-col border-r border-slate-200/90 bg-white shadow-2xl select-none"
        >
          <div className="flex h-9 shrink-0 items-center justify-between border-b border-slate-200/80 px-3">
            <span className="text-xs font-semibold text-slate-700">文档库与导航</span>
            <button
              type="button"
              onClick={() => setReadingSidebarOpen(false)}
              title="收起侧边栏 (Esc / Ctrl+B)"
              aria-label="收起侧边栏"
              className="inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          {sidebarBody}
        </aside>
      </>
    );
  }

  return (
    <aside className="flex w-60 shrink-0 flex-col border-r border-slate-200/90 bg-white select-none">
      {sidebarBody}
    </aside>
  );
}
