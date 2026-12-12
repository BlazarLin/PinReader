# PinReader 系统架构与模块边界

## 1. 技术栈选型

- **桌面壳与构建**：Electron + `electron-vite` + TypeScript
- **前端界面**：React + Tailwind CSS + Zustand + Lucide Icons
- **多格式渲染**：`markdown-it` + `highlight.js` + `mermaid` + `pdfjs-dist` + `diff`
- **本地存储与检索**：SQLite + FTS5 全文检索（开发版与打包安装版统一默认沿用 `%APPDATA%\doc-workbench\workbench.db` 以保留历史用户数据零迁移兼容，可通过 `--user-data-dir` 命令行参数覆盖；换电脑迁移时仅需复制 `workbench.db` 与可选的 `managed-docs/` 目录）
- **文件监听**：`chokidar`
- **单元测试**：Vitest

## 2. 进程与目录边界

本仓库按清晰的职责边界划分为 4 个源码域，便于按功能模块并行演进与单功能 Commit 提交：

```text
src/
├── shared/                   # 跨进程共享契约（所有领域只读消费，避免随意改动）
│   ├── types.ts              # P0–P2 全量领域模型定义
│   └── ipc.ts                # 强类型 IPC Channel 常量与请求/响应契约
├── preload/                  # 安全桥接层（contextIsolation: true）
│   ├── index.ts              # 暴露 window.workbench API 与 webUtils.getPathForFile
│   └── index.d.ts            # 全局类型声明
├── main/                     # Electron 主进程（Node / 系统权限层）
│   ├── index.ts              # 窗口生命周期、启动引导、协议与 IPC 注册入口
│   ├── db/                   # SQLite 初始化、Schema 迁移、FTS5 与全部 Repository
│   ├── protocol/             # local-doc:// 只读安全协议与路径穿越防护
│   ├── services/             # 业务服务：入库、健康巡检、全文索引、监听、快照、AI
│   └── ipc/                  # 按领域拆分的 IPC Handler 注册
└── renderer/                 # React 前端应用（纯沙箱渲染层）
    ├── lib/                  # api.ts（window.workbench 封装）与通用工具
    ├── stores/               # Zustand 状态管理（文档库、工作区 Tabs/分屏、设置）
    ├── components/           # 工作台通用 UI（侧栏、卡片、拖拽蒙层、检索面板、弹窗）
    ├── pages/                # HomeDashboard / ReaderWorkspace / Settings 等视图
    └── viewers/              # MarkdownViewer / HtmlViewer / PdfViewer / TxtViewer / DiffViewer
```

## 3. 安全与资源加载策略

1. **原路径引用优先 + 按需收纳托管**：入库默认仅保存规范化绝对路径（Windows 下同时保存小写 `normalized_path` 防重），不修改源文件；当用户触发「收纳托管」时，将文件复制到 `%APPDATA%\doc-workbench\managed-docs\<docId>\` 并切换 `storageMode = 'managed'`。
2. **自定义只读协议 `local-doc://`**：
   - 格式：`local-doc://<docId>/<relativePath>`
   - 主进程根据 `docId` 查询已登记文档所在目录，严格校检目标路径不逃逸文档根目录（或明确允许的相对边界），禁止渲染进程直接以 `file://` 访问全盘。
   - 完整支持本地 HTML 同目录相对 CSS/JS/图片及 Markdown 本地图片加载。
3. **Preload 最小权限**：渲染进程禁用 `nodeIntegration`，开启 `contextIsolation`，通过 `webUtils.getPathForFile(file)` 安全获取拖拽文件的真实磁盘路径。

## 4. 数据模型与 FTS5 索引（`src/main/db/`）

- `documents`：文档元数据、存储模式、分类、阅读状态、阅读进度、文件指纹（`file_size`/`file_mtime_ms`/`content_hash`）、链状态（`ok`/`missing`/`modified`）及摘要。
- `tags` & `document_tags`：多对多标签管理。
- `reading_notes`：文档级笔记与带锚点定位（页码/标题/滚动位置）的摘录条目。
- `watch_folders`：自动监听目录配置（默认分类、是否递归、启停状态）。
- `document_links`：文档间关联关系（如 `requirement` ↔ `design` ↔ `implementation` ↔ `reference`）。
- `document_snapshots`：MD/HTML/TXT 版本快照存储，用于历史 Diff 对比。
- `app_settings`：KV 配置（窗口与会话 Tabs/分屏恢复、外部编辑器、AI 接口配置）。
- `documents_fts`：SQLite FTS5 虚拟表，索引标题、路径、标签、笔记与抽取的正文文本，支持毫秒级全文检索与高亮摘要片段。

## 5. 功能模块分工边界（并行开发约定）

- **底座（M0）**：`src/shared/*`、`src/preload/*`、`src/main/index.ts`、`src/main/db/*`、`src/renderer/lib/api.ts`。
- **后端服务流（`backend-services`）**：`src/main/protocol/*`、`src/main/services/*`、`src/main/ipc/*`（接入 `src/main/db/` 与 `src/shared/`）。
- **工作台界面流（`ui-workbench`）**：`src/renderer/stores/*`、`src/renderer/pages/*`、`src/renderer/components/*`（消费 `src/renderer/lib/api.ts`）。
- **多格式阅读器流（`ui-viewers`）**：`src/renderer/viewers/*`（提供统一 props 契约的 MD/HTML/PDF/TXT/Diff/Notes/AI 面板组件）。
