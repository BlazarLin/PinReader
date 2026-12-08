import { readFile } from 'fs/promises';
import type { DocumentFileType } from '@shared/types';
import { decodeHtmlEntities } from './fileUtils';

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
  // Remove HTML comments
  text = text.replace(/<!--[\s\S]*?-->/g, ' ');
  // Keep image alt text and link text, discard URLs
  text = text.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1');
  text = text.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
  // Strip code fence delimiter lines while preserving code content
  text = text.replace(/^[ \t]*```[^\n]*$/gm, '');
  text = text.replace(/^[ \t]*~~~[^\n]*$/gm, '');
  // Strip heading hashes, blockquotes, horizontal rules, list markers
  text = text.replace(/^[ \t]*#{1,6}[ \t]+/gm, '');
  text = text.replace(/^[ \t]*>[ \t]?/gm, '');
  text = text.replace(/^[ \t]*([-*_]){3,}[ \t]*$/gm, '');
  text = text.replace(/^[ \t]*[-*+][ \t]+/gm, '');
  text = text.replace(/^[ \t]*\d+\.[ \t]+/gm, '');
  // Strip inline emphasis and inline code backticks
  text = text.replace(/`([^`]+)`/g, '$1');
  text = text.replace(/(\*\*|__)(.*?)\1/g, '$2');
  text = text.replace(/(\*|_)(.*?)\1/g, '$2');
  text = text.replace(/~~(.*?)~~/g, '$1');
  // Strip residual inline HTML tags
  text = text.replace(/<[^>]+>/g, ' ');
  return trimOutput(decodeHtmlEntities(text));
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
      default:
        return '';
    }
  } catch {
    return '';
  }
}
