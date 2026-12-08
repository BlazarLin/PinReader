import { useEffect } from 'react';
import { useWorkbenchStore } from '@renderer/stores/workbenchStore';
import { TopBar } from '@renderer/components/workbench/TopBar';
import { TabBar } from '@renderer/components/workbench/TabBar';
import { Sidebar } from '@renderer/components/workbench/Sidebar';
import { SplitReaderLayout } from '@renderer/components/workbench/SplitReaderLayout';
import { DragDropOverlay } from '@renderer/components/workbench/DragDropOverlay';
import { ToastStack } from '@renderer/components/workbench/ToastStack';
import { FolderImportModal } from '@renderer/components/workbench/FolderImportModal';
import { SearchModal } from '@renderer/components/workbench/SearchModal';
import { HealthRelinkModal } from '@renderer/components/workbench/HealthRelinkModal';
import { WatchFoldersModal } from '@renderer/components/workbench/WatchFoldersModal';
import { SettingsModal } from '@renderer/components/workbench/SettingsModal';
import { DashboardPage } from '@renderer/pages/DashboardPage';
import { DocumentListPage } from '@renderer/pages/DocumentListPage';

export function App() {
  const initialize = useWorkbenchStore((s) => s.initialize);
  const dispose = useWorkbenchStore((s) => s.dispose);
  const activeTabId = useWorkbenchStore((s) => s.activeTabId);
  const sidebarView = useWorkbenchStore((s) => s.sidebarView);

  useEffect(() => {
    void initialize();
    return () => {
      dispose();
    };
  }, [initialize, dispose]);

  // Global desktop workbench shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      if (mod && key === 'k') {
        e.preventDefault();
        const state = useWorkbenchStore.getState();
        state.setSearchModalOpen(!state.searchModalOpen);
        return;
      }

      if (mod && key === '1') {
        e.preventDefault();
        useWorkbenchStore.getState().activateTab('home');
        return;
      }

      if (mod && key === 'w') {
        const state = useWorkbenchStore.getState();
        if (state.activeTabId !== 'home') {
          e.preventDefault();
          state.closeActiveTab();
        }
        return;
      }

      if (e.key === 'Escape') {
        const closed = useWorkbenchStore.getState().closeTopModal();
        if (closed) {
          e.preventDefault();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-[#f8fafc] text-slate-900">
      <TopBar />
      <TabBar />

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <Sidebar />

        <main className="min-h-0 min-w-0 flex-1 overflow-hidden">
          {activeTabId === 'home' ? (
            sidebarView === 'home' ? (
              <DashboardPage />
            ) : (
              <DocumentListPage />
            )
          ) : (
            <SplitReaderLayout />
          )}
        </main>
      </div>

      {/* Global Overlays & Modals */}
      <DragDropOverlay />
      <FolderImportModal />
      <SearchModal />
      <HealthRelinkModal />
      <WatchFoldersModal />
      <SettingsModal />
      <ToastStack />
    </div>
  );
}
