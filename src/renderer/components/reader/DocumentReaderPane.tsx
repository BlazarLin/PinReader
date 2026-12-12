import { type JSX, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookmarkPlus,
  CheckCircle2,
  FileWarning,
  FolderSearch,
  Loader2,
  MessageSquarePlus,
  Minimize2,
  PanelRight,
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
import { useWorkbenchStore } from '@renderer/stores/workbenchStore';
import { MarkdownViewer } from '@renderer/viewers/MarkdownViewer';
import { HtmlViewer } from '@renderer/viewers/HtmlViewer';
import { PdfViewer } from '@renderer/viewers/PdfViewer';
import { TxtViewer } from '@renderer/viewers/TxtViewer';
import { ImageViewer } from '@renderer/viewers/ImageViewer';
import type {
  ViewerFocusRequest,
  ViewerProgressUpdate,
  ViewerSelectionDetail,
  ViewerToolbarSlots
} from '@renderer/viewers/types';
import { ReaderToolbar, type DrawerTab } from './ReaderToolbar';
import { ReaderSideDrawer, type PendingAnnotateDraft } from './ReaderSideDrawer';

export interface DocumentReaderPaneProps {
  doc: DocumentRecord;
  allDocuments?: DocumentRecord[];
  initialFocusAnchor?: NoteAnchor | null;
  isSplitView?: boolean;
  focusMode?: boolean;
  onToggleFocusMode?: () => void;
  onDocumentUpdated?: (doc: DocumentRecord) => void;
  onOpenDocument?: (docId: string) => void;
  onRequestSplit?: (docId: string) => void;
  onRequestRelink?: (doc: DocumentRecord) => void;
  onClosePane?: () => void;
}

function defaultProgressTypeForFile(fileType: DocumentFileType): ProgressType {
  if (fileType === 'pdf') return 'pdf_page';
  if (fileType === 'txt') return 'line_number';
  if (fileType === 'image') return 'image_view';
  return 'scroll_percent';
}

function buildQuickExcerptTitle(detail: NonNullable<ViewerSelectionDetail>): string {
  const clean = detail.text.replace(/\s+/g, ' ').trim();
  if (clean.length > 0) {
    const firstClause = clean.split(/[。！？!?；;\n]/)[0]?.trim() || clean;
    return firstClause.length > 32 ? `${firstClause.slice(0, 32)}…` : firstClause;
  }
  const { anchor } = detail;
  if (typeof anchor.page === 'number') return `第 ${anchor.page} 页摘录`;
  if (anchor.headingText) return `§ ${anchor.headingText}`;
  if (typeof anchor.line === 'number') return `第 ${anchor.line} 行摘录`;
  if (typeof anchor.percent === 'number') return `${Math.round(anchor.percent)}% 处摘录`;
  return '文档摘录';
}

export function DocumentReaderPane({
  doc,
  allDocuments,
  initialFocusAnchor = null,
  isSplitView = false,
  focusMode,
  onToggleFocusMode,
  onDocumentUpdated,
  onOpenDocument,
  onRequestSplit,
  onRequestRelink,
  onClosePane
}: DocumentReaderPaneProps): JSX.Element {
  const [currentDoc, setCurrentDoc] = useState<DocumentRecord>(doc);
  const notesRevision = useWorkbenchStore((s) => s.notesRevision);
  const bumpNotesRevision = useWorkbenchStore((s) => s.bumpNotesRevision);
  const [reloadVersion, setReloadVersion] = useState<number>(0);
  const [internalFocusMode, setInternalFocusMode] = useState<boolean>(false);
  const [activeDrawerTab, setActiveDrawerTab] = useState<DrawerTab | null>(null);
  const [liveProgress, setLiveProgress] = useState<ReadingProgress>(doc.progress);
  const [selectedText, setSelectedText] = useState<string>('');
  const [selectionDetail, setSelectionDetail] = useState<ViewerSelectionDetail>(null);
  const [notesCount, setNotesCount] = useState<number>(0);
  const [notesRefreshTick, setNotesRefreshTick] = useState<number>(0);
  const [pendingAnnotateDraft, setPendingAnnotateDraft] = useState<PendingAnnotateDraft | null>(
    null
  );
  const [quickSavingNote, setQuickSavingNote] = useState<boolean>(false);
  const [noteToast, setNoteToast] = useState<{ message: string; canOpenNotes?: boolean } | null>(
    null
  );
  const [focusRequest, setFocusRequest] = useState<ViewerFocusRequest | null>(() =>
    initialFocusAnchor ? { anchor: initialFocusAnchor, nonce: 1 } : null
  );
  const [viewerSlotEntry, setViewerSlotEntry] = useState<{
    docId: string;
    slots: ViewerToolbarSlots | null;
  } | null>(null);

  // Floating focus-mode hover capsule visibility
  const [focusCapsuleVisible, setFocusCapsuleVisible] = useState<boolean>(false);
  const capsuleHideTimerRef = useRef<number | null>(null);
  const noteToastTimerRef = useRef<number | null>(null);
  const draftNonceRef = useRef<number>(0);
  const viewerWrapRef = useRef<HTMLDivElement | null>(null);

  // Near-completion non-blocking prompt state
  const [showCompletePrompt, setShowCompletePrompt] = useState<boolean>(false);
  const [completePromptDismissed, setCompletePromptDismissed] = useState<boolean>(false);
  const [markingDone, setMarkingDone] = useState<boolean>(false);

  // Banner action busy states
  const [bannerBusy, setBannerBusy] = useState<boolean>(false);

  const isControlledFocus = typeof focusMode === 'boolean';
  const effectiveFocusMode = isControlledFocus ? focusMode : internalFocusMode;

  // Refs for debounced progress persistence & safe flush on unmount/switch
  const currentDocRef = useRef<DocumentRecord>(currentDoc);
  currentDocRef.current = currentDoc;
  const onDocumentUpdatedRef = useRef(onDocumentUpdated);
  onDocumentUpdatedRef.current = onDocumentUpdated;
  const lastDrawerTabRef = useRef<DrawerTab>('notes');
  const prevFocusModeRef = useRef<boolean>(effectiveFocusMode);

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
  const isMountedRef = useRef<boolean>(true);
  const saveSeqRef = useRef<number>(0);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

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
    setSelectionDetail(null);
    setPendingAnnotateDraft(null);
    setNoteToast(null);
    setShowCompletePrompt(false);
    setCompletePromptDismissed(false);
  }, [doc.id]);

  // Fetch initial notes count for the active document so the toolbar badge stays accurate
  useEffect(() => {
    let cancelled = false;
    api.notes
      .list(doc.id)
      .then((list) => {
        if (!cancelled) {
          setNotesCount(list.length);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setNotesCount(0);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [doc.id, notesRevision]);

  // Dismiss floating selection capsule on Escape
  useEffect(() => {
    if (!selectionDetail) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSelectionDetail(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectionDetail]);

  // Collapse drawer cleanly when entering focus mode (still allows re-opening inside focus mode)
  useEffect(() => {
    if (!prevFocusModeRef.current && effectiveFocusMode) {
      setActiveDrawerTab(null);
      setFocusCapsuleVisible(false);
    }
    if (!effectiveFocusMode) {
      setFocusCapsuleVisible(false);
    }
    prevFocusModeRef.current = effectiveFocusMode;
  }, [effectiveFocusMode]);

  // Fallback Escape handler when running in uncontrolled focus mode
  useEffect(() => {
    if (isControlledFocus || !internalFocusMode) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setInternalFocusMode(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isControlledFocus, internalFocusMode]);

  // Cleanup focus capsule & toast timers on unmount
  useEffect(() => {
    return () => {
      if (capsuleHideTimerRef.current !== null) {
        window.clearTimeout(capsuleHideTimerRef.current);
      }
      if (noteToastTimerRef.current !== null) {
        window.clearTimeout(noteToastTimerRef.current);
      }
    };
  }, []);

  // Apply external initialFocusAnchor updates
  useEffect(() => {
    if (!initialFocusAnchor) return;
    focusNonceRef.current += 1;
    setFocusRequest({ anchor: initialFocusAnchor, nonce: focusNonceRef.current });
  }, [initialFocusAnchor, doc.id]);

  // Flush any pending debounced progress immediately with synchronous optimistic sync to store
  const flushPendingProgress = useCallback(() => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    const pending = pendingSaveRef.current;
    if (!pending) return;
    pendingSaveRef.current = null;

    const seq = ++saveSeqRef.current;

    // Synchronously propagate latest progress to parent store (Zustand) before async IPC resolves,
    // so switching tabs and returning within the debounce window never loses or reverts progress.
    const active = currentDocRef.current;
    if (active.id === pending.documentId) {
      const nextStatus =
        pending.autoMarkReading && active.status === 'unread' ? 'reading' : active.status;
      const optimisticDoc: DocumentRecord = {
        ...active,
        status: nextStatus,
        progressType: pending.progressType,
        progress: { ...pending.progress },
        updatedAt: Date.now()
      };
      currentDocRef.current = optimisticDoc;
      if (isMountedRef.current) {
        setCurrentDoc(optimisticDoc);
      }
      onDocumentUpdatedRef.current?.(optimisticDoc);
    }

    void api.docs
      .updateProgress(pending)
      .then((updated) => {
        if (!updated) return;
        const hasNewerPending =
          pendingSaveRef.current !== null && pendingSaveRef.current.documentId === updated.id;
        if (seq !== saveSeqRef.current || hasNewerPending) {
          return;
        }
        if (isMountedRef.current && currentDocRef.current.id === updated.id) {
          setCurrentDoc(updated);
        }
        onDocumentUpdatedRef.current?.(updated);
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

      // Check near-completion threshold (>= 95% or PDF last page; skipped for image viewer)
      if (
        !completePromptDismissed &&
        activeDoc.fileType !== 'image' &&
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

  const handleSelectDrawerTab = useCallback((tab: DrawerTab) => {
    lastDrawerTabRef.current = tab;
    setActiveDrawerTab(tab);
  }, []);

  const handleToggleDrawer = useCallback(() => {
    setActiveDrawerTab((prev) => (prev !== null ? null : lastDrawerTabRef.current));
  }, []);

  const handleToggleFocusMode = useCallback(() => {
    if (onToggleFocusMode) {
      if (!effectiveFocusMode) {
        setActiveDrawerTab(null);
      }
      onToggleFocusMode();
      return;
    }
    setInternalFocusMode((prev) => {
      const next = !prev;
      if (next) {
        setActiveDrawerTab(null);
      }
      return next;
    });
  }, [effectiveFocusMode, onToggleFocusMode]);

  const handleRefreshContent = useCallback(() => {
    setReloadVersion((v) => v + 1);
  }, []);

  const handleJumpToAnchor = useCallback((anchor: NoteAnchor) => {
    focusNonceRef.current += 1;
    setFocusRequest({ anchor, nonce: focusNonceRef.current });
  }, []);

  const handleSelectionDetailChange = useCallback((detail: ViewerSelectionDetail) => {
    setSelectionDetail(detail);
    if (detail?.text) {
      setSelectedText(detail.text);
    } else if (detail === null) {
      setSelectedText('');
    }
  }, []);

  const showNoteToast = useCallback((message: string, canOpenNotes = true) => {
    if (noteToastTimerRef.current !== null) {
      window.clearTimeout(noteToastTimerRef.current);
    }
    setNoteToast({ message, canOpenNotes });
    noteToastTimerRef.current = window.setTimeout(() => {
      noteToastTimerRef.current = null;
      setNoteToast(null);
    }, 2500);
  }, []);

  const handleQuickAddExcerpt = useCallback(async () => {
    if (!selectionDetail || selectionDetail.text.trim().length < 2 || quickSavingNote) return;
    const cleanText = selectionDetail.text.trim();
    const anchor: NoteAnchor = {
      ...selectionDetail.anchor,
      type: 'selection',
      quote: cleanText.slice(0, 400)
    };
    setQuickSavingNote(true);
    try {
      await api.notes.create({
        documentId: currentDocRef.current.id,
        title: buildQuickExcerptTitle(selectionDetail),
        content: cleanText,
        anchor
      });
      setSelectionDetail(null);
      setSelectedText('');
      try {
        window.getSelection()?.removeAllRanges();
      } catch {
        // ignore
      }
      setNotesRefreshTick((t) => t + 1);
      setNotesCount((c) => c + 1);
      bumpNotesRevision();
      showNoteToast('已加入笔记摘要', true);
    } catch {
      showNoteToast('保存笔记摘要失败', false);
    } finally {
      setQuickSavingNote(false);
    }
  }, [selectionDetail, quickSavingNote, bumpNotesRevision, showNoteToast]);

  const handleAnnotateSelection = useCallback(() => {
    if (!selectionDetail || selectionDetail.text.trim().length < 2) return;
    draftNonceRef.current += 1;
    setPendingAnnotateDraft({
      detail: selectionDetail,
      nonce: draftNonceRef.current
    });
    setSelectionDetail(null);
    handleSelectDrawerTab('notes');
  }, [selectionDetail, handleSelectDrawerTab]);

  // Compute clamped floating capsule coordinates inside viewerWrapRef
  const selectionCapsuleStyle = useMemo(() => {
    if (!selectionDetail || selectionDetail.text.trim().length < 2) return null;
    const wrapEl = viewerWrapRef.current;
    if (!wrapEl || !selectionDetail.rect) {
      return {
        left: '50%',
        bottom: 20,
        transform: 'translateX(-50%)'
      } as const;
    }
    const wrapRect = wrapEl.getBoundingClientRect();
    const capsuleWidth = 248;
    const capsuleHeight = 36;
    const pad = 12;

    const selCenterX =
      selectionDetail.rect.left - wrapRect.left + selectionDetail.rect.width / 2;
    const rawLeft = selCenterX - capsuleWidth / 2;
    const clampedLeft = Math.max(
      pad,
      Math.min(Math.max(pad, wrapRect.width - capsuleWidth - pad), rawLeft)
    );

    const selTopRel = selectionDetail.rect.top - wrapRect.top;
    const selBottomRel = selectionDetail.rect.bottom - wrapRect.top;
    const preferredTop =
      selTopRel >= capsuleHeight + 16 ? selTopRel - capsuleHeight - 10 : selBottomRel + 10;
    const clampedTop = Math.max(
      10,
      Math.min(Math.max(10, wrapRect.height - capsuleHeight - 12), preferredTop)
    );

    return {
      left: Math.round(clampedLeft),
      top: Math.round(clampedTop)
    } as const;
  }, [selectionDetail]);

  const handleToolbarSlotsChange = useCallback(
    (slots: ViewerToolbarSlots | null) => {
      const docId = currentDoc.id;
      setViewerSlotEntry((prev) => {
        if (slots === null && prev && prev.docId !== docId) {
          return prev;
        }
        return { docId, slots };
      });
    },
    [currentDoc.id]
  );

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

  const showFocusCapsule = useCallback(() => {
    if (capsuleHideTimerRef.current !== null) {
      window.clearTimeout(capsuleHideTimerRef.current);
      capsuleHideTimerRef.current = null;
    }
    setFocusCapsuleVisible(true);
  }, []);

  const scheduleHideFocusCapsule = useCallback(() => {
    if (capsuleHideTimerRef.current !== null) {
      window.clearTimeout(capsuleHideTimerRef.current);
    }
    capsuleHideTimerRef.current = window.setTimeout(() => {
      capsuleHideTimerRef.current = null;
      setFocusCapsuleVisible(false);
    }, 320);
  }, []);

  const activeViewerSlots =
    currentDoc.linkStatus !== 'missing' && viewerSlotEntry?.docId === currentDoc.id
      ? viewerSlotEntry.slots
      : null;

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
      onSelectionDetailChange: handleSelectionDetailChange,
      onReadError: handleReadError,
      onToolbarSlotsChange: handleToolbarSlotsChange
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
      case 'image':
        return <ImageViewer {...commonProps} />;
      default:
        return <TxtViewer {...commonProps} />;
    }
  };

  return (
    <div className="relative flex h-full min-h-0 flex-col bg-slate-50">
      {/* Unified Single-Row 36px Reader Toolbar (completely hidden in True Focus Mode -> 0px) */}
      {!effectiveFocusMode && (
        <ReaderToolbar
          doc={currentDoc}
          isSplitView={isSplitView}
          focusMode={effectiveFocusMode}
          activeDrawerTab={activeDrawerTab}
          notesCount={notesCount}
          viewerSlots={activeViewerSlots}
          onToggleFocusMode={handleToggleFocusMode}
          onToggleDrawer={handleToggleDrawer}
          onRefreshContent={handleRefreshContent}
          onDocumentUpdated={handleDocUpdated}
          onRequestSplit={onRequestSplit}
          onClosePane={onClosePane}
        />
      )}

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
        <div ref={viewerWrapRef} className="relative min-w-0 flex-1 overflow-hidden">
          {renderViewer()}

          {/* Floating Selection Excerpt Action Capsule */}
          {selectionDetail &&
            selectionDetail.text.trim().length >= 2 &&
            currentDoc.linkStatus !== 'missing' &&
            selectionCapsuleStyle && (
              <div
                style={selectionCapsuleStyle}
                onMouseDown={(e) => e.preventDefault()}
                className="absolute z-30 flex items-center gap-1 rounded-full border border-slate-200/95 bg-white/95 p-1 text-xs shadow-lg ring-1 ring-slate-900/5 backdrop-blur-md"
              >
                <button
                  type="button"
                  disabled={quickSavingNote}
                  onClick={() => void handleQuickAddExcerpt()}
                  className="inline-flex items-center gap-1 rounded-full bg-amber-500 px-2.5 py-1 text-[11px] font-medium text-white shadow-2xs transition hover:bg-amber-600 disabled:opacity-55"
                  title="一键摘录所选段落并记录精确位置"
                >
                  {quickSavingNote ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <BookmarkPlus className="h-3 w-3" />
                  )}
                  <span>加入笔记摘要</span>
                </button>
                <button
                  type="button"
                  disabled={quickSavingNote}
                  onClick={handleAnnotateSelection}
                  className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium text-slate-700 transition hover:bg-slate-100 hover:text-slate-900 disabled:opacity-55"
                  title="打开笔记抽屉，为该摘录写批注"
                >
                  <MessageSquarePlus className="h-3 w-3 text-indigo-600" />
                  <span>摘录并写批注</span>
                </button>
              </div>
            )}

          {/* Non-blocking Quick-Save Toast */}
          {noteToast && (
            <div className="absolute bottom-5 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 rounded-full border border-amber-200 bg-slate-900/95 px-3.5 py-1.5 text-xs text-white shadow-lg backdrop-blur-xs">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-amber-400" />
              <span>{noteToast.message}</span>
              {noteToast.canOpenNotes && (
                <>
                  <span className="text-slate-500">·</span>
                  <button
                    type="button"
                    onClick={() => {
                      setNoteToast(null);
                      handleSelectDrawerTab('notes');
                    }}
                    className="font-medium text-amber-300 underline-offset-2 transition hover:text-amber-200 hover:underline"
                  >
                    查看
                  </button>
                </>
              )}
            </div>
          )}

          {/* True Focus Mode: 10px Top-Center Hover Trigger Strip + Minimal Translucent Handle + Floating Action Capsule */}
          {effectiveFocusMode && (
            <div className="pointer-events-none absolute top-0 left-1/2 z-40 flex w-[380px] max-w-[92%] -translate-x-1/2 flex-col items-center">
              {/* 10px transparent hover trigger band + tiny almost-invisible indicator bar */}
              <div
                onMouseEnter={showFocusCapsule}
                onMouseLeave={scheduleHideFocusCapsule}
                className="pointer-events-auto flex h-2.5 w-full cursor-pointer items-center justify-center"
                title="移至顶部展开专注模式控制栏"
              >
                <span
                  className={`h-1 w-11 rounded-full transition-all duration-200 ${
                    focusCapsuleVisible
                      ? 'bg-indigo-400/70 opacity-0'
                      : 'bg-slate-400/35 opacity-60 hover:bg-slate-500/60 hover:opacity-100'
                  }`}
                />
              </div>

              {/* Sliding Floating Action Capsule */}
              <div
                onMouseEnter={showFocusCapsule}
                onMouseLeave={scheduleHideFocusCapsule}
                onFocus={showFocusCapsule}
                onBlur={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                    scheduleHideFocusCapsule();
                  }
                }}
                className={`flex items-center gap-1 rounded-full border border-slate-200/90 bg-white/95 px-2 py-1 text-xs text-slate-700 shadow-lg backdrop-blur-md transition-all duration-200 ${
                  focusCapsuleVisible
                    ? 'pointer-events-auto translate-y-0.5 opacity-100'
                    : 'pointer-events-none -translate-y-4 opacity-0'
                }`}
              >
                <button
                  type="button"
                  onClick={handleToggleFocusMode}
                  className="inline-flex items-center gap-1 rounded-full bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-white transition hover:bg-slate-800"
                  title="退出专注模式 (Esc)"
                >
                  <Minimize2 className="h-3 w-3" />
                  <span>退出专注</span>
                  <span className="text-[10px] text-slate-300">(Esc)</span>
                </button>

                <span className="h-3.5 w-px bg-slate-200" aria-hidden="true" />

                <button
                  type="button"
                  onClick={handleRefreshContent}
                  className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
                  title="重新读取磁盘最新文件"
                >
                  <RefreshCw className="h-3 w-3" />
                  <span>刷新</span>
                </button>

                <button
                  type="button"
                  disabled={markingDone || currentDoc.status === 'done'}
                  onClick={() => void handleMarkAsDone()}
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-medium transition disabled:cursor-default ${
                    currentDoc.status === 'done'
                      ? 'bg-emerald-50 text-emerald-700'
                      : 'text-slate-600 hover:bg-emerald-50 hover:text-emerald-700'
                  }`}
                  title={currentDoc.status === 'done' ? '文档已标记为已读' : '一键标记为已读'}
                >
                  {markingDone ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <CheckCircle2 className="h-3 w-3" />
                  )}
                  <span>{currentDoc.status === 'done' ? '已读' : '标为已读'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleToggleDrawer}
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-medium transition ${
                    activeDrawerTab !== null
                      ? 'bg-indigo-50 text-indigo-700'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                  title={activeDrawerTab !== null ? '收起知识抽屉' : '呼出知识抽屉'}
                >
                  <PanelRight className="h-3 w-3" />
                  <span>知识抽屉</span>
                  {notesCount > 0 && (
                    <span className="rounded-full bg-amber-500 px-1.5 text-[10px] font-semibold leading-tight text-white tabular-nums">
                      {notesCount > 99 ? '99+' : notesCount}
                    </span>
                  )}
                </button>
              </div>
            </div>
          )}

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
            selectionDetail={selectionDetail}
            pendingAnnotateDraft={pendingAnnotateDraft}
            notesRefreshTick={notesRefreshTick + notesRevision}
            onSelectTab={handleSelectDrawerTab}
            onClose={() => setActiveDrawerTab(null)}
            onClearSelectedText={() => {
              setSelectedText('');
              setSelectionDetail(null);
            }}
            onClearAnnotateDraft={() => setPendingAnnotateDraft(null)}
            onNotesCountChange={setNotesCount}
            onJumpToAnchor={handleJumpToAnchor}
            onDocumentUpdated={handleDocUpdated}
            onOpenDocument={onOpenDocument}
          />
        )}
      </div>
    </div>
  );
}
