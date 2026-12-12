import type { NoteAnchor, ReadingNote } from './types';

export interface ResolvedNoteDisplay {
  /** Only set when the note has a distinct custom title not redundant with quote/content. */
  displayTitle: string | null;
  /** True when the note is a pure excerpt (quote exists and content has no separate annotation). */
  isPureExcerpt: boolean;
  /** The single body text to show when isPureExcerpt is true. */
  excerptBody: string | null;
  /** The quote block to show when both quote and a distinct annotation exist. */
  displayQuote: string | null;
  /** The annotation / plain body text to show when not a pure excerpt. */
  displayAnnotation: string | null;
}

/**
 * Normalize note text for deduplication comparisons:
 * - collapse consecutive whitespace into a single space
 * - trim leading and trailing whitespace
 * - strip trailing ASCII or Unicode ellipsis ("...", "…") and re-trim
 */
export function normalizeNoteText(text: string | null | undefined): string {
  if (!text) return '';
  return text
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/(?:\.\.\.|…)+$/g, '')
    .trim();
}

/**
 * Resolve what fields of a reading note should actually be rendered, eliminating
 * redundant titles (empty, equal to, or prefix of quote/content) and redundant
 * quote/content pairs (pure excerpts saved without extra commentary).
 *
 * Fully backwards-compatible with legacy notes stored with auto-generated titles.
 */
export function resolveNoteDisplay(
  note: Pick<ReadingNote, 'title' | 'content' | 'anchor'>
): ResolvedNoteDisplay {
  const rawTitle = (note.title ?? '').trim();
  const rawQuote = (note.anchor?.quote ?? '').trim();
  const rawContent = (note.content ?? '').trim();

  const normTitle = normalizeNoteText(rawTitle);
  const normQuote = normalizeNoteText(rawQuote);
  const normContent = normalizeNoteText(rawContent);

  const isPureExcerpt =
    Boolean(normQuote) &&
    (!normContent ||
      normQuote === normContent ||
      (normQuote.length >= 200 && normContent.startsWith(normQuote)));

  const bodyCandidates = [normQuote, normContent].filter(Boolean);
  const isRedundantTitle =
    !normTitle ||
    bodyCandidates.some((body) => normTitle === body || body.startsWith(normTitle));

  const displayTitle = isRedundantTitle ? null : rawTitle;

  if (isPureExcerpt) {
    return {
      displayTitle,
      isPureExcerpt: true,
      excerptBody: rawContent || rawQuote,
      displayQuote: null,
      displayAnnotation: null
    };
  }

  return {
    displayTitle,
    isPureExcerpt: false,
    excerptBody: null,
    displayQuote: rawQuote || null,
    displayAnnotation: rawContent || null
  };
}

/**
 * Compact location badge text for a note anchor:
 * - PDF page -> "P.2"
 * - Heading -> "§ 章节标题"
 * - Line -> "L.42"
 * - Percent -> "48%"
 * - Selection fallback -> "选区摘录"
 */
export function formatAnchorBadge(anchor: NoteAnchor | null | undefined): string {
  if (!anchor) return '';
  if (typeof anchor.page === 'number') return `P.${anchor.page}`;
  if (anchor.headingText) return `§ ${anchor.headingText}`;
  if (anchor.headingId) return `§ ${anchor.headingId}`;
  if (typeof anchor.line === 'number') return `L.${anchor.line}`;
  if (typeof anchor.percent === 'number') return `${Math.round(anchor.percent)}%`;
  if (anchor.quote) return '选区摘录';
  return '文档锚点';
}
