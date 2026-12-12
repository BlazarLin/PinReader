[简体中文](./README.md) | English

# PinReader

**PinReader** is a local desktop workbench for pinning, organizing, and reading engineering, technical, and research documents (Windows-first), built with **Electron + Vite + React + TypeScript + SQLite (FTS5)**.

> **Core philosophy: keep your files where they live, and dock them in one focused reading workbench.**  
> Project docs, specs, HTML reports, PDFs, and reference images stay right inside their original repositories and folders. PinReader indexes them by path without duplicating files, giving you instant resume-reading, highlight-to-note excerpts, full-text search, and version diffs in one place.

---

## Screenshots

### 1. Home Dashboard (Currently Reading / To-Read Queue / Multi-Format Filter)
Clear overview of **Currently Reading** progress cards, the **To-Read Queue**, top-bar quick format filters (`MD / HTML / PDF / TXT / Images`), and the sidebar **All Notes** counter.

![PinReader Home Dashboard](./docs/screenshots/01-dashboard.png)

### 2. Ultra-Slim 70px Reader Layout + Notes Drawer & Paragraph Highlight Jump
Automatically collapses the sidebar in reading view with a compact single-row toolbar, local SVG/image rendering, and syntax highlighting. Clicking **Jump to Source** in the notes drawer scrolls to and highlights the anchored paragraph.

![PinReader Reader View with Notes Drawer and Paragraph Highlight](./docs/screenshots/02-reader-notes.png)

### 3. Side-by-Side Split View (PDF + HTML Report)
Compare any two local documents side by side (e.g., a specification PDF alongside a wide-table HTML benchmark report) with draggable divider resizing, 50/50 reset, and pane swap.

![PinReader Side-by-Side Split View](./docs/screenshots/03-split-view.png)

### 4. Cross-Document All Notes Manager
Centralized management view for all reading notes and text excerpts across your entire library, with real-time search, document/category filtering, inline CRUD, and one-click **Jump to Source**.

![PinReader Cross-Document All Notes Manager](./docs/screenshots/04-notes-manager.png)

---

## Key Features

- **Drag & Drop Ingestion (Defaults to "To Read")**: Drop `.md`, `.html`, `.pdf`, `.txt`, or image files — or entire folders — straight from Windows Explorer. Files are linked in place by default and queued as **To Read**, with optional **Managed Storage** when you want PinReader to copy and safeguard a standalone file.
- **Reading / To-Read Home Dashboard**: Cleanly separates **Currently Reading** (with exact resume position) and your **To-Read Queue**, supporting full status workflows (`To Read → Reading → Finished → Evergreen Reference / Archived`) plus multi-dimensional filtering by format, category, and tags.
- **Unified Multi-Format Built-In Readers**:
  - **Markdown**: GFM tables, syntax highlighting, Mermaid diagrams, local relative images, and live Table of Contents.
  - **HTML**: Sandboxed rendering via the read-only `local-doc://` protocol with full support for sibling CSS, JS, and images.
  - **PDF**: Native PDF.js viewer with smooth zoom, document outline, and exact page persistence.
  - **TXT**: Monospace / reading typography modes, line numbers, in-page find, and scroll persistence.
  - **Images**: Crisp preview with cursor-anchored wheel zoom, pan, and rotation controls.
- **Ultra-Slim Single-Row Reader Bar & True Focus Mode**: Maximizes reading space with a compact single-row header and one-key **True Focus Mode** that hides sidebars and chrome for distraction-free reading.
- **Highlight-to-Note Excerpts & Paragraph Jump**: Select text while reading to clip it directly into structured reading notes with anchor metadata (heading / page / scroll position), and jump straight back with paragraph highlighting.
- **SQLite FTS5 Full-Text Search**: Millisecond search across titles, file paths, tags, reading notes, and extracted document bodies with highlighted snippets.
- **Split-Pane Reading & Session Restore**: Multi-tab workspace with side-by-side split view and automatic session/progress restoration across restarts.
- **Folder Watching & Broken-Link Health Check**: Watch local folders automatically via `chokidar`, detect modified or moved source files, batch-relink broken paths, and open source files in external editors.
- **Bidirectional Document Links & Snapshot Diff**: Link related docs (e.g., `requirement ↔ design ↔ implementation ↔ reference`) and capture text snapshots for side-by-side historical diffs.
- **Optional AI Speed-Reading & Selection Q&A**: Bring your own OpenAI-compatible endpoint or local Ollama model for summaries, triage, and selection Q&A (disabled by default, fully local-first).

---

## Keyboard Shortcuts

| Shortcut | Action |
| --- | --- |
| `Ctrl + K` | Open global full-text search |
| `Ctrl + B` | Toggle left sidebar |
| `Ctrl + 1` | Return to Home Dashboard (Reading / To-Read) |
| `F11` or `Ctrl + Shift + F` | Toggle True Focus Mode |
| `Ctrl + F` | Find in page (TXT / reader views) |
| `Esc` | Exit Focus Mode, close modals, or close in-page find |

---

## Local Development & Packaging

Prerequisites: Node.js 24+, npm, Windows 10/11.

```bash
# Install dependencies
npm install

# Start development mode
npm run dev

# (Optional) Patch dev electron.exe PE icon & metadata so Windows Task Manager shows PinReader
npm run patch:dev-icon

# Typecheck & unit tests
npm run typecheck
npm test

# Build main, preload, and renderer bundles
npm run build

# Package Windows NSIS installer (PinReader-Setup-<version>.exe)
npm run package:win

# Package both Windows NSIS installer and Portable executable
npm run package:win:all
```

> **Note on Windows Task Manager Icon**: Windows Task Manager displays the embedded PE `MAINICON` from the running `.exe`. Packaged builds (`PinReader.exe`) automatically embed `build/icon.ico` via `electron-builder`, whereas `npm run dev` executes `node_modules\electron\dist\electron.exe`. To show the PinReader icon in Task Manager during development as well, close any running Electron dev windows and run `npm run patch:dev-icon`.

---

## Data Directory & Zero-Migration Compatibility

- Both development (`npm run dev`) and packaged builds share **`%APPDATA%\doc-workbench\`** by default so existing databases and managed files remain intact with zero migration across upgrades and the rename to PinReader.
- You can override the directory explicitly via `--user-data-dir=<custom-path>`.
- To back up or move your library to another machine, copy `%APPDATA%\doc-workbench\workbench.db` and (if used) the `managed-docs/` folder.

---

## Automated Windows Releases (GitHub Actions)

This repository includes [`.github/workflows/release.yml`](./.github/workflows/release.yml) to automatically test, build, package, and publish Windows release artifacts (`PinReader-Setup-<version>.exe`, `PinReader-Portable-<version>.exe`, and `SHA256SUMS.txt`) to GitHub Releases:

1. **Tag push (recommended)**:
   ```bash
   git tag v0.1.0
   git push origin v0.1.0
   ```
   Pushing any `v*` tag triggers a `windows-latest` build (`npm ci` → `typecheck` → `test` → `build` → `electron-builder`), computes SHA-256 checksums, and publishes a GitHub Release with auto-generated release notes.
2. **Manual dispatch**:
   Open **Actions → Release Windows → Run workflow** on GitHub, optionally provide a version/tag (or leave blank to use `package.json`), and run the workflow directly.

---

## Architecture

- System architecture & module boundaries: [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md)
