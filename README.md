简体中文 | [English](./README.en.md)

# PinReader

**PinReader** 是一款面向开发、技术与研究文档的本地桌面管理与阅读工作台（Windows 优先），基于 **Electron + Vite + React + TypeScript + SQLite (FTS5)** 构建。

> **核心理念：不搬运原文件，统一停靠取阅分散在各目录的本地文档。**  
> 你的项目文档、需求稿、技术调研、论文 PDF 和参考图片继续留在各自原本的仓库与文件夹中，PinReader 通过原路径轻量索引将它们「钉」进统一工作台，随时断点续读、划词记笔记、全文检索与对比回顾。

---

## 界面预览

### 1. 工作台主页（正在阅读 / 待读队列 / 全格式快筛）
直观展示「正在阅读」进度卡片、「待读队列」、支持 `MD / HTML / PDF / TXT / 图片` 的顶栏一键快筛与侧栏「全部笔记」计数。

![PinReader 工作台主页](./docs/screenshots/01-dashboard.png)

### 2. 70px 极薄单行阅读区 + 笔记抽屉与段落高亮跳转
阅读界面自动收起侧边栏并将顶部压缩至单行极薄工具条，原生支持本地 SVG 图表与代码高亮；右侧笔记抽屉点击「跳转原文」即可自动定位并高亮对应段落。

![PinReader 阅读区与笔记抽屉段落高亮](./docs/screenshots/02-reader-notes.png)

### 3. 双栏分屏对照阅读（PDF + HTML 报告）
任意两篇本地文档均可一键左右分屏并排查阅（支持拖拽调宽、50/50 均分与左右互换），高效对照规范 PDF 与性能评测 HTML 宽表报告。

![PinReader 双栏分屏对照阅读](./docs/screenshots/03-split-view.png)

### 4. 跨文档「全部笔记」管理中心
集中汇总全库所有文档的划词摘录与批注，支持关键词实时搜索、按文档/分类筛选、就地新增/编辑/删除，并一键「跳转原文」回溯上下文。

![PinReader 全部笔记管理中心](./docs/screenshots/04-notes-manager.png)

---

## 核心功能

- **拖拽入库，默认「待读」**：从 Windows 资源管理器直接拖拽 `.md` / `.html` / `.pdf` / `.txt` / 图片文件或整个文件夹入库，默认以原路径零冗余引用入库并自动标记为「待读」；也支持按需「收纳托管」，复制到工作台私有目录防止源文件被误删。
- **「正在读 / 待读」工作台主页**：主页直观区分「正在阅读（带精确断点续读）」与「待读队列」，支持 `待读 → 阅读中 → 已读 → 常驻参考 / 归档` 状态流转与按格式、分类、标签的多维筛选。
- **全格式统一内置阅读器**：
  - **Markdown**：GFM 表格、代码高亮、Mermaid 图表渲染、同目录本地相对图片与自动 TOC 目录大纲。
  - **HTML**：基于只读安全协议 `local-doc://` 与沙箱隔离，完整加载同目录 CSS / JS / 图片资源。
  - **PDF**：基于 PDF.js 内置渲染，支持平滑缩放、目录大纲与精确页码记忆。
  - **TXT**：等宽 / 阅读双模式排版、行号、页内查找与滚动位置记忆。
  - **图片**：原生高清预览、滚轮锚点缩放、平移与旋转查看。
- **极薄单行阅读条与真专注模式**：阅读界面采用极薄单行工具条最大化内容视口，支持一键进入「真专注模式」（隐藏侧边栏与多余壳层，全屏沉浸阅读）。
- **划词加入笔记摘要与段落高亮跳转**：阅读 Markdown / HTML / PDF / TXT 时划选正文即可一键加入笔记摘要，自动记录段落/页码/标题锚点；点击笔记条目即可快速回跳并高亮对应原文段落。
- **SQLite FTS5 全文检索**：毫秒级跨库检索标题、路径、标签、笔记与抽取的正文内容，带命中摘要高亮与直达跳转。
- **双栏分屏与会话恢复**：支持多标签页与双栏对照阅读，重启后自动恢复工作区会话与各文档阅读进度。
- **目录自动监听与失链巡检**：基于 `chokidar` 自动监听指定目录新增/变更文档；提供全库失链/修改巡检、一键批量重定位及外部编辑器联动。
- **双向文档关联与版本快照 Diff**：建立 `需求 ↔ 设计 ↔ 实现 ↔ 参考` 等双向关联关系；支持保存文本版本快照并进行历史 Diff 对比。
- **可选 AI 速读 / 分诊 / 划词问答**：按需配置 OpenAI 兼容接口或本地 Ollama 模型，辅助长文速读、要点提炼与划词解释（完全本地可控，默认关闭）。

