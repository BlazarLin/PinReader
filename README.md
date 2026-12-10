# DocWorkbench — 文档管理工作台

面向开发、技术与需求文档的本地桌面管理与阅读工作台（Windows 优先），基于 **Electron + Vite + React + TypeScript + SQLite (FTS5)** 构建。

## 核心能力

- **跨目录零冗余管控**：支持从 Windows 资源管理器直接拖拽 `.md` / `.html` / `.pdf` / `.txt` 文件或整个文件夹入库，默认原路径引用并标记为「待读」，同时支持按需「收纳托管」复制至工作台私有存储区。
- **工作台主页与阅读流转**：直观展示「正在阅读（断点续读）」与「待读队列」，支持 `待读 → 阅读中 → 已读 → 常驻参考 / 归档` 状态流转与多维分类/标签筛选。
- **统一多格式内置阅读器**：
  - Markdown：GFM 表格、代码高亮、Mermaid 图表、同目录本地相对图片、TOC 大纲
  - HTML：基于 `local-doc://` 只读安全协议与沙箱隔离，完整加载同目录 CSS/JS/图片
  - PDF：基于 PDF.js 内置渲染、缩放、大纲与精确页码记忆
  - TXT：等宽/阅读排版、行号与滚动位置记忆
- **P0–P2 全量能力**：阅读进度持久化、源文件变更与失链检测/批量重定位、外部工具联动、文档级笔记与定位摘录、SQLite FTS5 全文检索、双栏分屏对照与会话恢复、目录自动监听、文档双向关联与版本快照 Diff、可选 AI 速读/分诊/划词问答（支持 OpenAI 兼容及 Ollama 本地模型）。

## 快速开始

```bash
npm install
npm run dev          # 启动开发模式
npm run typecheck    # TypeScript 类型检查
npm run build        # 构建 Electron 主进程、Preload 与渲染进程
npm test             # 运行 Vitest 单元测试
npm run package:win  # 打包 Windows 桌面安装包/绿色版
```

## 数据目录与迁移

- 开发版（`npm run dev`）与打包安装版统一默认使用 `%APPDATA%\doc-workbench\` 作为数据目录（仍支持通过 `--user-data-dir=<path>` 命令行参数显式覆盖），安装或升级打包版后可直接无缝续用已有数据。
- 仅当需要换电脑迁移数据时，复制 `%APPDATA%\doc-workbench\workbench.db` 与可选的 `managed-docs/` 目录即可。

## 文档

- 架构与模块边界说明：[docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md)
