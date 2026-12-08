import {
  Activity,
  BookOpen,
  FilePlus2,
  FolderPlus,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings,
  Loader2
} from 'lucide-react';
import type { DocumentFileType } from '@shared/types';
import { useWorkbenchStore } from '@renderer/stores/workbenchStore';

const FILE_TYPE_FILTERS: Array<{ value: DocumentFileType | 'all'; label: string }> = [
  { value: 'all', label: '全部' },
  { value: 'md', label: 'MD' },
  { value: 'html', label: 'HTML' },
  { value: 'pdf', label: 'PDF' },
  { value: 'txt', label: 'TXT' }
];

export function TopBar() {
  const sidebarCollapsed = useWorkbenchStore((s) => s.sidebarCollapsed);
  const toggleSidebar = useWorkbenchStore((s) => s.toggleSidebar);
  const fileType = useWorkbenchStore((s) => s.filters.fileType);
  const setFilter = useWorkbenchStore((s) => s.setFilter);
  const documents = useWorkbenchStore((s) => s.documents);
  const healthChecking = useWorkbenchStore((s) => s.healthChecking);
  const runHealthCheck = useWorkbenchStore((s) => s.runHealthCheck);
  const openHealthModal = useWorkbenchStore((s) => s.openHealthModal);
  const setSearchModalOpen = useWorkbenchStore((s) => s.setSearchModalOpen);
  const setSettingsModalOpen = useWorkbenchStore((s) => s.setSettingsModalOpen);
  const pickAndIngestFiles = useWorkbenchStore((s) => s.pickAndIngestFiles);
  const pickAndScanFolder = useWorkbenchStore((s) => s.pickAndScanFolder);
  const activeTabId = useWorkbenchStore((s) => s.activeTabId);
  const activateTab = useWorkbenchStore((s) => s.activateTab);

  const issueCount = documents.filter((doc) => doc.linkStatus !== 'ok').length;

  const handleHealthClick = () => {
    if (issueCount > 0) {
      openHealthModal();
    } else {
      void runHealthCheck();
    }
  };

  return (
    <header className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-slate-200/90 bg-white px-3 select-none">
      {/* Left: Sidebar toggle + Brand */}
      <div className="flex min-w-0 items-center gap-2">
        <button
          type="button"
          onClick={toggleSidebar}
          title={sidebarCollapsed ? '展开侧边栏' : '折叠侧边栏'}
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
        >
          {sidebarCollapsed ? (
            <PanelLeftOpen className="h-4 w-4" />
          ) : (
            <PanelLeftClose className="h-4 w-4" />
          )}
        </button>

        <button
          type="button"
          onClick={() => activateTab('home')}
          className="flex items-center gap-2 rounded-lg px-1.5 py-1 text-left transition hover:bg-slate-50"
          title="返回工作台主页 (Ctrl+1)"
        >
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-600 text-white shadow-xs">
            <BookOpen className="h-4 w-4" />
          </span>
          <div className="hidden leading-tight sm:block">
            <div className="text-sm font-semibold tracking-tight text-slate-900">DocWorkbench</div>
          </div>
        </button>

        {/* Format quick filter pills */}
        <div className="ml-2 hidden items-center rounded-lg border border-slate-200/80 bg-slate-50/90 p-0.5 lg:flex">
          {FILE_TYPE_FILTERS.map((item) => {
            const active = fileType === item.value;
            return (
              <button
                key={item.value}
                type="button"
                onClick={() => {
                  setFilter({ fileType: item.value });
                  if (activeTabId !== 'home') {
                    activateTab('home');
                  }
                }}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                  active
                    ? 'bg-white text-indigo-700 shadow-xs ring-1 ring-slate-200/80'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Center: Global Search Trigger */}
      <button
        type="button"
        onClick={() => setSearchModalOpen(true)}
        className="group flex h-8 w-full max-w-md items-center justify-between gap-2 rounded-lg border border-slate-200/90 bg-slate-50/80 px-3 text-xs text-slate-500 transition hover:border-indigo-300 hover:bg-white hover:text-slate-700"
      >
        <span className="flex min-w-0 items-center gap-2 truncate">
          <Search className="h-3.5 w-3.5 shrink-0 text-slate-400 group-hover:text-indigo-500" />
          <span className="truncate">全局检索标题、路径、标签、正文或笔记...</span>
        </span>
        <kbd className="hidden shrink-0 rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px] font-medium text-slate-400 shadow-2xs sm:inline-block">
          Ctrl K
        </kbd>
      </button>

      {/* Right: Actions */}
      <div className="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          onClick={handleHealthClick}
          disabled={healthChecking}
          title={issueCount > 0 ? `发现 ${issueCount} 篇失链或变更文档，点击修复` : '执行全库失链与更新巡检'}
          className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition ${
            issueCount > 0
              ? 'border-orange-200 bg-orange-50 text-orange-700 hover:bg-orange-100'
              : 'border-slate-200/80 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900'
          }`}
        >
          {healthChecking ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-600" />
          ) : (
            <Activity className="h-3.5 w-3.5" />
          )}
          <span className="hidden md:inline">失链巡检</span>
          {issueCount > 0 && (
            <span className="rounded-full bg-orange-600 px-1.5 py-0.2 text-[10px] font-semibold text-white">
              {issueCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => void pickAndIngestFiles()}
          title="选择本地文档添加到待读队列"
          className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-indigo-600 px-2.5 text-xs font-medium text-white shadow-xs transition hover:bg-indigo-700"
        >
          <FilePlus2 className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">添加文件</span>
        </button>

        <button
          type="button"
          onClick={() => void pickAndScanFolder()}
          title="扫描并批量导入本地文件夹"
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200/90 bg-white px-2.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 hover:text-slate-900"
        >
          <FolderPlus className="h-3.5 w-3.5 text-slate-500" />
          <span className="hidden xl:inline">导入文件夹</span>
        </button>

        <button
          type="button"
          onClick={() => setSettingsModalOpen(true)}
          title="工作台设置与 AI 配置"
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-transparent text-slate-500 transition hover:border-slate-200/80 hover:bg-slate-50 hover:text-slate-800"
        >
          <Settings className="h-4 w-4" />
        </button>
      </div>
    </header>
  );
}
