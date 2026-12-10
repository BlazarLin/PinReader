import { readFile } from 'fs/promises';
import type { DocumentFileType } from '@shared/types';
import { decodeHtmlEntities, isSvgFile } from './fileUtils';

const MAX_EXTRACTED_CHARS = 1_500_000;

function trimOutput(text: string): string {
  const normalized = text
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return normalized.length > MAX_EXTRACTED_CHARS
    ? normalized.slice(0, MAX_EXTRACTED_CHARS)
    : normalized;
}

export function extractMarkdownPlainText(raw: string): string {
  let text = raw.replace(/^\uFEFF/, '');
  // Strip optional YAML frontmatter
  text = text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '');

  // Preserve fenced code blocks and inline code spans verbatim so code identifiers/operators aren't mangled
  const preservedCode: string[] = [];
  const stashCode = (code: string): string => {
    const idx = preservedCode.length;
    preservedCode.push(code);
    return `\u0000CODE_${idx}\u0000`;
  };

  text = text.replace(
    /^[ \t]*(`{3,}|~{3,})[^\n]*\r?\n([\s\S]*?)^[ \t]*\1[ \t]*$/gm,
    (_match, _fence: string, body: string) => stashCode(body)
  );
  text = text.replace(/`([^`\r\n]+)`/g, (_match, code: string) => stashCode(code));

  // Remove HTML comments
  text = text.replace(/<!--[\s\S]*?-->/g, ' ');
  // Keep image alt text and link text, discard URLs
  text = text.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1');
  text = text.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
  // Strip stray unclosed code fence delimiters
  text = text.replace(/^[ \t]*```[^\n]*$/gm, '');
  text = text.replace(/^[ \t]*~~~[^\n]*$/gm, '');
  // Strip heading hashes, blockquotes, horizontal rules, list markers
  text = text.replace(/^[ \t]*#{1,6}[ \t]+/gm, '');
  text = text.replace(/^[ \t]*>[ \t]?/gm, '');
  text = text.replace(/^[ \t]*([-*_]){3,}[ \t]*$/gm, '');
  text = text.replace(/^[ \t]*[-*+][ \t]+/gm, '');
  text = text.replace(/^[ \t]*\d+\.[ \t]+/gm, '');
  // Strip inline emphasis while honoring CommonMark/GFM intra-word underscore rules
  text = text.replace(/\*\*(\S(?:[^\n]*?\S)?)\*\*/g, '$1');
  text = text.replace(/(?<![\p{L}\p{N}_])__(\S(?:[^\n]*?\S)?)__(?![\p{L}\p{N}_])/gu, '$1');
  text = text.replace(/(?<!\*)\*(\S(?:[^\n*]*?\S)?)\*(?!\*)/g, '$1');
  text = text.replace(/(?<![\p{L}\p{N}_])_(\S(?:[^\n_]*?\S)?)_(?![\p{L}\p{N}_])/gu, '$1');
  text = text.replace(/~~(\S(?:[^\n]*?\S)?)~~/g, '$1');
  // Strip residual inline HTML tags
  text = text.replace(/<[^>]+>/g, ' ');
  text = decodeHtmlEntities(text);

  // Restore preserved code contents
  text = text.replace(/\u0000CODE_(\d+)\u0000/g, (_match, idx: string) => {
    return preservedCode[Number(idx)] ?? '';
  });

  return trimOutput(text);
}

export function extractHtmlPlainText(raw: string): string {
  let text = raw.replace(/^\uFEFF/, '');
  text = text.replace(/<!--[\s\S]*?-->/g, ' ');
  text = text.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ');
  text = text.replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ');
  text = text.replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, ' ');
  text = text.replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, ' ');
  text = text.replace(/<\/(p|div|section|article|header|footer|li|tr|h[1-6]|br|blockquote|pre)>/gi, '\n');
  text = text.replace(/<br\s*\/?>/gi, '\n');
  text = text.replace(/<[^>]+>/g, ' ');
  text = decodeHtmlEntities(text);
  return trimOutput(text);
}

export function extractSvgPlainText(raw: string): string {
  const cleaned = raw.replace(/^\uFEFF/, '').replace(/<!--[\s\S]*?-->/g, ' ');
  const chunks: string[] = [];
  const tagRegex = /<(title|desc|text)\b[^>]*>([\s\S]*?)<\/\1>/gi;
  let match: RegExpExecArray | null;
  while ((match = tagRegex.exec(cleaned)) !== null) {
    const inner = decodeHtmlEntities(match[2].replace(/<[^>]+>/g, ' '))
      .replace(/\s+/g, ' ')
      .trim();
    if (inner) {
      chunks.push(inner);
    }
  }
  return trimOutput(chunks.join('\n'));
}

async function extractPdfPlainText(filePath: string): Promise<string> {
  const buffer = await readFile(filePath);
  const data = new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const loadingTask = pdfjs.getDocument({
    data,
    useWorkerFetch: false,
    disableFontFace: true,
    verbosity: 0
  });

  const pdfDoc = await loadingTask.promise;
  try {
    const pages: string[] = [];
    for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum++) {
      const page = await pdfDoc.getPage(pageNum);
      try {
        const textContent = await page.getTextContent();
        const pageChunks: string[] = [];
        for (const item of textContent.items) {
          if ('str' in item && typeof item.str === 'string') {
            pageChunks.push(item.str);
            if ('hasEOL' in item && item.hasEOL) {
              pageChunks.push('\n');
            } else {
              pageChunks.push(' ');
            }
          }
        }
        const pageText = pageChunks.join('').trim();
        if (pageText) {
          pages.push(pageText);
        }
      } finally {
        page.cleanup();
      }
    }
    return trimOutput(pages.join('\n\n'));
  } finally {
    await pdfDoc.destroy();
  }
}

/**
 * Extracts searchable plain text from md/html/txt/pdf files.
 * Gracefully degrades to empty string on any read/parse failure so indexing never blocks.
 */
export async function extractText(
  filePath: string,
  fileType: DocumentFileType
): Promise<string> {
  try {
    switch (fileType) {
      case 'txt': {
        const raw = await readFile(filePath, 'utf8');
        return trimOutput(raw);
      }
      case 'md': {
        const raw = await readFile(filePath, 'utf8');
        return extractMarkdownPlainText(raw);
      }
      case 'html': {
        const raw = await readFile(filePath, 'utf8');
        return extractHtmlPlainText(raw);
      }
      case 'pdf': {
        return await extractPdfPlainText(filePath);
      }
      case 'image': {
        if (isSvgFile(filePath)) {
          const raw = await readFile(filePath, 'utf8');
          return extractSvgPlainText(raw);
        }
        return '';
      }
      default:
        return '';
    }
  } catch {
    return '';
  }
}