---

## 快捷键速查

| 快捷键 | 功能说明 |
| --- | --- |
| `Ctrl + K` | 打开全局全文检索面板 |
| `Ctrl + B` | 展开 / 折叠左侧导航栏 |
| `Ctrl + 1` | 返回工作台主页（正在读 / 待读队列） |
| `F11` 或 `Ctrl + Shift + F` | 切换「真专注模式」 |
| `Ctrl + F` | 页内查找（TXT / 阅读视图） |
| `Esc` | 退出专注模式、关闭弹窗或关闭页内查找 |

---

## 本地开发与打包

环境要求：Node.js 24+、npm、Windows 10/11。

```bash
# 安装依赖
npm install

# 启动本地开发模式
npm run dev

# （可选）修补开发态 electron.exe 图标，使 Windows 任务管理器显示 PinReader 图标与名称
npm run patch:dev-icon

# 类型检查与单元测试
npm run typecheck
npm test

# 构建主进程、Preload 与渲染进程产物
npm run build

# 打包 Windows 直装版安装包（PinReader-Setup-<version>.exe）
npm run package:win

# 同时打包 Windows 直装版与免安装便携版（NSIS + Portable）
npm run package:win:all
```

> **关于任务管理器图标的说明**：Windows 任务管理器读取的是进程 `.exe` 文件自身嵌入的 PE `MAINICON` 资源。使用 `npm run package:win` 打包生成的 `PinReader.exe` 会自动嵌入 `build/icon.ico`；而在开发模式（`npm run dev`）下直接运行的是 `node_modules\electron\dist\electron.exe`，如需在开发态也让任务管理器显示 PinReader 图标，请先关闭正在运行的 Electron 开发窗口后执行一次 `npm run patch:dev-icon`。

---

## 数据目录与零迁移说明

- 无论运行开发版（`npm run dev`）还是安装/便携打包版，PinReader 均统一默认沿用 **`%APPDATA%\doc-workbench\`** 作为数据目录（完整保留历史用户数据，升级更名零迁移、零丢失）。
- 也支持通过启动参数 `--user-data-dir=<自定义路径>` 显式隔离数据目录。
- 换机备份或迁移数据时，只需复制 `%APPDATA%\doc-workbench\workbench.db` 以及可选的 `managed-docs/` 目录即可。

---

## 自动打包发布 Windows 直装 EXE（GitHub Actions）

仓库已内置 [`.github/workflows/release.yml`](./.github/workflows/release.yml) 自动化发版流水线，支持以下两种方式自动构建并发布 GitHub Release（自动附带 `PinReader-Setup-<version>.exe` 直装安装包、`PinReader-Portable-<version>.exe` 便携版及 `SHA256SUMS.txt` 校验文件）：

1. **推送版本 Tag 触发（推荐）**：
   ```bash
   git tag v0.1.0
   git push origin v0.1.0
   ```
   推送任何 `v*` 格式的 Tag 后，GitHub Actions 会在 `windows-latest`  runner 上自动执行 `npm ci` → `typecheck` → `test` → `build` → `electron-builder` 打包，并自动生成 Release 与更新说明。
2. **手动在 GitHub 页面触发**：
   进入仓库 **Actions → Release Windows → Run workflow**，可选填入目标版本号（留空则默认读取 `package.json` 版本），点击即可自动构建并发布 Release。

---

## 架构文档

- 系统架构与模块边界说明：[docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md)
