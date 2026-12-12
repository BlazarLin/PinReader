import type { ReactNode } from 'react';
import type { DocumentRecord, NoteAnchor, ProgressType, ReadingProgress } from '@shared/types';

export interface ViewerProgressUpdate {
  progressType: ProgressType;
  progress: ReadingProgress;
  /** True when triggered by explicit user interaction (scroll, page turn, jump) rather than initial restore. */
  userInteracted: boolean;
}

export interface ViewerFocusRequest {
  anchor: NoteAnchor;
  /** Monotonic counter so clicking the same anchor twice still scrolls to it. */
  nonce: number;
}

export interface ViewerToolbarMenuContext {
  closeMenu: () => void;
}

export interface ViewerToolbarSlots {
  /** Compact inline micro-controls rendered inside the single-row 36px ReaderToolbar. */
  inlineControls?: ReactNode;
  /** Format-specific menu items rendered inside the ReaderToolbar `···` overflow menu. */
  extraMenuContent?: (ctx: ViewerToolbarMenuContext) => ReactNode;
}

export interface ViewerSelectionRect {
  top: number;
  left: number;
  bottom: number;
  width: number;
  height: number;
}

export type ViewerSelectionDetail = {
  text: string;
  anchor: NoteAnchor;
  rect?: ViewerSelectionRect;
} | null;

export interface ViewerCommonProps {
  doc: DocumentRecord;
  /** Increment to force re-reading the document content from disk. */
  reloadVersion?: number;
  /** Jump/focus target requested either on initial open or from a note anchor click. */
  focusRequest?: ViewerFocusRequest | null;
  /** Compact layout hint when rendered in a narrow split pane. */
  isSplitView?: boolean;
  /** Called whenever reading position changes. */
  onProgressChange?: (update: ViewerProgressUpdate) => void;
  /** Called when the user selects text inside the viewer (useful for notes & AI Q&A). */
  onSelectionChange?: (selectedText: string) => void;
  /** Called with rich selection metadata (anchor + viewport rect) for floating excerpt actions. */
  onSelectionDetailChange?: (detail: ViewerSelectionDetail) => void;
  /** Called when the viewer encounters a read/render error (e.g. missing file on disk). */
  onReadError?: (message: string) => void;
  /** Registers viewer-specific inline controls and overflow menu extensions into ReaderToolbar. */
  onToolbarSlotsChange?: (slots: ViewerToolbarSlots | null) => void;
}
