import {
  BadGatewayException,
  BadRequestException,
  Injectable,
  Logger,
} from '@nestjs/common';
import type {
  AIChatMessage,
  AIProxyChatRequest,
  AIProxyChatResponse,
  AIToolCall,
} from '@shared/api.interface';

const FORBIDDEN_HOSTNAMES = new Set([
  'localhost',
  '127.0.0.1',
  '::1',
  '[::1]',
  '0.0.0.0',
]);

function isPrivateOrLocalHostname(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (FORBIDDEN_HOSTNAMES.has(host)) return true;
  if (host.endsWith('.local') || host.endsWith('.internal')) return true;

  // Reject IPv4 private / loopback / link-local / CGNAT ranges
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }

  // Reject IPv6 loopback / link-local / ULA
  if (
    host === '::' ||
    host === '::1' ||
    host.startsWith('fe80:') ||
    host.startsWith('fc') ||
    host.startsWith('fd')
  ) {
    return true;
  }

  return false;
}

function normalizeCompletionsUrl(rawBaseUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawBaseUrl.trim());
  } catch {
    throw new BadRequestException('AI API Base URL 格式无效');
  }

  if (parsed.protocol !== 'https:') {
    throw new BadRequestException('AI API Base URL 必须使用 HTTPS');
  }
  if (parsed.username || parsed.password) {
    throw new BadRequestException('AI API Base URL 不允许包含用户名或密码');
  }
  if (isPrivateOrLocalHostname(parsed.hostname)) {
    throw new BadRequestException('不允许访问内网或本地地址');
  }

  const cleanHref = parsed.href.replace(/\/+$/, '');
  if (cleanHref.endsWith('/chat/completions')) {
    return cleanHref;
  }
  return `${cleanHref}/chat/completions`;
}

function extractAssistantText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part: unknown) => {
        if (typeof part === 'string') return part;
        if (
          typeof part === 'object' &&
          part !== null &&
          typeof (part as { text?: unknown }).text === 'string'
        ) {
          return (part as { text: string }).text;
        }
        return '';
      })
      .join('');
  }
  return '';
}

function extractToolCalls(rawCalls: unknown): AIToolCall[] {
  if (!Array.isArray(rawCalls)) return [];
  const calls: AIToolCall[] = [];
  for (let i = 0; i < rawCalls.length; i += 1) {
    const item = rawCalls[i];
    if (typeof item !== 'object' || item === null) continue;
    const rec = item as {
      id?: unknown;
      type?: unknown;
      function?: { name?: unknown; arguments?: unknown };
    };
    const fnName =
      typeof rec.function?.name === 'string' ? rec.function.name.trim() : '';
    if (!fnName) continue;
    const rawArgs = rec.function?.arguments;
    const argsStr =
      typeof rawArgs === 'string'
        ? rawArgs
        : rawArgs !== undefined && rawArgs !== null
          ? JSON.stringify(rawArgs)
          : '{}';
    const id =
      typeof rec.id === 'string' && rec.id.trim()
        ? rec.id.trim()
        : `call_${Date.now()}_${i}`;
    calls.push({
      id,
      type: 'function',
      function: {
        name: fnName,
        arguments: argsStr,
      },
    });
  }
  return calls;
}

function serializeMessages(
  messages: AIChatMessage[],
  includeToolMessages: boolean,
): Array<Record<string, unknown>> {
  const out: Array<Record<string, unknown>> = [];
  for (const m of messages) {
    if (!includeToolMessages) {
      if (m.role === 'tool') continue;
      if (m.role === 'assistant' && !m.content) continue;
      out.push({
        role: m.role,
        content: m.content ?? '',
      });
      continue;
    }

    if (m.role === 'tool') {
      out.push({
        role: 'tool',
        tool_call_id: m.tool_call_id ?? '',
        content: m.content ?? '{}',
      });
      continue;
    }

    if (m.role === 'assistant' && m.tool_calls && m.tool_calls.length > 0) {
      out.push({
        role: 'assistant',
        content: m.content ?? '',
        tool_calls: m.tool_calls,
      });
      continue;
    }

    out.push({
      role: m.role,
      content: m.content ?? '',
    });
  }
  return out;
}

@Injectable()
export class RoutineAiService {
  private readonly logger = new Logger(RoutineAiService.name);

