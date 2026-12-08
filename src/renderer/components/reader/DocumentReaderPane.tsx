import { type JSX, useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileWarning,
  FolderSearch,
  Loader2,
  RefreshCw,
  RotateCcw,
  X
} from 'lucide-react';
import type {
  DocumentFileType,
  DocumentRecord,
  NoteAnchor,
  ProgressType,
  ReadingProgress
} from '@shared/types';
import { api } from '@renderer/lib/api';
import { MarkdownViewer } from '@renderer/viewers/MarkdownViewer';
import { HtmlViewer } from '@renderer/viewers/HtmlViewer';
import { PdfViewer } from '@renderer/viewers/PdfViewer';
import { TxtViewer } from '@renderer/viewers/TxtViewer';
import type { ViewerFocusRequest, ViewerProgressUpdate } from '@renderer/viewers/types';
import { ReaderToolbar, type DrawerTab } from './ReaderToolbar';
import { ReaderSideDrawer } from './ReaderSideDrawer';

export interface DocumentReaderPaneProps {
  doc: DocumentRecord;
  allDocuments?: DocumentRecord[];
  initialFocusAnchor?: NoteAnchor | null;
  isSplitView?: boolean;
  onDocumentUpdated?: (doc: DocumentRecord) => void;
  onOpenDocument?: (docId: string) => void;
  onRequestSplit?: (docId: string) => void;
  onRequestRelink?: (doc: DocumentRecord) => void;
  onClosePane?: () => void;
}

function defaultProgressTypeForFile(fileType: DocumentFileType): ProgressType {
  if (fileType === 'pdf') return 'pdf_page';
  if (fileType === 'txt') return 'line_number';
  return 'scroll_percent';
}

