import { useEffect } from 'react';
import type { WorkbenchShortcutAction } from '@shared/ipc';
import { api } from '@renderer/lib/api';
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
  const readerFocusMode = useWorkbenchStore((s) => s.readerFocusMode);

  useEffect(() => {
    void initialize();
    return () => {
      dispose();
    };
  }, [initialize, dispose]);

  // Global desktop workbench shortcuts (main frame + OOPIF iframe fallback via main-process IPC)
  useEffect(() => {
    const runShortcutAction = (action: WorkbenchShortcutAction): boolean => {
      const state = useWorkbenchStore.getState();

      if (action === 'toggle-search') {
        state.setSearchModalOpen(!state.searchModalOpen);
        return true;
      }

      if (action === 'activate-home') {
        state.activateTab('home');
        return true;
      }

      if (action === 'toggle-sidebar') {
        if (state.activeTabId === 'home') {
          state.toggleSidebar();
        } else if (state.settings.autoCollapseSidebarOnRead !== false) {
          state.toggleReadingSidebar();
        } else {
          state.toggleSidebar();
        }
        return true;
      }

      if (action === 'toggle-focus-mode') {
        if (state.activeTabId !== 'home') {
          state.toggleReaderFocusMode();
          return true;
        }
        return false;
      }

      if (action === 'escape') {
        if (state.closeTopModal()) {
          return true;
        }
        if (state.readingSidebarOpen) {
          state.setReadingSidebarOpen(false);
          return true;
        }
        if (state.readerFocusMode) {
          state.setReaderFocusMode(false);
          return true;
        }
        return false;
      }

      return false;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      if (mod && !e.shiftKey && !e.altKey && key === 'k') {
        e.preventDefault();
        runShortcutAction('toggle-search');
        return;
      }

      if (mod && !e.shiftKey && !e.altKey && key === '1') {
        e.preventDefault();
        runShortcutAction('activate-home');
        return;
      }

      if (mod && !e.shiftKey && !e.altKey && key === 'w') {
        const state = useWorkbenchStore.getState();
        if (state.activeTabId !== 'home') {
          e.preventDefault();
          state.closeActiveTab();
        }
        return;
      }

      if (mod && !e.shiftKey && !e.altKey && key === 'b') {
        e.preventDefault();
        runShortcutAction('toggle-sidebar');
        return;
      }

      if ((mod && e.shiftKey && !e.altKey && key === 'f') || e.key === 'F11') {
        if (runShortcutAction('toggle-focus-mode')) {
          e.preventDefault();
        }
        return;
      }

      if (e.key === 'Escape') {
        if (runShortcutAction('escape')) {
          e.preventDefault();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);

    let unsubscribeShortcut: (() => void) | null = null;
    try {
      unsubscribeShortcut = api.onShortcutEvent((action) => {
        // Only handle forwarded events when an embedded iframe (e.g. cross-origin local-doc:// HTML)
        // holds keyboard focus and prevents host window keydown bubbling.
        if (document.activeElement?.tagName !== 'IFRAME') return;
        const handled = runShortcutAction(action);
        if (handled && document.activeElement instanceof HTMLElement) {
          document.activeElement.blur();
        }
      });
    } catch {
      // Preload bridge unavailable in non-Electron preview
    }

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      unsubscribeShortcut?.();
    };
  }, []);

  const isReading = activeTabId !== 'home';

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-[#f8fafc] text-slate-900">
      {!isReading && <TopBar />}
      {!(isReading && readerFocusMode) && <TabBar />}

      <div className="relative flex min-h-0 flex-1 overflow-hidden">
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
