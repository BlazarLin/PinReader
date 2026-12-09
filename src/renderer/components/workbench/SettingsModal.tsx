import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  PlugZap,
  Settings,
  Sparkles,
  Terminal,
  X,
  XCircle
} from 'lucide-react';
import { api } from '@renderer/lib/api';
import type { AiConfig, AiProvider, DocumentCategory } from '@shared/types';
import { useWorkbenchStore } from '@renderer/stores/workbenchStore';
import { CATEGORY_OPTIONS } from './docMeta';

const EDITOR_PRESETS = [
  { label: 'VS Code', cmd: 'code' },
  { label: 'Cursor', cmd: 'cursor' },
  { label: 'Notepad++', cmd: 'notepad++' },
  { label: '记事本', cmd: 'notepad' }
];

export function SettingsModal() {
  const open = useWorkbenchStore((s) => s.settingsModalOpen);
  const settings = useWorkbenchStore((s) => s.settings);
  const setSettingsModalOpen = useWorkbenchStore((s) => s.setSettingsModalOpen);
  const updateSettings = useWorkbenchStore((s) => s.updateSettings);

  const [externalEditorCommand, setExternalEditorCommand] = useState(
    settings.externalEditorCommand
  );
  const [defaultCategory, setDefaultCategory] = useState<DocumentCategory>(
    settings.defaultCategory
  );
  const [autoSnapshotOnModify, setAutoSnapshotOnModify] = useState(
    settings.autoSnapshotOnModify
  );
  const [autoCollapseSidebarOnRead, setAutoCollapseSidebarOnRead] = useState(
    settings.autoCollapseSidebarOnRead ?? true
  );
  const [ai, setAi] = useState<AiConfig>(settings.ai);
  const [showApiKey, setShowApiKey] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);

  useEffect(() => {
    if (!open) return;
    setExternalEditorCommand(settings.externalEditorCommand);
    setDefaultCategory(settings.defaultCategory);
    setAutoSnapshotOnModify(settings.autoSnapshotOnModify);
    setAutoCollapseSidebarOnRead(settings.autoCollapseSidebarOnRead ?? true);
    setAi({ ...settings.ai });
    setShowApiKey(false);
    setTestResult(null);
  }, [open, settings]);

  if (!open) return null;

  const handleProviderChange = (provider: AiProvider) => {
    setTestResult(null);
    if (provider === 'ollama') {
      setAi((prev) => ({
        ...prev,
        provider,
        baseUrl:
          prev.baseUrl === 'https://api.openai.com/v1' || !prev.baseUrl
            ? 'http://localhost:11434/v1'
            : prev.baseUrl,
        model: prev.model === 'gpt-4o-mini' || !prev.model ? 'qwen2.5:7b' : prev.model
      }));
    } else {
      setAi((prev) => ({
        ...prev,
        provider,
        baseUrl:
          prev.baseUrl === 'http://localhost:11434/v1' || !prev.baseUrl
            ? 'https://api.openai.com/v1'
            : prev.baseUrl,
        model: prev.model === 'qwen2.5:7b' || !prev.model ? 'gpt-4o-mini' : prev.model
      }));
    }
  };

  const handleTestConnection = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await api.ai.testConnection(ai);
      setTestResult(res);
    } catch (error) {
      setTestResult({
        ok: false,
        message: error instanceof Error ? error.message : '连接测试失败'
      });
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const saved = await updateSettings({
        externalEditorCommand: externalEditorCommand.trim() || 'code',
        defaultCategory,
        autoSnapshotOnModify,
        autoCollapseSidebarOnRead,
        ai: {
          ...ai,
          baseUrl: ai.baseUrl.trim(),
          model: ai.model.trim()
        }
      });
      if (saved) {
        setSettingsModalOpen(false);
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      onClick={() => setSettingsModalOpen(false)}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4 backdrop-blur-[2px]"
    >
      <form
        onSubmit={(e) => void handleSave(e)}
        onClick={(e) => e.stopPropagation()}
        className="wb-modal-enter flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200/80 px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 text-slate-700">
              <Settings className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">工作台设置与 AI 配置</h2>
              <p className="mt-0.5 text-xs text-slate-500">
                完全本地优先，AI 能力默认关闭且零侵入，按需启用
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setSettingsModalOpen(false)}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 space-y-6 overflow-y-auto px-5 py-4">
          {/* General Settings */}
          <section className="space-y-4">
            <div className="flex items-center gap-2 text-xs font-semibold tracking-wider text-slate-500 uppercase">
              <Terminal className="h-3.5 w-3.5 text-indigo-500" />
              常规工作台偏好
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700">
                外部编辑器启动命令
              </label>
              <input
                type="text"
                value={externalEditorCommand}
                onChange={(e) => setExternalEditorCommand(e.target.value)}
                placeholder="例如: code 或 C:\Program Files\...\Code.exe"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-800 outline-none focus:border-indigo-400"
              />
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                <span className="text-[11px] text-slate-400">快捷填入：</span>
                {EDITOR_PRESETS.map((preset) => (
                  <button
                    key={preset.cmd}
                    type="button"
                    onClick={() => setExternalEditorCommand(preset.cmd)}
                    className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] text-slate-600 hover:border-indigo-300 hover:text-indigo-700"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-3">
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700">
                  新入库文档默认分类
                </label>
                <select
                  value={defaultCategory}
                  onChange={(e) => setDefaultCategory(e.target.value as DocumentCategory)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 outline-none focus:border-indigo-400"
                >
                  {CATEGORY_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5">
                  <div>
                    <div className="text-xs font-medium text-slate-800">变更时自动快照</div>
                    <div className="text-[11px] text-slate-400">便于后续查看行级 Diff</div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={autoSnapshotOnModify}
                    onClick={() => setAutoSnapshotOnModify((v) => !v)}
                    className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition ${
                      autoSnapshotOnModify ? 'bg-indigo-600' : 'bg-slate-300'
                    }`}
                  >
                    <span
                      className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition ${
                        autoSnapshotOnModify ? 'translate-x-4.5' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>

                <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5">
                  <div>
                    <div className="text-xs font-medium text-slate-800">阅读态自动收起侧边栏</div>
                    <div className="text-[11px] text-slate-400">
                      阅读时释放横向空间，按 Ctrl+B 浮层呼出
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={autoCollapseSidebarOnRead}
                    onClick={() => setAutoCollapseSidebarOnRead((v) => !v)}
                    className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition ${
                      autoCollapseSidebarOnRead ? 'bg-indigo-600' : 'bg-slate-300'
                    }`}
                  >
                    <span
                      className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition ${
                        autoCollapseSidebarOnRead ? 'translate-x-4.5' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>
              </div>
            </div>
          </section>

          <hr className="border-slate-100" />

          {/* Optional AI Speed-Read Settings */}
          <section className="space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-indigo-500" />
                <div>
                  <div className="text-sm font-semibold text-slate-900">
                    可选 AI 速读与问答助手
                  </div>
                  <p className="text-[11px] text-slate-400">
                    关闭状态下不产生任何外部网络请求；开启后支持摘要提炼与选区问答
                  </p>
                </div>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={ai.enabled}
                onClick={() => setAi((prev) => ({ ...prev, enabled: !prev.enabled }))}
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition ${
                  ai.enabled ? 'bg-indigo-600' : 'bg-slate-300'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition ${
                    ai.enabled ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            <div
              className={`space-y-3.5 rounded-2xl border p-4 transition ${
                ai.enabled
                  ? 'border-indigo-200/80 bg-indigo-50/20'
                  : 'border-slate-200/70 bg-slate-50/60 opacity-65'
              }`}
            >
              {/* Provider selector */}
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700">模型服务商</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={!ai.enabled}
                    onClick={() => handleProviderChange('openai')}
                    className={`rounded-xl border px-3 py-2 text-left text-xs transition ${
                      ai.provider === 'openai'
                        ? 'border-indigo-500 bg-white font-semibold text-indigo-700 shadow-2xs'
                        : 'border-slate-200 bg-white/70 text-slate-600 hover:border-slate-300'
                    }`}
                  >
                    <div>OpenAI 兼容接口</div>
                    <div className="mt-0.5 text-[10px] font-normal text-slate-400">
                      OpenAI / DeepSeek / 通义 / 中转代理
                    </div>
                  </button>
                  <button
                    type="button"
                    disabled={!ai.enabled}
                    onClick={() => handleProviderChange('ollama')}
                    className={`rounded-xl border px-3 py-2 text-left text-xs transition ${
                      ai.provider === 'ollama'
                        ? 'border-indigo-500 bg-white font-semibold text-indigo-700 shadow-2xs'
                        : 'border-slate-200 bg-white/70 text-slate-600 hover:border-slate-300'
                    }`}
                  >
                    <div>Ollama 本地模型</div>
                    <div className="mt-0.5 text-[10px] font-normal text-slate-400">
                      纯本地离线推理，无需 API Key
                    </div>
                  </button>
                </div>
              </div>

              {/* Base URL & Model */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-slate-700">Base URL</label>
                  <input
                    type="text"
                    disabled={!ai.enabled}
                    value={ai.baseUrl}
                    onChange={(e) => setAi((prev) => ({ ...prev, baseUrl: e.target.value }))}
                    placeholder={
                      ai.provider === 'ollama'
                        ? 'http://localhost:11434/v1'
                        : 'https://api.openai.com/v1'
                    }
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs text-slate-800 outline-none focus:border-indigo-400 disabled:bg-slate-100"
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-medium text-slate-700">Model 名称</label>
                  <input
                    type="text"
                    disabled={!ai.enabled}
                    value={ai.model}
                    onChange={(e) => setAi((prev) => ({ ...prev, model: e.target.value }))}
                    placeholder={ai.provider === 'ollama' ? 'qwen2.5:7b' : 'gpt-4o-mini'}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs text-slate-800 outline-none focus:border-indigo-400 disabled:bg-slate-100"
                  />
                </div>
              </div>

              {/* API Key */}
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700">
                  API Key {ai.provider === 'ollama' && <span className="text-slate-400">（本地 Ollama 可留空）</span>}
                </label>
                <div className="relative">
                  <input
                    type={showApiKey ? 'text' : 'password'}
                    disabled={!ai.enabled}
                    value={ai.apiKey}
                    onChange={(e) => setAi((prev) => ({ ...prev, apiKey: e.target.value }))}
                    placeholder="sk-..."
                    className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pr-9 pl-3 font-mono text-xs text-slate-800 outline-none focus:border-indigo-400 disabled:bg-slate-100"
                  />
                  <button
                    type="button"
                    disabled={!ai.enabled}
                    onClick={() => setShowApiKey((v) => !v)}
                    className="absolute top-1/2 right-2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                  >
                    {showApiKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </button>
                </div>
              </div>

              {/* Test Connection */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  disabled={!ai.enabled || testing}
                  onClick={() => void handleTestConnection()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-white px-3 py-1.5 text-xs font-medium text-indigo-700 transition hover:bg-indigo-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {testing ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <PlugZap className="h-3.5 w-3.5" />
                  )}
                  测试连通性
                </button>

                {testResult && (
                  <span
                    className={`inline-flex items-center gap-1 text-xs font-medium ${
                      testResult.ok ? 'text-emerald-600' : 'text-rose-600'
                    }`}
                  >
                    {testResult.ok ? (
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    ) : (
                      <XCircle className="h-3.5 w-3.5" />
                    )}
                    <span className="max-w-[280px] truncate" title={testResult.message}>
                      {testResult.message}
                    </span>
                  </span>
                )}
              </div>
            </div>
          </section>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-slate-200/80 bg-slate-50/70 px-5 py-3.5">
          <button
            type="button"
            onClick={() => setSettingsModalOpen(false)}
            className="rounded-lg border border-slate-200 bg-white px-4 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
          >
            取消
          </button>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-1.5 text-xs font-medium text-white shadow-xs transition hover:bg-indigo-700 disabled:opacity-50"
          >
            {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            保存设置
          </button>
        </div>
      </form>
    </div>
  );
}