export function DocumentReaderPane({
  doc,
  allDocuments,
  initialFocusAnchor = null,
  isSplitView = false,
  onDocumentUpdated,
  onOpenDocument,
  onRequestSplit,
  onRequestRelink,
  onClosePane
}: DocumentReaderPaneProps): JSX.Element {
  const [currentDoc, setCurrentDoc] = useState<DocumentRecord>(doc);
  const [reloadVersion, setReloadVersion] = useState<number>(0);
  const [focusMode, setFocusMode] = useState<boolean>(false);
  const [activeDrawerTab, setActiveDrawerTab] = useState<DrawerTab | null>(null);
  const [liveProgress, setLiveProgress] = useState<ReadingProgress>(doc.progress);
  const [selectedText, setSelectedText] = useState<string>('');
  const [focusRequest, setFocusRequest] = useState<ViewerFocusRequest | null>(() =>
    initialFocusAnchor ? { anchor: initialFocusAnchor, nonce: 1 } : null
  );

  // Near-completion non-blocking prompt state
  const [showCompletePrompt, setShowCompletePrompt] = useState<boolean>(false);
  const [completePromptDismissed, setCompletePromptDismissed] = useState<boolean>(false);
  const [markingDone, setMarkingDone] = useState<boolean>(false);

  // Banner action busy states
  const [bannerBusy, setBannerBusy] = useState<boolean>(false);

  // Refs for debounced progress persistence & safe flush on unmount/switch
  const currentDocRef = useRef<DocumentRecord>(currentDoc);
  currentDocRef.current = currentDoc;
  const onDocumentUpdatedRef = useRef(onDocumentUpdated);
  onDocumentUpdatedRef.current = onDocumentUpdated;

  const latestProgressTypeRef = useRef<ProgressType>(
    doc.progressType ?? defaultProgressTypeForFile(doc.fileType)
  );
  const latestProgressRef = useRef<ReadingProgress>(doc.progress);
  const pendingSaveRef = useRef<{
    documentId: string;
    progressType: ProgressType;
    progress: ReadingProgress;
    autoMarkReading: boolean;
  } | null>(null);
  const debounceTimerRef = useRef<number | null>(null);
  const focusNonceRef = useRef<number>(initialFocusAnchor ? 1 : 0);

  // Sync local doc whenever upstream prop updates
  useEffect(() => {
    setCurrentDoc(doc);
    latestProgressTypeRef.current = doc.progressType ?? defaultProgressTypeForFile(doc.fileType);
  }, [doc]);

  // Reset per-document UI state when switching to a different document ID
  useEffect(() => {
    setLiveProgress(doc.progress);
    latestProgressRef.current = doc.progress;
    latestProgressTypeRef.current = doc.progressType ?? defaultProgressTypeForFile(doc.fileType);
    setSelectedText('');
    setShowCompletePrompt(false);
    setCompletePromptDismissed(false);
  }, [doc.id]);

  // Apply external initialFocusAnchor updates
  useEffect(() => {
    if (!initialFocusAnchor) return;
    focusNonceRef.current += 1;
    setFocusRequest({ anchor: initialFocusAnchor, nonce: focusNonceRef.current });
  }, [initialFocusAnchor, doc.id]);

  // Flush any pending debounced progress immediately
  const flushPendingProgress = useCallback(() => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    const pending = pendingSaveRef.current;
    if (!pending) return;
    pendingSaveRef.current = null;

    void api.docs
      .updateProgress(pending)
      .then((updated) => {
        if (updated) {
          if (currentDocRef.current.id === updated.id) {
            setCurrentDoc(updated);
          }
          onDocumentUpdatedRef.current?.(updated);
        }
      })
      .catch(() => {
        // non-fatal persistence error
      });
  }, []);

  // Flush pending progress on document switch or unmount
  useEffect(() => {
    return () => {
      flushPendingProgress();
    };
  }, [doc.id, flushPendingProgress]);

  // Auto-transition unread -> reading after 10 seconds of staying on the document
  useEffect(() => {
    if (currentDoc.status !== 'unread' || currentDoc.linkStatus === 'missing') {
      return;
    }

    const docId = currentDoc.id;
    const timer = window.setTimeout(() => {
      if (currentDocRef.current.id !== docId || currentDocRef.current.status !== 'unread') {
        return;
      }
      void api.docs
        .updateProgress({
          documentId: docId,
          progressType: latestProgressTypeRef.current,
          progress: latestProgressRef.current,
          autoMarkReading: true
        })
        .then((updated) => {
          if (updated && currentDocRef.current.id === updated.id) {
            setCurrentDoc(updated);
            onDocumentUpdatedRef.current?.(updated);
          }
        })
        .catch(() => {
          // ignore
        });
    }, 10_000);

    return () => window.clearTimeout(timer);
  }, [currentDoc.id, currentDoc.status, currentDoc.linkStatus]);

  // Hide completion prompt automatically if doc becomes done or archived
  useEffect(() => {
    if (currentDoc.status === 'done' || currentDoc.status === 'archived') {
      setShowCompletePrompt(false);
    }
  }, [currentDoc.status]);

  // Viewer progress callback with ~800ms debounce
  const handleProgressChange = useCallback(
    (update: ViewerProgressUpdate) => {
      latestProgressTypeRef.current = update.progressType;
      latestProgressRef.current = update.progress;
      setLiveProgress(update.progress);

      if (!update.userInteracted) return;

      const activeDoc = currentDocRef.current;
      pendingSaveRef.current = {
        documentId: activeDoc.id,
        progressType: update.progressType,
        progress: update.progress,
        autoMarkReading: true
      };

      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
      }
      debounceTimerRef.current = window.setTimeout(() => {
        flushPendingProgress();
      }, 800);

      // Check near-completion threshold (>= 95% or PDF last page)
      if (
        !completePromptDismissed &&
        activeDoc.status !== 'done' &&
        activeDoc.status !== 'archived'
      ) {
        const reachedPercent =
          typeof update.progress.percent === 'number' && update.progress.percent >= 95;
        const reachedPdfEnd =
          activeDoc.fileType === 'pdf' &&
          typeof update.progress.totalPages === 'number' &&
          update.progress.totalPages > 0 &&
          typeof update.progress.page === 'number' &&
          update.progress.page >= update.progress.totalPages;

        if (reachedPercent || reachedPdfEnd) {
          setShowCompletePrompt(true);
        }
      }
    },
    [completePromptDismissed, flushPendingProgress]
  );

  const handleDocUpdated = useCallback((updated: DocumentRecord) => {
    setCurrentDoc(updated);
    onDocumentUpdatedRef.current?.(updated);
  }, []);

  const handleToggleDrawerTab = useCallback((tab: DrawerTab) => {
    setActiveDrawerTab((prev) => (prev === tab ? null : tab));
  }, []);

  const handleToggleFocusMode = useCallback(() => {
    setFocusMode((prev) => {
      const next = !prev;
      if (next) {
        setActiveDrawerTab(null);
      }
      return next;
    });
  }, []);

  const handleJumpToAnchor = useCallback((anchor: NoteAnchor) => {
    focusNonceRef.current += 1;
    setFocusRequest({ anchor, nonce: focusNonceRef.current });
  }, []);

  const handleMarkAsDone = async () => {
    setMarkingDone(true);
    try {
      const updated = await api.docs.updateStatus(currentDoc.id, 'done');
      if (updated) {
        handleDocUpdated(updated);
      }
      setShowCompletePrompt(false);
    } finally {
      setMarkingDone(false);
    }
  };

  const handleAcknowledgeModified = async (markUnread: boolean) => {
    setBannerBusy(true);
    try {
      const updated = await api.health.acknowledgeModified(currentDoc.id, markUnread);
      if (updated) {
        handleDocUpdated(updated);
      }
      setReloadVersion((v) => v + 1);
    } finally {
      setBannerBusy(false);
    }
  };

  const handleRelinkAction = async () => {
    if (onRequestRelink) {
      onRequestRelink(currentDoc);
      return;
    }
    setBannerBusy(true);
    try {
      const result = await api.health.relocateOne({ documentId: currentDoc.id });
      if (result.updated[0]) {
        handleDocUpdated(result.updated[0]);
        setReloadVersion((v) => v + 1);
      }
    } finally {
      setBannerBusy(false);
    }
  };

  const handleRecheckHealth = async () => {
    setBannerBusy(true);
    try {
      const updated = await api.health.checkOne(currentDoc.id);
      if (updated) {
        handleDocUpdated(updated);
        if (updated.linkStatus !== 'missing') {
          setReloadVersion((v) => v + 1);
        }
      }
    } finally {
      setBannerBusy(false);
    }
  };

  const handleReadError = useCallback(() => {
    // Re-check file health quietly when a read error occurs so missing files surface the relink UI
    void api.health
      .checkOne(currentDocRef.current.id)
      .then((checked) => {
        if (checked && checked.linkStatus !== currentDocRef.current.linkStatus) {
          handleDocUpdated(checked);
        }
      })
      .catch(() => {
        // ignore
      });
  }, [handleDocUpdated]);

  const renderViewer = () => {
    if (currentDoc.linkStatus === 'missing') {
      return (
        <div className="flex h-full items-center justify-center bg-slate-50 p-6">
          <div className="w-full max-w-lg rounded-2xl border border-amber-200 bg-white p-7 text-center shadow-xs">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-50 text-amber-600">
              <FileWarning className="h-6 w-6" />
            </div>
            <h3 className="text-base font-semibold text-slate-900">源文件已失链或被移动</h3>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
              工作台在原路径未找到该文件。您的阅读进度、笔记摘录、标签与文档关联记录均已完整保留，重新定位文件即可无缝继续阅读。
            </p>
            <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-left font-mono text-[11px] break-all text-slate-600">
              {currentDoc.filePath}
            </div>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                disabled={bannerBusy}
                onClick={() => void handleRelinkAction()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white shadow-xs transition hover:bg-indigo-700 disabled:opacity-50"
              >
                {bannerBusy ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <FolderSearch className="h-3.5 w-3.5" />
                )}
                <span>重新定位文件</span>
              </button>
              <button
                type="button"
                disabled={bannerBusy}
                onClick={() => void handleRecheckHealth()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>重新检测</span>
              </button>
            </div>
          </div>
        </div>
      );
    }

    const commonProps = {
      doc: currentDoc,
      reloadVersion,
      focusRequest,
      isSplitView,
      onProgressChange: handleProgressChange,
      onSelectionChange: setSelectedText,
      onReadError: handleReadError
    };

    switch (currentDoc.fileType) {
      case 'md':
        return <MarkdownViewer {...commonProps} />;
      case 'html':
        return <HtmlViewer {...commonProps} />;
      case 'pdf':
        return <PdfViewer {...commonProps} />;
      case 'txt':
        return <TxtViewer {...commonProps} />;
      default:
        return <TxtViewer {...commonProps} />;
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-slate-50">
      {/* Unified Reader Top Toolbar */}
      <ReaderToolbar
        doc={currentDoc}
        isSplitView={isSplitView}
        focusMode={focusMode}
        activeDrawerTab={activeDrawerTab}
        onToggleFocusMode={handleToggleFocusMode}
        onToggleDrawerTab={handleToggleDrawerTab}
        onRefreshContent={() => setReloadVersion((v) => v + 1)}
        onDocumentUpdated={handleDocUpdated}
        onRequestSplit={onRequestSplit}
        onClosePane={onClosePane}
      />

      {/* Modified Source Banner */}
      {currentDoc.linkStatus === 'modified' && (
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-amber-200 bg-amber-50/95 px-4 py-2 text-xs text-amber-900">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
            <span>
              <strong>源文件已更新</strong>：磁盘上的文件内容已发生变化，可刷新查看最新内容或重置为待读队列。
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={bannerBusy}
              onClick={() => void handleAcknowledgeModified(false)}
              className="inline-flex items-center gap-1 rounded-md bg-amber-600 px-2.5 py-1 text-xs font-medium text-white transition hover:bg-amber-700 disabled:opacity-50"
            >
              <RefreshCw className={`h-3 w-3 ${bannerBusy ? 'animate-spin' : ''}`} />
              <span>刷新内容</span>
            </button>
            <button
              type="button"
              disabled={bannerBusy}
              onClick={() => void handleAcknowledgeModified(true)}
              className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-white px-2.5 py-1 text-xs font-medium text-amber-800 transition hover:bg-amber-100 disabled:opacity-50"
            >
              <RotateCcw className="h-3 w-3" />
              <span>重新标记为待读</span>
            </button>
          </div>
        </div>
      )}

      {/* Main Content Area + Collapsible Side Drawer */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <div className="relative min-w-0 flex-1 overflow-hidden">
          {renderViewer()}

          {/* Non-blocking Near-Completion Floating Prompt */}
          {showCompletePrompt && !completePromptDismissed && (
            <div className="absolute right-5 bottom-5 z-20 flex items-center gap-2.5 rounded-xl border border-emerald-200 bg-white/95 px-3.5 py-2.5 text-xs shadow-lg backdrop-blur-xs">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              <span className="font-medium text-slate-800">已读完？</span>
              <button
                type="button"
                disabled={markingDone}
                onClick={() => void handleMarkAsDone()}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white transition hover:bg-emerald-700 disabled:opacity-50"
              >
                {markingDone && <Loader2 className="h-3 w-3 animate-spin" />}
                <span>标记为已读</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setCompletePromptDismissed(true);
                  setShowCompletePrompt(false);
                }}
                className="rounded-md p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
                title="稍后再说"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>

        {activeDrawerTab && (
          <ReaderSideDrawer
            doc={currentDoc}
            allDocuments={allDocuments}
            activeTab={activeDrawerTab}
            currentProgress={liveProgress}
            selectedText={selectedText}
            onSelectTab={setActiveDrawerTab}
            onClose={() => setActiveDrawerTab(null)}
            onClearSelectedText={() => setSelectedText('')}
            onJumpToAnchor={handleJumpToAnchor}
            onDocumentUpdated={handleDocUpdated}
            onOpenDocument={onOpenDocument}
          />
        )}
      </div>
    </div>
  );
}