  private async sendUpstreamRequest(
    endpoint: string,
    host: string,
    apiKey: string,
    body: Record<string, unknown>,
  ): Promise<{ ok: boolean; status: number; rawText: string }> {
    let res: Response;
    try {
      res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(35_000),
      });
    } catch (error: unknown) {
      const errName = error instanceof Error ? error.name : 'FetchError';
      this.logger.warn(`AI 上游请求失败 host=${host} reason=${errName}`);
      throw new BadGatewayException(
        errName === 'TimeoutError' || errName === 'AbortError'
          ? `连接 ${host} 超时（35 秒），请稍后重试`
          : `无法连接 ${host}，请检查 Base URL 或网络`,
      );
    }

    const rawText = await res.text();
    return { ok: res.ok, status: res.status, rawText };
  }

  async proxyChat(dto: AIProxyChatRequest): Promise<AIProxyChatResponse> {
    const endpoint = normalizeCompletionsUrl(dto.baseUrl);
    const apiKey = dto.apiKey.trim();
    const model = dto.model.trim();

    if (!apiKey) {
      throw new BadRequestException('请填写 API Key');
    }
    if (!model) {
      throw new BadRequestException('请填写模型名称');
    }

    const host = new URL(endpoint).host;
    const temperature =
      typeof dto.temperature === 'number'
        ? Math.max(0, Math.min(2, dto.temperature))
        : 0.4;
    const maxTokens =
      typeof dto.maxTokens === 'number'
        ? Math.max(64, Math.min(4096, Math.round(dto.maxTokens)))
        : 1200;

    const hasTools = Array.isArray(dto.tools) && dto.tools.length > 0;
    const wantTools = hasTools && dto.toolChoice !== 'none';

    const primaryBody: Record<string, unknown> = {
      model,
      messages: serializeMessages(dto.messages, hasTools),
      temperature,
      max_tokens: maxTokens,
      ...(wantTools
        ? {
            tools: dto.tools,
            tool_choice: dto.toolChoice ?? 'auto',
          }
        : {}),
    };

    let upstream = await this.sendUpstreamRequest(
      endpoint,
      host,
      apiKey,
      primaryBody,
    );
    let fallbackNoTools = false;

    // Automatic downgrade if user-configured model/proxy doesn't support OpenAI `tools`
    if (
      !upstream.ok &&
      hasTools &&
      (upstream.status === 400 || upstream.status === 422)
    ) {
      this.logger.warn(
        `AI 上游在启用 tools 时返回 HTTP ${upstream.status}，自动降级为纯文本重试 host=${host}`,
      );
      fallbackNoTools = true;
      upstream = await this.sendUpstreamRequest(endpoint, host, apiKey, {
        model,
        messages: serializeMessages(dto.messages, false),
        temperature,
        max_tokens: maxTokens,
      });
    }

    if (!upstream.ok) {
      let upstreamDetail = '';
      try {
        const parsedErr = JSON.parse(upstream.rawText) as {
          error?: { message?: string };
          message?: string;
        };
        upstreamDetail =
          parsedErr?.error?.message || parsedErr?.message || '';
      } catch {
        upstreamDetail = upstream.rawText.slice(0, 140);
      }
      const safeDetail = upstreamDetail
        .replace(/Bearer\s+\S+/gi, 'Bearer [redacted]')
        .replace(apiKey, '[redacted]')
        .slice(0, 160);
      this.logger.warn(
        `AI 上游返回异常 host=${host} status=${upstream.status} detail=${safeDetail}`,
      );
      if (upstream.status === 401 || upstream.status === 403) {
        throw new BadRequestException(
          `AI 鉴权失败（HTTP ${upstream.status}），请检查 API Key 或权限`,
        );
      }
      if (upstream.status === 404 || upstream.status === 400) {
        throw new BadRequestException(
          `AI 请求被拒绝（HTTP ${upstream.status}）：${safeDetail || '请核对模型名或 Base URL'}`,
        );
      }
      throw new BadGatewayException(
        `AI 服务异常（HTTP ${upstream.status}）：${safeDetail || '请稍后重试'}`,
      );
    }

    let parsed: {
      model?: string;
      choices?: Array<{
        message?: {
          content?: unknown;
          tool_calls?: unknown;
        };
      }>;
    };
    try {
      parsed = JSON.parse(upstream.rawText) as typeof parsed;
    } catch {
      throw new BadGatewayException('AI 返回内容不是有效 JSON');
    }

    const firstMsg = parsed?.choices?.[0]?.message;
    const content = extractAssistantText(firstMsg?.content);
    const toolCalls = extractToolCalls(firstMsg?.tool_calls);

    if (!content.trim() && toolCalls.length === 0) {
      throw new BadGatewayException('AI 返回了空内容，请检查模型配置');
    }

    this.logger.log(
      `AI 调用成功 host=${host} model=${parsed.model ?? model} toolCalls=${toolCalls.length}`,
    );
    return {
      content: content.trim(),
      model: parsed.model ?? model,
      ...(toolCalls.length > 0 ? { toolCalls } : {}),
      ...(fallbackNoTools ? { fallbackNoTools: true } : {}),
    };
  }
}
