import { useEffect, useRef, useState } from 'react';
import { FileUp, FolderInput } from 'lucide-react';
import { api } from '@renderer/lib/api';
import { IMAGE_EXTENSIONS, SUPPORTED_EXTENSIONS } from '@shared/types';
import { useWorkbenchStore } from '@renderer/stores/workbenchStore';

const IMAGE_EXT_SET = new Set<string>(IMAGE_EXTENSIONS);

function hasFilePayload(event: DragEvent): boolean {
  const types = event.dataTransfer?.types;
  if (!types) return false;
  return Array.from(types).includes('Files');
}

export function DragDropOverlay() {
  const [dragging, setDragging] = useState(false);
  const dragDepthRef = useRef(0);

  const ingestPaths = useWorkbenchStore((s) => s.ingestPaths);
  const openFolderImportForPath = useWorkbenchStore((s) => s.openFolderImportForPath);
  const pushToast = useWorkbenchStore((s) => s.pushToast);

  useEffect(() => {
    const onDragEnter = (e: DragEvent) => {
      if (!hasFilePayload(e)) return;
      e.preventDefault();
      dragDepthRef.current += 1;
      setDragging(true);
    };

    const onDragOver = (e: DragEvent) => {
      if (!hasFilePayload(e)) return;
      e.preventDefault();
      if (e.dataTransfer) {
        e.dataTransfer.dropEffect = 'copy';
      }
    };

    const onDragLeave = (e: DragEvent) => {
      if (!hasFilePayload(e)) return;
      e.preventDefault();
      dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
      if (dragDepthRef.current === 0) {
        setDragging(false);
      }
    };

    const onDrop = async (e: DragEvent) => {
      if (!hasFilePayload(e)) return;
      e.preventDefault();
      dragDepthRef.current = 0;
      setDragging(false);

      const dt = e.dataTransfer;
      if (!dt || dt.files.length === 0) return;

      const filePaths: string[] = [];
      const folderPaths: string[] = [];

      const items = dt.items ? Array.from(dt.items) : [];
      const files = Array.from(dt.files);

      for (let i = 0; i < files.length; i += 1) {
        const file = files[i];
        let realPath = '';
        try {
          realPath = api.getPathForFile(file);
        } catch {
          realPath = (file as File & { path?: string }).path ?? '';
        }
        if (!realPath) continue;

        const item = items[i];
        const entry =
          item && typeof item.webkitGetAsEntry === 'function' ? item.webkitGetAsEntry() : null;

        if (entry?.isDirectory) {
          folderPaths.push(realPath);
        } else {
          filePaths.push(realPath);
        }
      }

      if (filePaths.length === 0 && folderPaths.length === 0) {
        pushToast({
          tone: 'warning',
          title: '未能读取拖入文件的本地路径',
          description: '请从本地文件资源管理器拖入文件或文件夹'
        });
        return;
      }

      if (folderPaths.length > 0) {
        // Open recursive folder import modal for the dropped folder
        void openFolderImportForPath(folderPaths[0]);
      }

      if (filePaths.length > 0) {
        await ingestPaths(filePaths);
      }
    };

    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);

    return () => {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, [ingestPaths, openFolderImportForPath, pushToast]);

  if (!dragging) return null;

  return (
    <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-slate-900/25 p-6 backdrop-blur-[2px]">
      <div className="wb-modal-enter flex w-full max-w-lg flex-col items-center rounded-3xl border-2 border-dashed border-indigo-500 bg-white/95 px-10 py-12 text-center shadow-2xl">
        <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600 ring-8 ring-indigo-50/60">
          <FileUp className="h-8 w-8" />
        </div>
        <h2 className="text-lg font-semibold text-slate-900">松开即可入库到工作台</h2>
        <p className="mt-2 text-sm text-slate-600">
          支持 <span className="font-medium text-slate-800">MD / HTML / PDF / TXT / 图片（PNG/BMP/SVG/JPG 等）</span>
          <br />
          单个或多个文件将加入<span className="font-medium text-amber-700">「待读队列」</span>，拖入文件夹将自动递归扫描
        </p>

        <div className="mt-5 flex flex-wrap items-center justify-center gap-1.5">
          {SUPPORTED_EXTENSIONS.map((ext) => {
            const isImg = IMAGE_EXT_SET.has(ext);
            return (
              <span
                key={ext}
                className={`rounded-md border px-2 py-0.5 font-mono text-xs font-medium ${
                  isImg
                    ? 'border-teal-200/80 bg-teal-50/80 text-teal-700'
                    : 'border-indigo-100 bg-indigo-50/70 text-indigo-700'
                }`}
              >
                {ext}
              </span>
            );
          })}
        </div>

        <div className="mt-4 inline-flex items-center gap-1.5 text-xs text-slate-400">
          <FolderInput className="h-3.5 w-3.5" />
          <span>默认仅记录磁盘链接，不移动或篡改原文件</span>
        </div>
      </div>
    </div>
  );
}
