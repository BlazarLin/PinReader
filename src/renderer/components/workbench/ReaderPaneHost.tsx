import {
  DocumentReaderPane,
  type DocumentReaderPaneProps
} from '@renderer/components/reader';
import { useWorkbenchStore } from '@renderer/stores/workbenchStore';

export type ReaderPaneHostProps = DocumentReaderPaneProps & {
  focusMode?: boolean;
  onToggleFocusMode?: () => void;
};

export type { DocumentReaderPaneProps };

export function ReaderPaneHost(props: ReaderPaneHostProps) {
  const readerFocusMode = useWorkbenchStore((s) => s.readerFocusMode);
  const toggleReaderFocusMode = useWorkbenchStore((s) => s.toggleReaderFocusMode);

  const focusMode = props.focusMode ?? readerFocusMode;
  const onToggleFocusMode = props.onToggleFocusMode ?? toggleReaderFocusMode;

  return (
    <DocumentReaderPane
      {...props}
      focusMode={focusMode}
      onToggleFocusMode={onToggleFocusMode}
    />
  );
}
