import type {
  DocumentCategory,
  DocumentFileType,
  DocumentRecord,
  DocumentStatus,
  LinkStatus
} from '@shared/types';

export const CATEGORY_OPTIONS: Array<{
  value: DocumentCategory;
  label: string;
  badgeClass: string;
  dotClass: string;
}> = [
  {
    value: 'tech',
    label: '技术',
    badgeClass: 'bg-sky-50 text-sky-700 border-sky-200/80',
    dotClass: 'bg-sky-500'
  },
  {
    value: 'requirement',
    label: '需求',
    badgeClass: 'bg-violet-50 text-violet-700 border-violet-200/80',
    dotClass: 'bg-violet-500'
  },
  {
    value: 'dev',
    label: '开发',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200/80',
    dotClass: 'bg-emerald-500'
  },
  {
    value: 'uncategorized',
    label: '未分类',
    badgeClass: 'bg-slate-100 text-slate-600 border-slate-200/80',
    dotClass: 'bg-slate-400'
  }
];

export const CATEGORY_MAP: Record<DocumentCategory, (typeof CATEGORY_OPTIONS)[number]> = {
  tech: CATEGORY_OPTIONS[0],
  requirement: CATEGORY_OPTIONS[1],
  dev: CATEGORY_OPTIONS[2],
  uncategorized: CATEGORY_OPTIONS[3]
};

export const STATUS_META: Record<
  DocumentStatus,
  { label: string; badgeClass: string; dotClass: string }
> = {
  unread: {
    label: '待读',
    badgeClass: 'bg-amber-50 text-amber-700 border-amber-200/90',
    dotClass: 'bg-amber-500'
  },
  reading: {
    label: '阅读中',
    badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200/90',
    dotClass: 'bg-indigo-500'
  },
  done: {
    label: '已读',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200/90',
    dotClass: 'bg-emerald-500'
  },
  pinned: {
    label: '常驻参考',
    badgeClass: 'bg-purple-50 text-purple-700 border-purple-200/90',
    dotClass: 'bg-purple-500'
  },
  archived: {
    label: '已归档',
    badgeClass: 'bg-slate-100 text-slate-600 border-slate-200/90',
    dotClass: 'bg-slate-400'
  }
};

export const FILE_TYPE_META: Record<
  DocumentFileType,
  { label: string; short: string; badgeClass: string }
> = {
  md: {
    label: 'Markdown',
    short: 'MD',
    badgeClass: 'bg-blue-50 text-blue-700 border-blue-200/80'
  },
  html: {
    label: 'HTML',
    short: 'HTML',
    badgeClass: 'bg-orange-50 text-orange-700 border-orange-200/80'
  },
  pdf: {
    label: 'PDF',
    short: 'PDF',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200/80'
  },
  txt: {
    label: '纯文本',
    short: 'TXT',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200/80'
  },
  image: {
    label: '图片',
    short: 'IMG',
    badgeClass: 'bg-teal-50 text-teal-700 border-teal-200/80'
  }
};

export const LINK_STATUS_META: Record<
  LinkStatus,
  { label: string; badgeClass: string }
> = {
  ok: {
    label: '正常',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200/80'
  },
  missing: {
    label: '已失链',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200/90'
  },
  modified: {
    label: '源文件已更新',
    badgeClass: 'bg-orange-50 text-orange-700 border-orange-200/90'
  }
};

export const TAG_COLOR_PALETTE = [
  '#3b82f6',
  '#6366f1',
  '#8b5cf6',
  '#ec4899',
  '#f97316',
  '#10b981',
  '#06b6d4',
  '#64748b'
] as const;

