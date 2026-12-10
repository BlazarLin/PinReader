import type {
  AiConfig,
  AiQaRequest,
  AiQaResult,
  AiSummaryResult,
  DocumentCategory
} from '@shared/types';
import type { WorkbenchDatabase } from '../db';
import { extractText } from './textExtractor';

interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

const VALID_CATEGORIES = new Set<DocumentCategory>([
  'tech',
  'requirement',
  'dev',
  'uncategorized'
]);

const MAX_PROMPT_DOC_CHARS = 12_000;
const REQUEST_TIMEOUT_MS = 30_000;

export function estimateReadMinutes(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 1;

  const cjkMatches = trimmed.match(/[\u4e00-\u9fff\u3400-\u4dbf]/g);
  const cjkCount = cjkMatches ? cjkMatches.length : 0;

  const nonCjkText = trimmed.replace(/[\u4e00-\u9fff\u3400-\u4dbf]/g, ' ');
  const latinWords = nonCjkText.split(/\s+/).filter(Boolean).length;

  const minutes = cjkCount / 350 + latinWords / 220;
  return Math.max(1, Math.ceil(minutes));
}

function validateAiConfig(config: AiConfig, requireEnabled = true): string | null {
  if (requireEnabled && !config.enabled) {
    return 'AI 助手未启用，请在设置中开启并配置模型服务。';
  }
  if (!config.baseUrl || !config.baseUrl.trim()) {
    return 'AI 服务地址 (Base URL) 未配置。';
  }
  if (!config.model || !config.model.trim()) {
    return 'AI 模型名称未配置。';
  }
  if (config.provider === 'openai' && (!config.apiKey || !config.apiKey.trim())) {
    return 'OpenAI 模式需要配置有效的 API Key。';
  }
  return null;
}

function stripCodeFences(raw: string): string {
  const trimmed = raw.trim();
  const match = /^```(?:json)?\s*\r?\n([\s\S]*?)\r?\n```$/i.exec(trimmed);
  return match ? match[1].trim() : trimmed;
}

function parseSummaryPayload(
  rawText: string,
  fallbackMinutes: number
): {
  oneLiner: string;
  bullets: string[];
  estimatedReadMinutes: number;
  suggestedCategory?: DocumentCategory;
  suggestedTags?: string[];
} {
  const cleaned = stripCodeFences(rawText);
  try {
    const parsed = JSON.parse(cleaned) as Record<string, unknown>;
    const bullets = Array.isArray(parsed.bullets)
      ? parsed.bullets
          .map((item) => String(item).trim())
          .filter(Boolean)
          .slice(0, 5)
      : [];

    const oneLiner =
      typeof parsed.oneLiner === 'string' && parsed.oneLiner.trim()
        ? parsed.oneLiner.trim()
        : (bullets[0] ?? '');

    const rawMinutes = Number(parsed.estimatedReadMinutes);
    const estimatedReadMinutes =
      Number.isFinite(rawMinutes) && rawMinutes >= 1
        ? Math.round(rawMinutes)
        : fallbackMinutes;

    const rawCat = typeof parsed.suggestedCategory === 'string' ? parsed.suggestedCategory : '';
    const suggestedCategory = VALID_CATEGORIES.has(rawCat as DocumentCategory)
      ? (rawCat as DocumentCategory)
      : undefined;

    const suggestedTags = Array.isArray(parsed.suggestedTags)
      ? parsed.suggestedTags
          .map((t) => String(t).trim())
          .filter(Boolean)
          .slice(0, 5)
      : undefined;

    return {
      oneLiner,
      bullets,
      estimatedReadMinutes,
      suggestedCategory,
      suggestedTags
    };
  } catch {
    const lines = cleaned
      .split(/\r?\n/)
      .map((line) => line.replace(/^[-*•\d.)\s]+/, '').trim())
      .filter(Boolean);
    const bullets = lines.slice(0, 3);
    return {
      oneLiner: bullets[0] ?? cleaned.slice(0, 120),
      bullets,
      estimatedReadMinutes: fallbackMinutes
    };
  }
}

