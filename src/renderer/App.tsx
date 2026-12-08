import { BookOpen, FolderInput, Layers } from 'lucide-react';
import { SUPPORTED_EXTENSIONS } from '@shared/types';
import { api } from '@renderer/lib/api';

export function App() {
  return (
    <div className="flex h-full flex-col items-center justify-center bg-slate-50 p-8 text-slate-800">
      <div className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <div className="mb-4 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-600 text-white">
            <BookOpen className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-xl font-semibold">DocWorkbench 文档管理工作台</h1>
            <p className="text-sm text-slate-500">M0 工程底座与 IPC 共享契约已就绪</p>
          </div>
        </div>

        <div className="space-y-2 rounded-xl bg-slate-50 p-4 text-sm text-slate-600">
          <div className="flex items-center gap-2">
            <FolderInput className="h-4 w-4 text-blue-600" />
            <span>支持格式：{SUPPORTED_EXTENSIONS.join(' / ')}</span>
          </div>
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-blue-600" />
            <span>运行平台：{api.platform()}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