export function getProgressPercent(doc: DocumentRecord): number {
  const { progress, progressType } = doc;
  if (progressType === 'pdf_page' && progress.page && progress.totalPages && progress.totalPages > 0) {
    return Math.max(0, Math.min(100, Math.round((progress.page / progress.totalPages) * 100)));
  }
  if (typeof progress.percent === 'number' && !Number.isNaN(progress.percent)) {
    const normalized = progress.percent <= 1 && progress.percent > 0 ? progress.percent * 100 : progress.percent;
    return Math.max(0, Math.min(100, Math.round(normalized)));
  }
  if (doc.fileType === 'image' || progressType === 'image_view') {
    if (
      doc.status === 'done' ||
      doc.status === 'reading' ||
      Boolean(doc.lastOpenedAt) ||
      typeof progress.zoom === 'number'
    ) {
      return 100;
    }
    return 0;
  }
  return doc.status === 'done' ? 100 : 0;
}

export function formatReadingProgress(doc: DocumentRecord): {
  percent: number;
  label: string;
  detail?: string;
} {
  const percent = getProgressPercent(doc);
  const { progress, progressType } = doc;

  if (doc.fileType === 'image' || progressType === 'image_view') {
    const zoomPct =
      typeof progress.zoom === 'number' && !Number.isNaN(progress.zoom) && progress.zoom > 0
        ? Math.round(progress.zoom <= 10 ? progress.zoom * 100 : progress.zoom)
        : null;
    const normalizedRotation =
      typeof progress.rotation === 'number' && !Number.isNaN(progress.rotation)
        ? ((Math.round(progress.rotation) % 360) + 360) % 360
        : 0;
    const extras: string[] = [];
    if (zoomPct !== null) {
      extras.push(`缩放 ${zoomPct}%`);
    }
    if (normalizedRotation !== 0) {
      extras.push(`旋转 ${normalizedRotation}°`);
    }
    const statusLabel =
      doc.status === 'done'
        ? '已看完'
        : doc.status === 'reading' || doc.lastOpenedAt || zoomPct !== null
          ? '已查看'
          : '待查看';
    const detail = extras.length > 0 ? extras.join(' · ') : undefined;
    return {
      percent,
      label: detail ? `${statusLabel} · ${detail}` : statusLabel,
      detail
    };
  }

  if (progressType === 'pdf_page' && progress.page) {
    const pageStr = progress.totalPages ? `P.${progress.page}/${progress.totalPages}` : `P.${progress.page}`;
    return {
      percent,
      label: pageStr,
      detail: `${percent}%`
    };
  }

  if (progress.headingText) {
    return {
      percent,
      label: `${percent}% · §${progress.headingText}`,
      detail: progress.headingText
    };
  }

  const lineNo = progress.line ?? progress.lineNumber;
  if (progressType === 'line_number' && lineNo) {
    return {
      percent,
      label: `${percent}% · 第 ${lineNo} 行`
    };
  }

  return {
    percent,
    label: percent > 0 ? `已读 ${percent}%` : '刚打开'
  };
}

export function formatRelativeTime(timestamp: number | null | undefined): string {
  if (!timestamp) return '尚未打开';
  const diffMs = Date.now() - timestamp;
  if (diffMs < 0) return '刚刚';
  const minutes = Math.floor(diffMs / 60000);
  if (minutes < 1) return '刚刚';
  if (minutes < 60) return `${minutes} 分钟前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} 小时前`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days} 天前`;
  const d = new Date(timestamp);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function formatShortDir(dirPath: string): string {
  if (!dirPath) return '未知目录';
  const parts = dirPath.replace(/[/\\]+$/, '').split(/[/\\]/).filter(Boolean);
  if (parts.length <= 2) return parts.join('/') || dirPath;
  return `${parts[parts.length - 2]}/${parts[parts.length - 1]}`;
}

export function formatFolderName(dirPath: string): string {
  if (!dirPath) return '未命名目录';
  const parts = dirPath.replace(/[/\\]+$/, '').split(/[/\\]/).filter(Boolean);
  return parts[parts.length - 1] ?? dirPath;
}

export function formatFileSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