export class AiService {
  constructor(
    private readonly db: WorkbenchDatabase,
    private readonly fetchImpl: typeof fetch = globalThis.fetch
  ) {}

  private async chatCompletion(
    config: AiConfig,
    messages: ChatMessage[],
    maxTokensOverride?: number
  ): Promise<string> {
    const baseUrl = config.baseUrl.trim().replace(/\/+$/, '');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      if (config.provider === 'ollama') {
        const response = await this.fetchImpl(`${baseUrl}/api/chat`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            model: config.model.trim(),
            messages,
            stream: false,
            options: {
              temperature: config.temperature,
              num_predict: maxTokensOverride ?? config.maxTokens
            }
          }),
          signal: controller.signal
        });

        if (!response.ok) {
          const detail = await response.text().catch(() => '');
          throw new Error(
            `Ollama API 返回错误 (${response.status}): ${detail.slice(0, 200) || response.statusText}`
          );
        }

        const data = (await response.json()) as {
          message?: { content?: string };
          response?: string;
        };
        const content = data.message?.content ?? data.response;
        if (!content || !content.trim()) {
          throw new Error('Ollama 返回了空响应内容。');
        }
        return content.trim();
      }

      // OpenAI-compatible endpoint
      const headers: Record<string, string> = {
        'Content-Type': 'application/json'
      };
      if (config.apiKey.trim()) {
        headers.Authorization = `Bearer ${config.apiKey.trim()}`;
      }

      const response = await this.fetchImpl(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: config.model.trim(),
          messages,
          temperature: config.temperature,
          max_tokens: maxTokensOverride ?? config.maxTokens
        }),
        signal: controller.signal
      });

      if (!response.ok) {
        const detail = await response.text().catch(() => '');
        throw new Error(
          `OpenAI API 返回错误 (${response.status}): ${detail.slice(0, 200) || response.statusText}`
        );
      }

      const data = (await response.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = data.choices?.[0]?.message?.content;
      if (!content || !content.trim()) {
        throw new Error('模型服务返回了空响应内容。');
      }
      return content.trim();
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw new Error('AI 请求超时，请检查网络或模型服务状态。');
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  async summarizeAndTriage(documentId: string): Promise<AiSummaryResult> {
    const now = Date.now();
    const config = this.db.settings.getAll().ai;
    const configError = validateAiConfig(config, true);
    if (configError) {
      return {
        ok: false,
        error: configError,
        documentId,
        bullets: [],
        oneLiner: '',
        estimatedReadMinutes: 0,
        generatedAt: now
      };
    }

    const doc = this.db.documents.getById(documentId);
    if (!doc) {
      return {
        ok: false,
        error: `文档不存在: ${documentId}`,
        documentId,
        bullets: [],
        oneLiner: '',
        estimatedReadMinutes: 0,
        generatedAt: now
      };
    }

    const bodyText = await extractText(doc.filePath, doc.fileType);
    const fallbackMinutes = estimateReadMinutes(bodyText);
    const excerpt = bodyText.slice(0, MAX_PROMPT_DOC_CHARS);

    if (!excerpt.trim()) {
      return {
        ok: false,
        error:
          doc.fileType === 'image'
            ? '当前图片文件不包含可提取的文本内容，暂不支持纯文本摘要生成。'
            : '无法提取文档正文内容（文件可能为空或不可读）。',
        documentId,
        bullets: [],
        oneLiner: '',
        estimatedReadMinutes: fallbackMinutes,
        generatedAt: Date.now()
      };
    }

    const messages: ChatMessage[] = [
      {
        role: 'system',
        content: [
          '你是资深技术文档阅读助手。请分析给定文档并返回严格合法的 JSON（不要输出其他解释文本），格式如下：',
          '{',
          '  "oneLiner": "一句话概括文档核心目的",',
          '  "bullets": ["要点1", "要点2", "要点3"],',
          '  "estimatedReadMinutes": 3,',
          '  "suggestedCategory": "tech" | "requirement" | "dev" | "uncategorized",',
          '  "suggestedTags": ["标签1", "标签2"]',
          '}'
        ].join('\n')
      },
      {
        role: 'user',
        content: `文档标题：${doc.title}\n文件类型：${doc.fileType}\n当前分类：${doc.category}\n预估阅读分钟数参考：${fallbackMinutes}\n\n文档正文：\n${excerpt}`
      }
    ];

    try {
      const rawAnswer = await this.chatCompletion(config, messages);
      const parsed = parseSummaryPayload(rawAnswer, fallbackMinutes);

      if (parsed.oneLiner) {
        this.db.documents.update(doc.id, { summary: parsed.oneLiner });
        this.db.syncDocumentSearchIndex(doc.id, bodyText);
      }

      return {
        ok: true,
        documentId: doc.id,
        bullets: parsed.bullets,
        oneLiner: parsed.oneLiner,
        estimatedReadMinutes: parsed.estimatedReadMinutes,
        suggestedCategory: parsed.suggestedCategory,
        suggestedTags: parsed.suggestedTags,
        generatedAt: Date.now()
      };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'AI 摘要生成失败。',
        documentId: doc.id,
        bullets: [],
        oneLiner: '',
        estimatedReadMinutes: fallbackMinutes,
        generatedAt: Date.now()
      };
    }
  }

  async askDocument(req: AiQaRequest): Promise<AiQaResult> {
    const now = Date.now();
    const config = this.db.settings.getAll().ai;
    const configError = validateAiConfig(config, true);
    if (configError) {
      return {
        ok: false,
        error: configError,
        answer: '',
        generatedAt: now
      };
    }

    if (!req.question || !req.question.trim()) {
      return {
        ok: false,
        error: '请输入要提问的内容。',
        answer: '',
        generatedAt: now
      };
    }

    const doc = this.db.documents.getById(req.documentId);
    if (!doc) {
      return {
        ok: false,
        error: `文档不存在: ${req.documentId}`,
        answer: '',
        generatedAt: now
      };
    }

    const bodyText = await extractText(doc.filePath, doc.fileType);
    const excerpt = bodyText.slice(0, MAX_PROMPT_DOC_CHARS);

    if (doc.fileType === 'image' && !excerpt.trim() && !req.selectedText?.trim()) {
      return {
        ok: false,
        error: '当前位图图片暂无可提取的文本内容，暂不支持纯文本问答。',
        answer: '',
        generatedAt: Date.now()
      };
    }

    const contextSections: string[] = [`文档标题：${doc.title}`];
    if (req.selectedText && req.selectedText.trim()) {
      contextSections.push(`用户高亮选区：\n${req.selectedText.trim()}`);
    }
    if (excerpt.trim()) {
      contextSections.push(`文档正文参考：\n${excerpt}`);
    }

    const messages: ChatMessage[] = [
      {
        role: 'system',
        content:
          '你是严谨的技术文档问答助手。请严格依据提供的文档内容与高亮选区回答用户问题；如果文档中未提及相关信息，请明确说明。'
      },
      {
        role: 'user',
        content: `${contextSections.join('\n\n')}\n\n问题：${req.question.trim()}`
      }
    ];

    try {
      const answer = await this.chatCompletion(config, messages);
      return {
        ok: true,
        answer,
        generatedAt: Date.now()
      };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'AI 问答请求失败。',
        answer: '',
        generatedAt: Date.now()
      };
    }
  }

  async testConnection(
    overrideConfig?: AiConfig
  ): Promise<{ ok: boolean; message: string }> {
    const config = overrideConfig ?? this.db.settings.getAll().ai;
    const configError = validateAiConfig(config, !overrideConfig);
    if (configError) {
      return { ok: false, message: configError };
    }

    try {
      await this.chatCompletion(
        config,
        [{ role: 'user', content: 'Reply with OK only.' }],
        16
      );
      return {
        ok: true,
        message: `连接成功 (${config.provider} / ${config.model})`
      };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : 'AI 连接测试失败。'
      };
    }
  }
}
