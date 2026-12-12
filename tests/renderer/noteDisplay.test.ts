import { describe, expect, it } from 'vitest';
import {
  formatAnchorBadge,
  normalizeNoteText,
  resolveNoteDisplay
} from '@shared/noteDisplay';

describe('noteDisplay helpers', () => {
  it('normalizes whitespace and strips trailing ellipsis', () => {
    expect(normalizeNoteText('  2026 年基本功   总结...  ')).toBe('2026 年基本功 总结');
    expect(normalizeNoteText('2026 年基本功…')).toBe('2026 年基本功');
    expect(normalizeNoteText('多行\n\t文本……')).toBe('多行 文本');
    expect(normalizeNoteText('   ...  ')).toBe('');
  });

  it('deduplicates pure excerpt where title === quote === content', () => {
    const text = '保持信息密度是高效阅读复盘的核心原则';
    const result = resolveNoteDisplay({
      title: text,
      content: text,
      anchor: { type: 'selection', quote: text }
    });

    expect(result.displayTitle).toBeNull();
    expect(result.isPureExcerpt).toBe(true);
    expect(result.excerptBody).toBe(text);
    expect(result.displayQuote).toBeNull();
    expect(result.displayAnnotation).toBeNull();
  });

  it('hides truncated prefix title ending with ellipsis', () => {
    const full = '2026 年基本功：在 AI 辅助开发时代，高密度复盘能力决定迭代质量。';
    const result = resolveNoteDisplay({
      title: '2026 年基本功：在 AI 辅助开发时代...',
      content: full,
      anchor: { type: 'selection', quote: full }
    });

    expect(result.displayTitle).toBeNull();
    expect(result.isPureExcerpt).toBe(true);
    expect(result.excerptBody).toBe(full);
  });

  it('preserves distinct custom title on pure excerpt', () => {
    const quote = '所有写入操作必须经过 WAL 模式串行化';
    const result = resolveNoteDisplay({
      title: '架构核心约束',
      content: quote,
      anchor: { type: 'selection', quote }
    });

    expect(result.displayTitle).toBe('架构核心约束');
    expect(result.isPureExcerpt).toBe(true);
    expect(result.excerptBody).toBe(quote);
  });

  it('shows compact quote and separate annotation when content differs from quote', () => {
    const quote = '2026 年基本功：先验证再扩展';
    const annotation = '落地到当前工作台，意味着先保证一屏可见 8~10 条笔记。';
    const result = resolveNoteDisplay({
      title: '2026 年基本功…',
      content: annotation,
      anchor: { type: 'selection', quote }
    });

    expect(result.displayTitle).toBeNull();
    expect(result.isPureExcerpt).toBe(false);
    expect(result.displayQuote).toBe(quote);
    expect(result.displayAnnotation).toBe(annotation);
  });

  it('shows custom title, quote and annotation when all three are distinct', () => {
    const result = resolveNoteDisplay({
      title: '关键设计决策',
      content: '建议后续补充端到端回归脚本。',
      anchor: { type: 'selection', quote: '使用隔离 user-data-dir 防止污染用户数据' }
    });

    expect(result.displayTitle).toBe('关键设计决策');
    expect(result.isPureExcerpt).toBe(false);
    expect(result.displayQuote).toBe('使用隔离 user-data-dir 防止污染用户数据');
    expect(result.displayAnnotation).toBe('建议后续补充端到端回归脚本。');
  });

  it('deduplicates long selection where anchor.quote was sliced to 400 chars', () => {
    const longText = '核心原理段落内容测试。'.repeat(50);
    const result = resolveNoteDisplay({
      title: `${longText.slice(0, 32)}…`,
      content: longText,
      anchor: { type: 'selection', quote: longText.slice(0, 400) }
    });

    expect(result.displayTitle).toBeNull();
    expect(result.isPureExcerpt).toBe(true);
    expect(result.excerptBody).toBe(longText);
  });

  it('formats compact anchor badges', () => {
    expect(formatAnchorBadge({ type: 'pdf_page', page: 3 })).toBe('P.3');
    expect(formatAnchorBadge({ type: 'heading', headingText: '架构设计' })).toBe('§ 架构设计');
    expect(formatAnchorBadge({ type: 'line', line: 42 })).toBe('L.42');
    expect(formatAnchorBadge({ type: 'scroll', percent: 48.4 })).toBe('48%');
    expect(formatAnchorBadge({ type: 'selection', quote: 'hello' })).toBe('选区摘录');
    expect(formatAnchorBadge(null)).toBe('');
  });
});
