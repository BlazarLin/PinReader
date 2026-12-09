import { AlertTriangle, Columns2, Home, PanelLeft, Search, Settings, X } from 'lucide-react';
import { useWorkbenchStore } from '@renderer/stores/workbenchStore';
import { FILE_TYPE_META } from './docMeta';

export function TabBar() {
  const tabs = useWorkbenchStore((s) => s.tabs);
  const documents = useWorkbenchStore((s) => s.documents);
  const activeTabId = useWorkbenchStore((s) => s.activeTabId);
  const splitDocId = useWorkbenchStore((s) => s.splitDocId);
  const sidebarCollapsed = useWorkbenchStore((s) => s.sidebarCollapsed);
  const readingSidebarOpen = useWorkbenchStore((s) => s.readingSidebarOpen);
  const autoCollapseSidebarOnRead = useWorkbenchStore(
    (s) => s.settings.autoCollapseSidebarOnRead !== false
  );

  const activateTab = useWorkbenchStore((s) => s.activateTab);
  const closeTab = useWorkbenchStore((s) => s.closeTab);
  const openSplitDocument = useWorkbenchStore((s) => s.openSplitDocument);
  const closeSplit = useWorkbenchStore((s) => s.closeSplit);
  const toggleSidebar = useWorkbenchStore((s) => s.toggleSidebar);
  const toggleReadingSidebar = useWorkbenchStore((s) => s.toggleReadingSidebar);
  const setSearchModalOpen = useWorkbenchStore((s) => s.setSearchModalOpen);
  const setSettingsModalOpen = useWorkbenchStore((s) => s.setSettingsModalOpen);

  const isReading = activeTabId !== 'home';
  const docMap = new Map(documents.map((doc) => [doc.id, doc]));
  const otherDocsForSplit = documents.filter((doc) => doc.id !== activeTabId);

  const handleToggleSidebar = () => {
    if (autoCollapseSidebarOnRead) {
      toggleReadingSidebar();
    } else {
      toggleSidebar();
    }
  };

  const sidebarToggleTitle = autoCollapseSidebarOnRead
    ? readingSidebarOpen
      ? '收起侧边栏 (Ctrl+B)'
      : '展开侧边栏 (Ctrl+B)'
    : sidebarCollapsed
      ? '展开侧边栏 (Ctrl+B)'
      : '折叠侧边栏 (Ctrl+B)';

  const sidebarToggleActive = autoCollapseSidebarOnRead ? readingSidebarOpen : !sidebarCollapsed;

  return (
    <div className="flex h-[34px] shrink-0 items-center justify-between gap-2 border-b border-slate-200/90 bg-slate-100/80 px-2 select-none">
      {/* Left: Reading Sidebar Drawer Trigger + Tabs Scroll Strip */}
      <div className="flex min-w-0 flex-1 items-center gap-1">
        {isReading && (
          <>
            <button
              type="button"
              onClick={handleToggleSidebar}
              title={sidebarToggleTitle}
              aria-label="切换侧边栏"
              aria-pressed={sidebarToggleActive}
              className={`inline-flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-md transition ${
                autoCollapseSidebarOnRead && readingSidebarOpen
                  ? 'bg-indigo-50 text-indigo-600 ring-1 ring-indigo-200/80'
                  : 'text-slate-500 hover:bg-white/80 hover:text-slate-900'
              }`}
            >
              <PanelLeft className="h-3.5 w-3.5" />
            </button>
            <div className="mx-0.5 h-3.5 w-px shrink-0 bg-slate-300/70" />
          </>
        )}

        {/* Tabs Scroll Strip */}
        <div className="no-scrollbar flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
          {/* Pinned Home Tab */}
          <button
            type="button"
            onClick={() => activateTab('home')}
            title="工作台主页 (Ctrl+1)"
            className={`inline-flex h-[26px] shrink-0 items-center gap-1.5 rounded-md px-2 text-xs font-medium transition ${
              activeTabId === 'home'
                ? 'bg-white text-indigo-700 shadow-2xs ring-1 ring-slate-200/90'
                : 'text-slate-600 hover:bg-white/60 hover:text-slate-900'
            }`}
          >
            <Home className="h-3.5 w-3.5" />
            <span>主页</span>
          </button>

          {tabs.length > 0 && <div className="mx-0.5 h-3.5 w-px shrink-0 bg-slate-300/70" />}

          {/* Document Tabs */}
          {tabs.map((tab) => {
            const doc = docMap.get(tab.documentId);
            if (!doc) return null;
            const active = activeTabId === tab.documentId;
            const isSplitSecondary = splitDocId === tab.documentId;
            const fileMeta = FILE_TYPE_META[doc.fileType];

            return (
              <div
                key={tab.documentId}
                onClick={() => activateTab(tab.documentId)}
                onMouseDown={(e) => {
                  // Support middle-click to close tab
                  if (e.button === 1) {
                    e.preventDefault();
                    closeTab(tab.documentId);
                  }
                }}
                title={doc.filePath}
                className={`group flex h-[26px] max-w-[220px] shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-2 text-xs transition ${
                  active
                    ? 'bg-white font-medium text-slate-900 shadow-2xs ring-1 ring-slate-200/90'
                    : 'text-slate-600 hover:bg-white/60 hover:text-slate-900'
                }`}
              >
                <span
                  className={`rounded px-1 py-0.2 text-[9px] font-bold ${fileMeta.badgeClass}`}
                >
                  {fileMeta.short}
                </span>

                <span className="truncate">{doc.title}</span>

                {doc.linkStatus !== 'ok' && (
                  <AlertTriangle className="h-3 w-3 shrink-0 text-orange-500" />
                )}

                {isSplitSecondary && (
                  <span className="shrink-0 rounded bg-indigo-50 px-1 text-[9px] font-semibold text-indigo-600">
                    右栏
                  </span>
                )}

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    closeTab(tab.documentId);
                  }}
                  title="关闭标签 (Ctrl+W)"
                  className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded transition hover:bg-slate-200/80 hover:text-slate-900 ${
                    active ? 'text-slate-400' : 'text-slate-400 opacity-0 group-hover:opacity-100'
                  }`}
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* Right Quick Controls when reading (Split + Global Search + Settings) */}
      {isReading && (
        <div className="flex shrink-0 items-center gap-1">
          {splitDocId ? (
            <button
              type="button"
              onClick={closeSplit}
              title="关闭右侧分屏"
              className="inline-flex h-6 items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50 px-2 text-[11px] font-medium text-indigo-700 transition hover:bg-indigo-100"
            >
              <Columns2 className="h-3 w-3" />
              <span>分屏中</span>
              <X className="h-3 w-3" />
            </button>
          ) : otherDocsForSplit.length > 0 ? (
            <select
              aria-label="选择文档分屏对照"
              value=""
              onChange={(e) => {
                if (e.target.value) openSplitDocument(e.target.value);
              }}
              className="h-6 max-w-[144px] rounded-md border border-slate-200/90 bg-white px-2 text-[11px] text-slate-600 outline-none hover:border-indigo-300 focus:border-indigo-400"
            >
              <option value="">+ 分屏对照...</option>
              {otherDocsForSplit.map((doc) => (
                <option key={doc.id} value={doc.id}>
                  [{doc.fileType.toUpperCase()}] {doc.title}
                </option>
              ))}
            </select>
          ) : null}

          {(splitDocId || otherDocsForSplit.length > 0) && (
            <div className="mx-0.5 h-3.5 w-px shrink-0 bg-slate-300/70" />
          )}

          <button
            type="button"
            onClick={() => setSearchModalOpen(true)}
            title="全局搜索 (Ctrl+K)"
            aria-label="全局搜索"
            className="inline-flex h-[26px] w-[26px] items-center justify-center rounded-md text-slate-500 transition hover:bg-white/80 hover:text-slate-900"
          >
            <Search className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setSettingsModalOpen(true)}
            title="工作台设置"
            aria-label="设置"
            className="inline-flex h-[26px] w-[26px] items-center justify-center rounded-md text-slate-500 transition hover:bg-white/80 hover:text-slate-900"
          >
            <Settings className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
