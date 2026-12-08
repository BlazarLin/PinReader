import {
  DocumentReaderPane,
  type DocumentReaderPaneProps
} from '@renderer/components/reader';

export type { DocumentReaderPaneProps };

export function ReaderPaneHost(props: DocumentReaderPaneProps) {
  return <DocumentReaderPane {...props} />;
}
