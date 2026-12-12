import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import MarkdownIt from 'markdown-it';
import hljs from 'highlight.js';
import 'highlight.js/styles/github.css';
import mermaid from 'mermaid';
import {
  AlertCircle,
  BookOpen,
  ListTree,
  Loader2,
  RefreshCw,
  X
} from 'lucide-react';
import { api } from '@renderer/lib/api';
import { IMAGE_EXTENSIONS, type NoteAnchor } from '@shared/types';
import type { ViewerCommonProps, ViewerSelectionRect } from './types';
import './markdown.css';

interface TocHeading {
  id: string;
  text: string;
  level: number;
}

const MD_TOC_STORAGE_KEY = 'fm:md-toc-open';

function readStoredTocPreference(): boolean {
  try {
    return window.localStorage.getItem(MD_TOC_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

interface MarkdownInlineControlsProps {
  headingCount: number;
  tocOpen: boolean;
  scrollPercent: number;
  isSplitView: boolean;
  onToggleToc: () => void;
}

function MarkdownInlineControls({
  headingCount,
  tocOpen,
  scrollPercent,
  isSplitView,
  onToggleToc
}: MarkdownInlineControlsProps) {
  const showActive = tocOpen && headingCount > 0;
  return (
    <div className="flex shrink-0 items-center gap-1.5">
      <button
        type="button"
        onClick={onToggleToc}
        disabled={headingCount === 0}
        className={`inline-flex h-6 items-center gap-1 rounded-md border px-1.5 text-[11px] font-medium transition disabled:cursor-not-allowed disabled:opacity-45 ${
          showActive
            ? 'border-indigo-200 bg-indigo-50 text-indigo-700'
            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900'
        }`}
        title={
          headingCount === 0
            ? '当前文档无目录标题'
            : showActive
              ? '收起目录大纲'
              : '展开目录大纲'
        }
      >
        <ListTree className="h-3.5 w-3.5 shrink-0" />
        {!isSplitView && <span>目录</span>}
        {headingCount > 0 && (
          <span
            className={`rounded px-1 text-[10px] leading-tight tabular-nums ${
              showActive ? 'bg-indigo-100 text-indigo-700' : 'bg-slate-100 text-slate-500'
            }`}
          >
            {headingCount}
          </span>
        )}
      </button>

      <span
        className="min-w-[30px] text-right text-[11px] font-medium tabular-nums text-slate-400"
        title="当前阅读进度"
      >
        {scrollPercent}%
      </span>
    </div>
  );
}

let mermaidInitialized = false;
let mermaidRenderSeq = 0;

function ensureMermaidInit(): void {
  if (mermaidInitialized) return;
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: 'strict',
    theme: 'default',
    fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
  });
  mermaidInitialized = true;
}

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeDecodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

function slugifyHeading(text: string): string {
  const cleaned = text
    .trim()
    .toLowerCase()
    .replace(/[^\w\u4e00-\u9fa5\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return cleaned || 'section';
}

const IMAGE_EXTENSION_SET = new Set<string>(IMAGE_EXTENSIONS);

const FORBIDDEN_HTML_TAGS = new Set<string>([
  'script',
  'iframe',
  'object',
  'embed',
  'form',
  'style',
  'base',
  'meta',
  'link',
  'applet',
  'frame',
  'frameset'
]);

const URL_CHECK_ATTRS = new Set<string>([
  'href',
  'src',
  'xlink:href',
  'action',
  'formaction',
  'poster',
  'data'
]);

function hasImageExtension(pathStr: string): boolean {
  const clean = pathStr.trim().split(/[?#]/)[0] ?? '';
  const dotIdx = clean.lastIndexOf('.');
  if (dotIdx < 0) return false;
  return IMAGE_EXTENSION_SET.has(clean.slice(dotIdx).toLowerCase());
}

function isDangerousUrl(rawUrl: string): boolean {
  const compact = rawUrl.replace(/[\u0000-\u0020]+/g, '').toLowerCase();
  return (
    compact.startsWith('javascript:') ||
    compact.startsWith('vbscript:') ||
    compact.startsWith('data:text/html')
  );
}

function normalizeAbsoluteLocalPath(rawAbsPath: string): string | null {
  const withSlashes = rawAbsPath.replace(/\\/g, '/');
  const winDriveMatch = /^\/?([a-zA-Z]:)\/(.*)$/.exec(withSlashes);
  if (winDriveMatch) {
    const drive = winDriveMatch[1];
    const rest = winDriveMatch[2];
    const parts: string[] = [];
    for (const seg of rest.split('/')) {
      if (!seg || seg === '.') continue;
      if (seg === '..') {
        if (parts.length > 0) parts.pop();
      } else {
        parts.push(safeDecodeSegment(seg));
      }
    }
    if (parts.length === 0) return null;
    return `${drive}/${parts.join('/')}`;
  }

  if (withSlashes.startsWith('/')) {
    const parts: string[] = [];
    for (const seg of withSlashes.slice(1).split('/')) {
      if (!seg || seg === '.') continue;
      if (seg === '..') {
        if (parts.length > 0) parts.pop();
      } else {
        parts.push(safeDecodeSegment(seg));
      }
    }
    if (parts.length === 0) return null;
    return `/${parts.join('/')}`;
  }

  return null;
}

/**
 * Rewrites local image paths in Markdown (relative, parent `../`, Windows absolute, and `file:///`)
 * to `local-doc://<docId>/...`.
 */
export function resolveLocalDocResourceUrl(docId: string, rawSrc: string): string {
  const trimmed = rawSrc.trim();
  if (!trimmed) return trimmed;
  if (isDangerousUrl(trimmed)) return '';
  if (
    /^(https?:|data:|blob:|local-doc:|mailto:|tel:|#)/i.test(trimmed) ||
    trimmed.startsWith('//')
  ) {
    return trimmed;
  }

  // Split query/hash suffixes so we only encode path segments
  const suffixIdx = trimmed.search(/[?#]/);
  const pathPart = suffixIdx >= 0 ? trimmed.slice(0, suffixIdx) : trimmed;
  const suffix = suffixIdx >= 0 ? trimmed.slice(suffixIdx) : '';

  // Handle file:/// and Windows drive absolute paths -> local-doc://<docId>/__abs__/<encodedAbsPath>
  if (/^file:\/\/(?:localhost)?\//i.test(pathPart) || /^[a-zA-Z]:[\\/]/.test(pathPart)) {
    const stripped = pathPart.replace(/^file:\/\/(?:localhost)?/i, '');
    const absNormalized = normalizeAbsoluteLocalPath(stripped);
    if (!absNormalized) return trimmed;
    return `local-doc://${encodeURIComponent(docId)}/__abs__/${encodeURIComponent(absNormalized)}${suffix}`;
  }

  const normalized = pathPart.replace(/\\/g, '/').replace(/^(\.\/)+/, '').replace(/^\/+/, '');
  let upCount = 0;
  const segments: string[] = [];
  for (const seg of normalized.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      if (segments.length > 0) {
        segments.pop();
      } else {
        upCount += 1;
      }
    } else {
      segments.push(encodeURIComponent(safeDecodeSegment(seg)));
    }
  }

  if (segments.length === 0) return trimmed;
  if (upCount > 0) {
    return `local-doc://${encodeURIComponent(docId)}/__up__/${upCount}/${segments.join('/')}${suffix}`;
  }
  return `local-doc://${encodeURIComponent(docId)}/${segments.join('/')}${suffix}`;
}

function findMatchingCloseParen(line: string, startIdx: number): number {
  let depth = 1;
  let inQuote: '"' | "'" | null = null;
  let inAngle = false;

  for (let i = startIdx; i < line.length; i++) {
    const ch = line[i];
    if (inQuote) {
      if (ch === '\\' && i + 1 < line.length) {
        i += 1;
        continue;
      }
      if (ch === inQuote) {
        inQuote = null;
      }
      continue;
    }

    if (inAngle) {
      if (ch === '>') {
        inAngle = false;
      }
      continue;
    }

    if (ch === '<' && line.slice(startIdx, i).trim() === '') {
      inAngle = true;
      continue;
    }
    if (ch === '"' || ch === "'") {
      inQuote = ch;
      continue;
    }
    if (ch === '(') {
      depth += 1;
      continue;
    }
    if (ch === ')') {
      depth -= 1;
      if (depth === 0) {
        return i;
      }
    }
  }

  return -1;
}

function formatMarkdownImageDestination(rawInside: string): string {
  const trimmed = rawInside.trim();
  if (!trimmed) return rawInside;

  // Already angle-bracketed destination: <dest> optionalTitle
  if (trimmed.startsWith('<')) {
    const closeAngle = trimmed.indexOf('>');
    if (closeAngle > 1) {
      const dest = trimmed.slice(1, closeAngle).trim();
      const rest = trimmed.slice(closeAngle + 1).trim();
      if (/^(https?:|data:|blob:|local-doc:)/i.test(dest)) {
        return rawInside;
      }
      const normalizedDest = dest.replace(/\\/g, '/');
      return rest ? `<${normalizedDest}> ${rest}` : `<${normalizedDest}>`;
    }
    return rawInside;
  }

  // Separate optional trailing title ("...", '...', or (...) preceded by whitespace)
  let dest = trimmed;
  let titlePart = '';
  const titleMatch =
    /^(.+?)\s+("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\((?:[^)\\]|\\.)*\))$/.exec(trimmed);
  if (titleMatch) {
    dest = titleMatch[1].trim();
    titlePart = titleMatch[2];
  }

  if (/^(https?:|data:|blob:|local-doc:)/i.test(dest)) {
    return rawInside;
  }

  const normalizedDest = dest.replace(/\\/g, '/');
  const needsAngles = /[\s()]/.test(normalizedDest) && !/[<>]/.test(normalizedDest);
  const formattedDest = needsAngles ? `<${normalizedDest}>` : normalizedDest;
  return titlePart ? `${formattedDest} ${titlePart}` : formattedDest;
}

function convertObsidianImageWikilink(inner: string): string | null {
  const parts = inner
    .replace(/\\\|/g, '|')
    .split('|')
    .map((p) => p.trim())
    .filter((p) => p.length > 0);
  if (parts.length === 0) return null;

  const rawTarget = parts[0];
  if (!hasImageExtension(rawTarget)) {
    return null;
  }

  const normalizedTarget = rawTarget.replace(/\\/g, '/');
  let width: string | null = null;
  let height: string | null = null;
  const altParts: string[] = [];

  for (const opt of parts.slice(1)) {
    const sizeMatch = /^(\d+)(?:x(\d+))?$/i.exec(opt);
    if (sizeMatch && !width) {
      width = sizeMatch[1];
      height = sizeMatch[2] ?? null;
    } else {
      altParts.push(opt);
    }
  }

  const fileBase = (normalizedTarget.split('/').pop() ?? normalizedTarget).replace(/\.[^.]+$/, '');
  const alt = altParts.join(' | ') || fileBase;

  if (width) {
    const heightAttr = height ? ` height="${escapeHtml(height)}"` : '';
    return `<img src="${escapeHtml(normalizedTarget)}" alt="${escapeHtml(alt)}" width="${escapeHtml(width)}"${heightAttr} />`;
  }

  const safeAlt = alt.replace(/([[\]])/g, '\\$1');
  return `![${safeAlt}](<${normalizedTarget}>)`;
}

function preprocessMarkdownLine(line: string): string {
  let out = '';
  let i = 0;

  while (i < line.length) {
    const ch = line[i];

    // Skip inline code spans (`...`)
    if (ch === '`') {
      let tickLen = 1;
      while (i + tickLen < line.length && line[i + tickLen] === '`') {
        tickLen += 1;
      }
      const ticks = line.slice(i, i + tickLen);
      let searchIdx = i + tickLen;
      let closeIdx = -1;
      while (searchIdx < line.length) {
        const idx = line.indexOf(ticks, searchIdx);
        if (idx === -1) break;
        const beforeOk = idx === 0 || line[idx - 1] !== '`';
        const afterOk = idx + tickLen >= line.length || line[idx + tickLen] !== '`';
        if (beforeOk && afterOk) {
          closeIdx = idx;
          break;
        }
        searchIdx = idx + 1;
      }
      if (closeIdx !== -1) {
        out += line.slice(i, closeIdx + tickLen);
        i = closeIdx + tickLen;
      } else {
        out += ticks;
        i += tickLen;
      }
      continue;
    }

    // Obsidian wikilink image: ![[path/to/img.png]] or ![[img.png|400]]
    if (ch === '!' && line[i + 1] === '[' && line[i + 2] === '[') {
      const closeIdx = line.indexOf(']]', i + 3);
      if (closeIdx !== -1) {
        const inner = line.slice(i + 3, closeIdx);
        const converted = convertObsidianImageWikilink(inner);
        if (converted !== null) {
          out += converted;
          i = closeIdx + 2;
          continue;
        }
      }
    }

    // Standard Markdown image: ![alt](dest "optional title")
    if (ch === '!' && line[i + 1] === '[') {
      let j = i + 2;
      let bracketDepth = 1;
      while (j < line.length && bracketDepth > 0) {
        if (line[j] === '\\' && j + 1 < line.length) {
          j += 2;
          continue;
        }
        if (line[j] === '[') bracketDepth += 1;
        else if (line[j] === ']') bracketDepth -= 1;
        j += 1;
      }
      const altEnd = j - 1;
      if (bracketDepth === 0 && line[altEnd + 1] === '(') {
        const destStart = altEnd + 2;
        const closeParen = findMatchingCloseParen(line, destStart);
        if (closeParen !== -1) {
          const altText = line.slice(i + 2, altEnd);
          const rawInside = line.slice(destStart, closeParen);
          const formattedInside = formatMarkdownImageDestination(rawInside);
          out += `![${altText}](${formattedInside})`;
          i = closeParen + 1;
          continue;
        }
      }
    }

    out += ch;
    i += 1;
  }

  return out;
}

/**
 * Preprocesses Markdown image syntax (Obsidian wikilinks, Windows backslashes, unquoted spaces)
 * while strictly skipping fenced code blocks (``` / ~~~) and inline code spans (`...`).
 */
export function preprocessMarkdownImages(markdown: string): string {
  const lines = markdown.split(/\r?\n/);
  const result: string[] = [];
  let activeFence: { char: '`' | '~'; length: number } | null = null;

  for (const line of lines) {
    if (!activeFence) {
      const openMatch = /^[ ]{0,3}(`{3,}|~{3,})(.*)$/.exec(line);
      if (openMatch) {
        const marker = openMatch[1];
        const info = openMatch[2];
        const fenceChar = marker[0] as '`' | '~';
        // CommonMark: backtick fence info strings cannot contain backticks
        if (fenceChar === '~' || !info.includes('`')) {
          activeFence = { char: fenceChar, length: marker.length };
          result.push(line);
          continue;
        }
      }
      result.push(preprocessMarkdownLine(line));
    } else {
      const closeMatch = /^[ ]{0,3}(`{3,}|~{3,})[ \t]*$/.exec(line);
      if (
        closeMatch &&
        closeMatch[1][0] === activeFence.char &&
        closeMatch[1].length >= activeFence.length
      ) {
        activeFence = null;
      }
      result.push(line);
    }
  }

  return result.join('\n');
}

function sanitizeHtmlFallback(rawHtml: string, docId: string): string {
  let cleaned = rawHtml
    .replace(/<(script|iframe|object|form|style|applet|frameset)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<\/?(script|iframe|object|embed|form|style|base|meta|link|applet|frame|frameset)\b[^>]*>/gi, '')
    .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(
      /\s+(href|src|xlink:href|action|formaction|poster|data)\s*=\s*(?:"\s*(?:javascript:|vbscript:|data:text\/html)[^"]*"|'\s*(?:javascript:|vbscript:|data:text\/html)[^']*')/gi,
      ''
    );

  cleaned = cleaned.replace(/<img\b([^>]*?)(\/?)>/gi, (_full, rawAttrs: string, selfClose: string) => {
    let attrs = rawAttrs.replace(
      /\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i,
      (_m, dQuoted: string | undefined, sQuoted: string | undefined, unquoted: string | undefined) => {
        const val = dQuoted ?? sQuoted ?? unquoted ?? '';
        if (isDangerousUrl(val)) return '';
        const rewritten = resolveLocalDocResourceUrl(docId, val);
        return `src="${escapeHtml(rewritten)}"`;
      }
    );
    if (!/\bloading\s*=/i.test(attrs)) {
      attrs += ' loading="lazy"';
    }
    return `<img${attrs}${selfClose}>`;
  });

  return cleaned;
}

/**
 * Sanitizes rendered HTML (stripping dangerous tags, inline event handlers, and javascript: links)
 * and rewrites all HTML <img> src attributes to local-doc:// URLs with loading="lazy".
 */
export function sanitizeRenderedMarkdownHtml(rawHtml: string, docId: string): string {
  if (typeof DOMParser === 'undefined') {
    return sanitizeHtmlFallback(rawHtml, docId);
  }

  const parser = new DOMParser();
  const parsedDoc = parser.parseFromString(rawHtml, 'text/html');
  const elements = Array.from(parsedDoc.body.querySelectorAll('*'));

  for (const el of elements) {
    if (!el.isConnected) continue;
    const tag = el.tagName.toLowerCase();
    if (FORBIDDEN_HTML_TAGS.has(tag)) {
      el.remove();
      continue;
    }

    for (const attr of Array.from(el.attributes)) {
      const attrName = attr.name.toLowerCase();
      if (attrName.startsWith('on') || attrName === 'srcdoc') {
        el.removeAttribute(attr.name);
        continue;
      }
      if (URL_CHECK_ATTRS.has(attrName) && isDangerousUrl(attr.value)) {
        el.removeAttribute(attr.name);
      }
    }

    if (tag === 'img') {
      const src = el.getAttribute('src');
      if (src !== null) {
        const rewritten = resolveLocalDocResourceUrl(docId, src);
        if (rewritten) {
          el.setAttribute('src', rewritten);
        } else {
          el.removeAttribute('src');
        }
      }
      if (!el.hasAttribute('loading')) {
        el.setAttribute('loading', 'lazy');
      }
    } else if (tag === 'a') {
      const href = el.getAttribute('href') ?? '';
      if (/^https?:\/\//i.test(href)) {
        el.setAttribute('target', '_blank');
        el.setAttribute('rel', 'noopener noreferrer');
      }
    }
  }

  return parsedDoc.body.innerHTML;
}

function renderMarkdownDocument(
  markdown: string,
  docId: string
): { html: string; headings: TocHeading[] } {
  const headings: TocHeading[] = [];
  const slugCounts = new Map<string, number>();

  const md = new MarkdownIt({
    html: true,
    linkify: true,
    typographer: true,
    breaks: false
  });

  // Allow local file:/// image references in Markdown image syntax (still blocking non-image file:// and javascript:)
  const defaultValidateLink = md.validateLink.bind(md);
  md.validateLink = (url: string): boolean => {
    const trimmed = url.trim();
    if (/^file:\/\/(?:localhost)?\//i.test(trimmed) && hasImageExtension(trimmed)) {
      return true;
    }
    return defaultValidateLink(url);
  };

  // Extract headings and assign deterministic slug IDs
  const defaultHeadingOpen = md.renderer.rules.heading_open;
  md.renderer.rules.heading_open = (tokens, idx, options, env, self) => {
    const token = tokens[idx];
    const inlineToken = tokens[idx + 1];
    const level = Number(token.tag.slice(1)) || 1;
    const rawText = inlineToken?.content?.trim() ?? '';
    const baseSlug = slugifyHeading(rawText);
    const seen = slugCounts.get(baseSlug) ?? 0;
    slugCounts.set(baseSlug, seen + 1);
    const uniqueSlug = seen === 0 ? baseSlug : `${baseSlug}-${seen + 1}`;

    token.attrSet('id', uniqueSlug);
    token.attrSet('data-heading-slug', uniqueSlug);

    if (level <= 4 && rawText) {
      headings.push({ id: uniqueSlug, text: rawText, level });
    }

    return defaultHeadingOpen
      ? defaultHeadingOpen(tokens, idx, options, env, self)
      : self.renderToken(tokens, idx, options);
  };

  // Rewrite relative image paths to local-doc://<docId>/<relPath>
  const defaultImageRule = md.renderer.rules.image;
  md.renderer.rules.image = (tokens, idx, options, env, self) => {
    const token = tokens[idx];
    const srcIdx = token.attrIndex('src');
    if (srcIdx >= 0 && token.attrs) {
      const originalSrc = token.attrs[srcIdx][1];
      token.attrs[srcIdx][1] = resolveLocalDocResourceUrl(docId, originalSrc);
    }
    token.attrSet('loading', 'lazy');
    return defaultImageRule
      ? defaultImageRule(tokens, idx, options, env, self)
      : self.renderToken(tokens, idx, options);
  };

  // Wrap tables in a scrollable container
  md.renderer.rules.table_open = () => '<div class="md-table-wrap"><table>';
  md.renderer.rules.table_close = () => '</table></div>';

  // Open external links safely
  const defaultLinkOpen = md.renderer.rules.link_open;
  md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
    const token = tokens[idx];
    const href = token.attrGet('href') ?? '';
    if (/^https?:\/\//i.test(href)) {
      token.attrSet('target', '_blank');
      token.attrSet('rel', 'noopener noreferrer');
    }
    return defaultLinkOpen
      ? defaultLinkOpen(tokens, idx, options, env, self)
      : self.renderToken(tokens, idx, options);
  };

  // Custom fenced code block: Mermaid diagram placeholder OR highlight.js with language badge + copy button
  md.renderer.rules.fence = (tokens, idx) => {
    const token = tokens[idx];
    const info = token.info.trim();
    const lang = info.split(/\s+/)[0]?.toLowerCase() ?? '';
    const code = token.content;

    if (lang === 'mermaid') {
      const encoded = encodeURIComponent(code);
      return `<div class="md-mermaid-block" data-mermaid-source="${encoded}"><pre class="md-mermaid-fallback-pre"><code>${escapeHtml(code)}</code></pre></div>`;
    }

    let highlighted: string;
    let displayLang = lang || 'text';
    if (lang && hljs.getLanguage(lang)) {
      try {
        highlighted = hljs.highlight(code, { language: lang, ignoreIllegals: true }).value;
      } catch {
        highlighted = escapeHtml(code);
      }
    } else if (!lang) {
      highlighted = escapeHtml(code);
    } else {
      try {
        const auto = hljs.highlightAuto(code);
        highlighted = auto.value;
        displayLang = lang;
      } catch {
        highlighted = escapeHtml(code);
      }
    }

    const encodedCode = encodeURIComponent(code);
    return (
      `<div class="md-code-block">` +
      `<div class="md-code-header">` +
      `<span class="md-code-lang">${escapeHtml(displayLang)}</span>` +
      `<button type="button" class="md-copy-btn" data-copy-code="${encodedCode}">复制</button>` +
      `</div>` +
      `<pre><code class="hljs language-${escapeHtml(displayLang)}">${highlighted}</code></pre>` +
      `</div>`
    );
  };

  const preprocessed = preprocessMarkdownImages(markdown);
  const rawHtml = md.render(preprocessed);
  const html = sanitizeRenderedMarkdownHtml(rawHtml, docId);
  return { html, headings };
}

function normalizeQuoteText(input: string): string {
  return input.replace(/\s+/g, ' ').trim();
}

function findNearestPrecedingHeading(
  bodyEl: HTMLElement,
  node: Node
): { headingId?: string; headingText?: string } {
  const headings = bodyEl.querySelectorAll<HTMLElement>('[data-heading-slug]');
  const targetEl = node.nodeType === Node.ELEMENT_NODE ? (node as HTMLElement) : node.parentElement;
  let matched: HTMLElement | null = null;
  for (const el of headings) {
    if (targetEl && (el === targetEl || el.contains(targetEl))) {
      matched = el;
      break;
    }
    const pos = el.compareDocumentPosition(node);
    if ((pos & Node.DOCUMENT_POSITION_FOLLOWING) !== 0) {
      matched = el;
    } else if ((pos & Node.DOCUMENT_POSITION_PRECEDING) !== 0) {
      break;
    }
  }
  if (!matched) return {};
  return {
    headingId: matched.dataset.headingSlug || undefined,
    headingText: normalizeQuoteText(matched.textContent ?? '').slice(0, 80) || undefined
  };
}

function findMarkdownQuoteElement(
  bodyEl: HTMLElement,
  rawQuote: string,
  headingId?: string
): HTMLElement | null {
  const norm = normalizeQuoteText(rawQuote);
  if (norm.length < 2) return null;

  const primary = norm.slice(0, 80);
  const shortNeedle = norm.length > 36 ? norm.slice(0, 36) : '';
  const anchorEl = headingId
    ? bodyEl.querySelector<HTMLElement>(`[data-heading-slug="${CSS.escape(headingId)}"]`)
    : null;
  const candidates = Array.from(
    bodyEl.querySelectorAll<HTMLElement>(
      'p, li, td, th, pre, blockquote, h1, h2, h3, h4, h5, h6, article, section, div'
    )
  );

  const search = (needle: string, ignoreCase: boolean): HTMLElement | null => {
    if (!needle) return null;
    const target = ignoreCase ? needle.toLowerCase() : needle;
    const matches: Array<{ el: HTMLElement; len: number }> = [];

    for (const el of candidates) {
      if (el.classList.contains('md-code-header')) continue;
      if (el.getClientRects().length === 0) continue;
      const txt = normalizeQuoteText(el.textContent ?? '');
      if (txt.length < target.length) continue;
      const hay = ignoreCase ? txt.toLowerCase() : txt;
      if (hay.includes(target)) {
        matches.push({ el, len: txt.length });
      }
    }

    if (matches.length === 0) return null;
    const deepest = matches.filter(
      (item, idx) => !matches.some((other, j) => idx !== j && item.el.contains(other.el))
    );
    let pool = deepest.length > 0 ? deepest : matches;

    if (anchorEl && pool.length > 1) {
      const afterAnchor = pool.filter(({ el }) => {
        if (anchorEl === el || anchorEl.contains(el)) return true;
        return (anchorEl.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
      });
      if (afterAnchor.length > 0) {
        pool = afterAnchor;
      }
    }

    let best = pool[0];
    for (let i = 1; i < pool.length; i++) {
      if (pool[i].len < best.len) best = pool[i];
    }
    return best.el;
  };

  return (
    search(primary, false) ??
    search(primary, true) ??
    (shortNeedle ? search(shortNeedle, false) : null) ??
    (shortNeedle ? search(shortNeedle, true) : null)
  );
}

export function MarkdownViewer({
  doc,
  reloadVersion = 0,
  focusRequest,
  isSplitView = false,
  onProgressChange,
  onSelectionChange,
  onSelectionDetailChange,
  onReadError,
  onToolbarSlotsChange
}: ViewerCommonProps) {
  const [content, setContent] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [localReloadTick, setLocalReloadTick] = useState<number>(0);
  const [tocOpen, setTocOpen] = useState<boolean>(() =>
    isSplitView ? false : readStoredTocPreference()
  );
  const [activeHeadingId, setActiveHeadingId] = useState<string>(doc.progress.headingId ?? '');
  const [scrollPercent, setScrollPercent] = useState<number>(doc.progress.percent ?? 0);
  const [mermaidReady, setMermaidReady] = useState<boolean>(false);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const restoredDocKeyRef = useRef<string>('');
  const isProgrammaticScrollRef = useRef<boolean>(false);
  const isRestoringRef = useRef<boolean>(true);
  const userScrolledRef = useRef<boolean>(false);
  const consumedFocusNonceRef = useRef<number>(0);
  const rafScrollRef = useRef<number | null>(null);
  const restoreReleaseTimerRef = useRef<number | null>(null);
  const recalibrateTimerRef = useRef<number | null>(null);
  const selectionDebounceRef = useRef<number | null>(null);
  const activeFlashCleanupRef = useRef<(() => void) | null>(null);
  const hadSelectionRef = useRef<boolean>(false);

  const latestProgressRef = useRef(doc.progress);
  if (!userScrolledRef.current) {
    latestProgressRef.current = doc.progress;
  }
  const latestFocusRequestRef = useRef(focusRequest);
  latestFocusRequestRef.current = focusRequest;

  const onProgressChangeRef = useRef(onProgressChange);
  onProgressChangeRef.current = onProgressChange;
  const onSelectionChangeRef = useRef(onSelectionChange);
  onSelectionChangeRef.current = onSelectionChange;
  const onSelectionDetailChangeRef = useRef(onSelectionDetailChange);
  onSelectionDetailChangeRef.current = onSelectionDetailChange;
  const onReadErrorRef = useRef(onReadError);
  onReadErrorRef.current = onReadError;
  const onToolbarSlotsChangeRef = useRef(onToolbarSlotsChange);
  onToolbarSlotsChangeRef.current = onToolbarSlotsChange;

  // Reset per-document progress refs & UI state when doc.id changes
  useEffect(() => {
    isRestoringRef.current = true;
    userScrolledRef.current = false;
    consumedFocusNonceRef.current = 0;
    restoredDocKeyRef.current = '';
    latestProgressRef.current = doc.progress;
    hadSelectionRef.current = false;
    setScrollPercent(doc.progress.percent ?? 0);
    setActiveHeadingId(doc.progress.headingId ?? '');
    onSelectionChangeRef.current?.('');
    onSelectionDetailChangeRef.current?.(null);
  }, [doc.id]);

  // Collapse TOC automatically when entering split view to protect reading width
  useEffect(() => {
    if (isSplitView) {
      setTocOpen(false);
    }
  }, [isSplitView]);

  const handleToggleToc = useCallback(() => {
    setTocOpen((prev) => {
      const next = !prev;
      if (!isSplitView) {
        try {
          window.localStorage.setItem(MD_TOC_STORAGE_KEY, next ? '1' : '0');
        } catch {
          // ignore storage errors
        }
      }
      return next;
    });
  }, [isSplitView]);

  // Read markdown text from disk via IPC
  useEffect(() => {
    let cancelled = false;
    isRestoringRef.current = true;
    userScrolledRef.current = false;
    setLoading(true);
    setMermaidReady(false);
    setError(null);

    api.docs
      .readContent(doc.id, false)
      .then((payload) => {
        if (cancelled) return;
        setContent(payload.text ?? '');
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const message = err instanceof Error ? err.message : '无法读取 Markdown 文件内容';
        setError(message);
        setLoading(false);
        setMermaidReady(true);
        onReadErrorRef.current?.(message);
      });

    return () => {
      cancelled = true;
    };
  }, [doc.id, reloadVersion, localReloadTick]);

  const { html, headings } = useMemo(
    () => renderMarkdownDocument(content, doc.id),
    [content, doc.id]
  );

  // Render Mermaid diagrams after HTML is injected into DOM, then mark layout ready for scroll restore
  useEffect(() => {
    if (loading || error) {
      setMermaidReady(false);
      return;
    }
    const container = contentRef.current;
    if (!container) {
      setMermaidReady(true);
      return;
    }
    const blocks = Array.from(container.querySelectorAll<HTMLElement>('.md-mermaid-block'));
    if (blocks.length === 0) {
      setMermaidReady(true);
      return;
    }

    let cancelled = false;
    setMermaidReady(false);
    ensureMermaidInit();

    const renderBlocks = async () => {
      try {
        for (let i = 0; i < blocks.length; i++) {
          if (cancelled) return;
          const block = blocks[i];
          const encoded = block.dataset.mermaidSource ?? '';
          let source = '';
          try {
            source = decodeURIComponent(encoded);
          } catch {
            source = encoded;
          }
          const renderId = `mmd-${++mermaidRenderSeq}-${i}`;
          try {
            const { svg, bindFunctions } = await mermaid.render(renderId, source);
            if (cancelled) return;
            block.innerHTML = `<div class="md-mermaid-svg">${svg}</div>`;
            const svgContainer = block.querySelector('.md-mermaid-svg');
            if (svgContainer && bindFunctions) {
              bindFunctions(svgContainer);
            }
          } catch (err: unknown) {
            if (cancelled) return;
            // Clean up any temporary error element Mermaid appended to body
            document.getElementById(`d${renderId}`)?.remove();
            document.getElementById(renderId)?.remove();
            const errMsg = err instanceof Error ? err.message : '语法解析失败';
            block.innerHTML =
              `<div class="md-mermaid-fallback-badge">Mermaid 渲染失败（${escapeHtml(errMsg.slice(0, 80))}），已回退源码</div>` +
              `<pre class="md-mermaid-fallback-pre"><code>${escapeHtml(source)}</code></pre>`;
          }
        }
      } finally {
        if (!cancelled) {
          setMermaidReady(true);
        }
      }
    };

    void renderBlocks();
    return () => {
      cancelled = true;
    };
  }, [html, loading, error]);

  const flashAmberElement = useCallback((el: HTMLElement) => {
    if (activeFlashCleanupRef.current) {
      activeFlashCleanupRef.current();
      activeFlashCleanupRef.current = null;
    }

    const prevBg = el.style.backgroundColor;
    const prevShadow = el.style.boxShadow;
    const prevRadius = el.style.borderRadius;
    const prevTransition = el.style.transition;
    let fadeTimer: number | null = null;
    let clearTimer: number | null = null;
    let cleaned = false;

    const restore = () => {
      if (cleaned) return;
      cleaned = true;
      if (fadeTimer !== null) window.clearTimeout(fadeTimer);
      if (clearTimer !== null) window.clearTimeout(clearTimer);
      el.style.backgroundColor = prevBg;
      el.style.boxShadow = prevShadow;
      el.style.borderRadius = prevRadius;
      el.style.transition = prevTransition;
    };

    activeFlashCleanupRef.current = restore;
    el.style.transition = 'background-color 0.28s ease, box-shadow 0.28s ease';
    el.style.backgroundColor = 'rgba(251, 191, 36, 0.34)';
    el.style.boxShadow = '0 0 0 4px rgba(251, 191, 36, 0.25)';
    if (!prevRadius) {
      el.style.borderRadius = '6px';
    }

    fadeTimer = window.setTimeout(() => {
      if (cleaned) return;
      el.style.transition = 'background-color 0.9s ease, box-shadow 0.9s ease';
      el.style.backgroundColor = 'rgba(251, 191, 36, 0)';
      el.style.boxShadow = '0 0 0 0 rgba(251, 191, 36, 0)';
    }, 1450);

    clearTimer = window.setTimeout(() => {
      restore();
      if (activeFlashCleanupRef.current === restore) {
        activeFlashCleanupRef.current = null;
      }
    }, 2400);
  }, []);

  // Helper to scroll to a quote, heading, scrollY, or percent anchor
  const scrollToAnchor = useCallback(
    (anchor: NoteAnchor, smooth = true, userInitiated = false) => {
      const scrollEl = scrollContainerRef.current;
      const bodyEl = contentRef.current;
      if (!scrollEl || !bodyEl) return;

      if (userInitiated) {
        userScrolledRef.current = true;
        if (recalibrateTimerRef.current !== null) {
          window.clearTimeout(recalibrateTimerRef.current);
          recalibrateTimerRef.current = null;
        }
      }

      isProgrammaticScrollRef.current = true;
      window.setTimeout(() => {
        isProgrammaticScrollRef.current = false;
        if (userInitiated && scrollContainerRef.current) {
          const el = scrollContainerRef.current;
          const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
          const currentTop = el.scrollTop;
          const percent =
            maxScroll <= 0
              ? 100
              : Math.min(100, Math.max(0, Math.round((currentTop / maxScroll) * 100)));
          setScrollPercent(percent);
          const nextProgress = {
            percent,
            scrollTop: Math.round(currentTop),
            scrollY: Math.round(currentTop),
            headingId: anchor.headingId,
            headingText: anchor.headingText
          };
          latestProgressRef.current = nextProgress;
          onProgressChangeRef.current?.({
            progressType: anchor.headingId ? 'heading_anchor' : 'scroll_percent',
            progress: nextProgress,
            userInteracted: true
          });
        }
      }, 450);

      if (anchor.quote) {
        const quoteTarget = findMarkdownQuoteElement(bodyEl, anchor.quote, anchor.headingId);
        if (quoteTarget) {
          quoteTarget.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'center' });
          flashAmberElement(quoteTarget);
          const nearest = findNearestPrecedingHeading(bodyEl, quoteTarget);
          if (nearest.headingId || anchor.headingId) {
            setActiveHeadingId(nearest.headingId ?? anchor.headingId ?? '');
          }
          return;
        }
      }

      if (anchor.headingId) {
        const target = bodyEl.querySelector<HTMLElement>(
          `[data-heading-slug="${CSS.escape(anchor.headingId)}"]`
        );
        if (target) {
          target.scrollIntoView({
            behavior: smooth ? 'smooth' : 'auto',
            block: anchor.type === 'selection' ? 'center' : 'start'
          });
          if (anchor.type === 'selection' || anchor.quote) {
            flashAmberElement(target);
          } else {
            target.classList.remove('md-heading-flash');
            void target.offsetWidth;
            target.classList.add('md-heading-flash');
          }
          setActiveHeadingId(anchor.headingId);
          return;
        }
      }

      const maxScroll = Math.max(0, scrollEl.scrollHeight - scrollEl.clientHeight);
      if (typeof anchor.scrollY === 'number' && Number.isFinite(anchor.scrollY) && anchor.scrollY >= 0) {
        const top = maxScroll > 0 ? Math.min(maxScroll, Math.round(anchor.scrollY)) : Math.round(anchor.scrollY);
        scrollEl.scrollTo({ top, behavior: smooth ? 'smooth' : 'auto' });
        return;
      }

      if (typeof anchor.percent === 'number' && Number.isFinite(anchor.percent)) {
        const top = Math.round((Math.min(100, Math.max(0, anchor.percent)) / 100) * maxScroll);
        scrollEl.scrollTo({ top, behavior: smooth ? 'smooth' : 'auto' });
      }
    },
    [flashAmberElement]
  );

  // Restore saved reading position once content & Mermaid diagrams have rendered to DOM
  useEffect(() => {
    if (loading || error || !mermaidReady || !scrollContainerRef.current || !contentRef.current) {
      return;
    }
    const restoreKey = `${doc.id}:${reloadVersion}:${localReloadTick}`;
    if (restoredDocKeyRef.current === restoreKey) return;

    let cancelled = false;
    let raf1: number | null = null;
    let raf2: number | null = null;

    const applySavedPosition = (scrollEl: HTMLDivElement, bodyEl: HTMLDivElement) => {
      const currentFocus = latestFocusRequestRef.current;
      if (currentFocus?.anchor && currentFocus.nonce !== consumedFocusNonceRef.current) {
        consumedFocusNonceRef.current = currentFocus.nonce;
        scrollToAnchor(currentFocus.anchor, false);
        return;
      }

      const { headingId, scrollTop, scrollY, percent } = latestProgressRef.current;
      const savedTop =
        typeof scrollY === 'number' && scrollY > 0
          ? scrollY
          : typeof scrollTop === 'number' && scrollTop > 0
            ? scrollTop
            : undefined;
      const maxScroll = Math.max(0, scrollEl.scrollHeight - scrollEl.clientHeight);

      if (typeof percent === 'number' && percent > 0 && maxScroll > 0) {
        const targetTop =
          savedTop !== undefined && savedTop <= maxScroll
            ? savedTop
            : Math.round((Math.min(100, percent) / 100) * maxScroll);
        scrollEl.scrollTop = targetTop;
        setScrollPercent(Math.min(100, Math.max(0, Math.round(percent))));
        if (headingId) setActiveHeadingId(headingId);
        return;
      }

      if (savedTop !== undefined && maxScroll > 0) {
        const clampedTop = Math.min(maxScroll, savedTop);
        scrollEl.scrollTop = clampedTop;
        setScrollPercent(Math.min(100, Math.max(0, Math.round((clampedTop / maxScroll) * 100))));
        if (headingId) setActiveHeadingId(headingId);
        return;
      }

      if (headingId) {
        const headingEl = bodyEl.querySelector<HTMLElement>(
          `[data-heading-slug="${CSS.escape(headingId)}"]`
        );
        if (headingEl) {
          headingEl.scrollIntoView({ behavior: 'auto', block: 'start' });
          setActiveHeadingId(headingId);
        }
      }
    };

    const scheduleRelease = (delayMs: number) => {
      if (restoreReleaseTimerRef.current !== null) {
        window.clearTimeout(restoreReleaseTimerRef.current);
      }
      restoreReleaseTimerRef.current = window.setTimeout(() => {
        restoreReleaseTimerRef.current = null;
        isRestoringRef.current = false;
        isProgrammaticScrollRef.current = false;
      }, delayMs);
    };

    raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        if (cancelled) return;
        const scrollEl = scrollContainerRef.current;
        const bodyEl = contentRef.current;
        if (!scrollEl || !bodyEl) return;

        restoredDocKeyRef.current = restoreKey;
        isRestoringRef.current = true;
        isProgrammaticScrollRef.current = true;
        applySavedPosition(scrollEl, bodyEl);
        scheduleRelease(320);

        // One-shot recalibration after lazy images finish expanding layout (skipped if user scrolled)
        if (recalibrateTimerRef.current !== null) {
          window.clearTimeout(recalibrateTimerRef.current);
        }
        recalibrateTimerRef.current = window.setTimeout(() => {
          recalibrateTimerRef.current = null;
          if (cancelled || userScrolledRef.current) return;
          const el = scrollContainerRef.current;
          const body = contentRef.current;
          if (!el || !body) return;
          const { percent, scrollTop, scrollY, headingId } = latestProgressRef.current;
          if (
            (typeof percent === 'number' && percent > 0) ||
            (typeof scrollY === 'number' && scrollY > 0) ||
            (typeof scrollTop === 'number' && scrollTop > 0) ||
            Boolean(headingId)
          ) {
            isRestoringRef.current = true;
            isProgrammaticScrollRef.current = true;
            applySavedPosition(el, body);
            scheduleRelease(260);
          }
        }, 220);
      });
    });

    return () => {
      cancelled = true;
      if (raf1 !== null) window.cancelAnimationFrame(raf1);
      if (raf2 !== null) window.cancelAnimationFrame(raf2);
    };
  }, [loading, error, mermaidReady, doc.id, reloadVersion, localReloadTick, scrollToAnchor]);

  // Respond to runtime focusAnchor changes (e.g. clicking a note excerpt)
  useEffect(() => {
    if (!focusRequest?.anchor || loading || error || !mermaidReady) return;
    if (focusRequest.nonce === consumedFocusNonceRef.current) return;
    consumedFocusNonceRef.current = focusRequest.nonce;
    scrollToAnchor(focusRequest.anchor, true);
  }, [focusRequest, loading, error, mermaidReady, scrollToAnchor]);

  // Track scroll progress & active heading (strictly suppressed during initial load/restore)
  const handleScroll = useCallback(() => {
    if (isRestoringRef.current || isProgrammaticScrollRef.current) return;
    if (rafScrollRef.current !== null) return;
    rafScrollRef.current = window.requestAnimationFrame(() => {
      rafScrollRef.current = null;
      if (isRestoringRef.current || isProgrammaticScrollRef.current) return;
      const scrollEl = scrollContainerRef.current;
      const bodyEl = contentRef.current;
      if (!scrollEl || !bodyEl) return;

      userScrolledRef.current = true;
      const maxScroll = Math.max(0, scrollEl.scrollHeight - scrollEl.clientHeight);
      const currentTop = scrollEl.scrollTop;
      const percent =
        maxScroll <= 0 ? 100 : Math.min(100, Math.max(0, Math.round((currentTop / maxScroll) * 100)));
      setScrollPercent(percent);

      // Find the last heading whose top is above the container viewport threshold
      const containerRect = scrollEl.getBoundingClientRect();
      const headingEls = bodyEl.querySelectorAll<HTMLElement>('[data-heading-slug]');
      let currentHeadingId = '';
      let currentHeadingText = '';
      for (const el of headingEls) {
        const rect = el.getBoundingClientRect();
        if (rect.top - containerRect.top <= 96) {
          currentHeadingId = el.dataset.headingSlug ?? '';
          currentHeadingText = el.textContent?.trim() ?? '';
        } else {
          break;
        }
      }

      if (currentHeadingId) {
        setActiveHeadingId(currentHeadingId);
      }

      const nextProgress = {
        percent,
        scrollTop: Math.round(currentTop),
        scrollY: Math.round(currentTop),
        headingId: currentHeadingId || undefined,
        headingText: currentHeadingText || undefined
      };
      latestProgressRef.current = nextProgress;

      onProgressChangeRef.current?.({
        progressType: currentHeadingId ? 'heading_anchor' : 'scroll_percent',
        progress: nextProgress,
        userInteracted: true
      });
    });
  }, []);

  const handleUserPointerOrWheel = useCallback(() => {
    userScrolledRef.current = true;
    if (recalibrateTimerRef.current !== null) {
      window.clearTimeout(recalibrateTimerRef.current);
      recalibrateTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      if (rafScrollRef.current !== null) {
        window.cancelAnimationFrame(rafScrollRef.current);
      }
      if (restoreReleaseTimerRef.current !== null) {
        window.clearTimeout(restoreReleaseTimerRef.current);
      }
      if (recalibrateTimerRef.current !== null) {
        window.clearTimeout(recalibrateTimerRef.current);
      }
      if (selectionDebounceRef.current !== null) {
        window.clearTimeout(selectionDebounceRef.current);
      }
      if (activeFlashCleanupRef.current) {
        activeFlashCleanupRef.current();
        activeFlashCleanupRef.current = null;
      }
      onSelectionDetailChangeRef.current?.(null);
    };
  }, []);

  // Delegate clicks on code copy buttons and internal #hash links
  const handleContentClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;

      const copyBtn = target.closest<HTMLButtonElement>('.md-copy-btn');
      if (copyBtn) {
        e.preventDefault();
        const encoded = copyBtn.dataset.copyCode ?? '';
        let code = '';
        try {
          code = decodeURIComponent(encoded);
        } catch {
          code = encoded;
        }
        const writeCopy = async () => {
          try {
            await navigator.clipboard.writeText(code);
          } catch {
            const ta = document.createElement('textarea');
            ta.value = code;
            document.body.appendChild(ta);
            ta.select();
            document.execCommand('copy');
            document.body.removeChild(ta);
          }
          copyBtn.textContent = '已复制';
          copyBtn.dataset.copied = 'true';
          window.setTimeout(() => {
            copyBtn.textContent = '复制';
            delete copyBtn.dataset.copied;
          }, 1600);
        };
        void writeCopy();
        return;
      }

      const anchorEl = target.closest<HTMLAnchorElement>('a');
      if (anchorEl) {
        const href = anchorEl.getAttribute('href') ?? '';
        if (href.startsWith('#')) {
          e.preventDefault();
          const slug = safeDecodeSegment(href.slice(1));
          scrollToAnchor({ type: 'heading', headingId: slug }, true, true);
        }
      }
    },
    [scrollToAnchor]
  );

  // Report rich text selection to parent shell (for floating excerpt capsule, notes & AI Q&A)
  const reportSelection = useCallback(() => {
    const bodyEl = contentRef.current;
    const scrollEl = scrollContainerRef.current;
    const sel = window.getSelection();
    if (!bodyEl || !sel || sel.rangeCount === 0 || sel.isCollapsed) {
      if (hadSelectionRef.current) {
        hadSelectionRef.current = false;
        onSelectionChangeRef.current?.('');
        onSelectionDetailChangeRef.current?.(null);
      }
      return;
    }

    const range = sel.getRangeAt(0);
    const inArticle =
      bodyEl.contains(range.startContainer) || bodyEl.contains(range.endContainer);
    if (!inArticle) {
      if (hadSelectionRef.current) {
        hadSelectionRef.current = false;
        onSelectionDetailChangeRef.current?.(null);
      }
      return;
    }

    const text = normalizeQuoteText(sel.toString());
    if (text.length < 2) {
      if (hadSelectionRef.current) {
        hadSelectionRef.current = false;
        onSelectionChangeRef.current?.('');
        onSelectionDetailChangeRef.current?.(null);
      }
      return;
    }

    let rectObj = range.getBoundingClientRect();
    if (rectObj.width === 0 && rectObj.height === 0) {
      const rects = range.getClientRects();
      if (rects.length > 0) rectObj = rects[0];
    }

    const rect: ViewerSelectionRect | undefined =
      rectObj.width > 0 || rectObj.height > 0
        ? {
            top: rectObj.top,
            left: rectObj.left,
            bottom: rectObj.bottom,
            width: rectObj.width,
            height: rectObj.height
          }
        : undefined;

    const heading = findNearestPrecedingHeading(bodyEl, range.startContainer);
    const scrollY = scrollEl ? Math.round(scrollEl.scrollTop) : undefined;
    const maxScroll = scrollEl ? Math.max(0, scrollEl.scrollHeight - scrollEl.clientHeight) : 0;
    const percent =
      scrollEl && maxScroll > 0
        ? Math.min(100, Math.max(0, Math.round((scrollEl.scrollTop / maxScroll) * 1000) / 10))
        : scrollPercent;

    hadSelectionRef.current = true;
    onSelectionChangeRef.current?.(text);
    onSelectionDetailChangeRef.current?.({
      text,
      anchor: {
        type: 'selection',
        quote: text.slice(0, 400),
        headingId: heading.headingId,
        headingText: heading.headingText,
        scrollY,
        percent
      },
      rect
    });
  }, [scrollPercent]);

  useEffect(() => {
    const handleSelectionChange = () => {
      if (selectionDebounceRef.current !== null) {
        window.clearTimeout(selectionDebounceRef.current);
      }
      selectionDebounceRef.current = window.setTimeout(() => {
        selectionDebounceRef.current = null;
        reportSelection();
      }, 80);
    };
    document.addEventListener('selectionchange', handleSelectionChange);
    return () => {
      document.removeEventListener('selectionchange', handleSelectionChange);
      if (selectionDebounceRef.current !== null) {
        window.clearTimeout(selectionDebounceRef.current);
        selectionDebounceRef.current = null;
      }
    };
  }, [reportSelection]);

  // Register Markdown inline controls (TOC toggle + reading percent) into ReaderToolbar
  useEffect(() => {
    onToolbarSlotsChangeRef.current?.({
      inlineControls: (
        <MarkdownInlineControls
          headingCount={headings.length}
          tocOpen={tocOpen}
          scrollPercent={scrollPercent}
          isSplitView={isSplitView}
          onToggleToc={handleToggleToc}
        />
      )
    });
  }, [headings.length, tocOpen, scrollPercent, isSplitView, handleToggleToc]);

  useEffect(() => {
    return () => {
      onToolbarSlotsChangeRef.current?.(null);
    };
  }, []);

  const showTocSidebar = tocOpen && headings.length > 0;

  return (
    <div className="flex h-full min-h-0 flex-col bg-slate-50/70">
      {/* Main body: TOC + Scrollable Markdown canvas */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {showTocSidebar && (
          <aside className="flex w-56 shrink-0 flex-col border-r border-slate-200/80 bg-white/85">
            <div className="flex items-center justify-between gap-1.5 border-b border-slate-100 px-3 py-2 text-[11px] font-semibold tracking-wide text-slate-500 uppercase">
              <span className="inline-flex items-center gap-1.5">
                <ListTree className="h-3.5 w-3.5 text-indigo-500" />
                <span>文档大纲</span>
              </span>
              <button
                type="button"
                onClick={handleToggleToc}
                className="rounded p-0.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                title="收起目录大纲"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <nav className="flex-1 space-y-0.5 overflow-y-auto p-2">
              {headings.map((h) => {
                const isActive = h.id === activeHeadingId;
                const indentClass =
                  h.level === 1
                    ? 'pl-2 font-medium'
                    : h.level === 2
                      ? 'pl-4'
                      : h.level === 3
                        ? 'pl-6 text-[12px]'
                        : 'pl-8 text-[12px]';
                return (
                  <button
                    key={h.id}
                    type="button"
                    onClick={() =>
                      scrollToAnchor(
                        { type: 'heading', headingId: h.id, headingText: h.text },
                        true,
                        true
                      )
                    }
                    className={`block w-full truncate rounded-md py-1.5 pr-2 text-left text-xs transition ${indentClass} ${
                      isActive
                        ? 'bg-indigo-50 font-medium text-indigo-700'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                    }`}
                    title={h.text}
                  >
                    {h.text}
                  </button>
                );
              })}
            </nav>
          </aside>
        )}

        <div
          ref={scrollContainerRef}
          onScroll={handleScroll}
          onWheel={handleUserPointerOrWheel}
          onPointerDown={handleUserPointerOrWheel}
          className="min-w-0 flex-1 overflow-y-auto px-5 py-6 sm:px-8"
        >
          {loading ? (
            <div className="flex h-64 flex-col items-center justify-center gap-2 text-sm text-slate-500">
              <Loader2 className="h-6 w-6 animate-spin text-indigo-500" />
              <span>正在加载 Markdown 文档...</span>
            </div>
          ) : error ? (
            <div className="mx-auto mt-10 max-w-md rounded-xl border border-rose-200 bg-white p-5 text-center shadow-xs">
              <AlertCircle className="mx-auto mb-2 h-8 w-8 text-rose-500" />
              <div className="text-sm font-medium text-slate-800">读取 Markdown 文档失败</div>
              <p className="mt-1 text-xs text-slate-500">{error}</p>
              <button
                type="button"
                onClick={() => setLocalReloadTick((t) => t + 1)}
                className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                重试
              </button>
            </div>
          ) : !content.trim() ? (
            <div className="flex h-64 flex-col items-center justify-center gap-2 text-sm text-slate-400">
              <BookOpen className="h-7 w-7 text-slate-300" />
              <span>该 Markdown 文档当前为空</span>
            </div>
          ) : (
            <article
              ref={contentRef}
              onClick={handleContentClick}
              onMouseUp={reportSelection}
              onKeyUp={reportSelection}
              tabIndex={-1}
              className="md-prose mx-auto max-w-3xl rounded-xl border border-slate-200/80 bg-white px-7 py-8 shadow-xs focus:outline-none sm:px-10 sm:py-10"
              dangerouslySetInnerHTML={{ __html: html }}
            />
          )}
        </div>
      </div>
    </div>
  );
}
