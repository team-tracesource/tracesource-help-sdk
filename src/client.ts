import type {
  SupportAnswerRequest,
  SupportAnswerResponse,
  SupportFeedbackRequest,
  SupportReportRequest,
  SupportReportResponse,
} from './types';

export const DEFAULT_BASE_URL = 'https://api.tracesource.co';
const DEFAULT_TIMEOUT_MS = 10_000;

export interface HelpClientOptions {
  siteKey: string;
  baseUrl?: string;
  offline?: boolean;
  fetch?: typeof globalThis.fetch;
  timeoutMs?: number;
}

export type AnswerApiResult =
  | { ok: true; data: SupportAnswerResponse }
  | { ok: false; offline: boolean; error: string };

export class HelpApiClient {
  private readonly siteKey: string;
  private readonly baseUrl: string;
  private readonly offline: boolean;
  private readonly fetchImpl?: typeof globalThis.fetch;
  private readonly timeoutMs: number;

  constructor(options: HelpClientOptions) {
    this.siteKey = options.siteKey;
    this.baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, '');
    this.offline = Boolean(options.offline);
    this.fetchImpl = options.fetch;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  }

  private getFetch(): typeof globalThis.fetch | null {
    if (this.fetchImpl) return this.fetchImpl;
    if (typeof globalThis.fetch === 'function') {
      return globalThis.fetch.bind(globalThis);
    }
    return null;
  }

  private async postJson<TResponse>(
    path: string,
    payload: unknown,
    keepalive = false,
  ): Promise<{ ok: true; data: TResponse } | { ok: false; offline: boolean; error: string }> {
    if (this.offline || !this.baseUrl) {
      return { ok: false, offline: true, error: 'offline' };
    }

    const fetchFn = this.getFetch();
    if (!fetchFn) {
      return { ok: false, offline: true, error: 'fetch_unavailable' };
    }

    const controller =
      typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller
      ? setTimeout(() => controller.abort(), this.timeoutMs)
      : null;

    try {
      const response = await fetchFn(`${this.baseUrl}${path}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
        ...(keepalive ? { keepalive: true } : {}),
        ...(controller ? { signal: controller.signal } : {}),
      });

      if (!response.ok) {
        return {
          ok: false,
          offline: false,
          error: `http_${response.status}`,
        };
      }

      const text = await response.text();
      if (!text) {
        return { ok: true, data: {} as TResponse };
      }

      return { ok: true, data: JSON.parse(text) as TResponse };
    } catch (err) {
      return {
        ok: false,
        offline: true,
        error: err instanceof Error ? err.message : 'network_error',
      };
    } finally {
      if (timer !== null) {
        clearTimeout(timer);
      }
    }
  }

  async requestAnswer(
    request: Omit<SupportAnswerRequest, 'key'>,
  ): Promise<AnswerApiResult> {
    const body: SupportAnswerRequest = {
      key: this.siteKey,
      question: request.question,
      route: request.route,
      ...(request.conversationId
        ? { conversationId: request.conversationId }
        : {}),
      ...(request.locale ? { locale: request.locale } : {}),
      screenContext: request.screenContext,
    };

    const result = await this.postJson<SupportAnswerResponse>(
      '/api/v1/embed/support/answer',
      body,
    );

    if (!result.ok) {
      return result;
    }

    if (!result.data || typeof result.data.answer !== 'string') {
      return { ok: false, offline: false, error: 'invalid_response' };
    }

    return { ok: true, data: result.data };
  }

  async submitReport(
    request: Omit<SupportReportRequest, 'key'>,
  ): Promise<SupportReportResponse> {
    const body: SupportReportRequest = {
      key: this.siteKey,
      summary: request.summary,
      details: request.details,
      route: request.route,
      ...(request.email ? { email: request.email } : {}),
    };

    const result = await this.postJson<{ ok?: boolean; message?: string }>(
      '/api/v1/embed/support/report',
      body,
    );

    if (!result.ok) {
      if (result.offline) {
        return {
          ok: true,
          offline: true,
          message: 'Saved locally (offline preview mode).',
        };
      }
      return {
        ok: false,
        offline: false,
        message: 'Could not send report right now. Please try again.',
      };
    }

    return {
      ok: true,
      offline: false,
      message: result.data.message ?? 'Report sent — thank you.',
    };
  }

  async sendFeedback(
    request: Omit<SupportFeedbackRequest, 'key'>,
  ): Promise<boolean> {
    const body: SupportFeedbackRequest = {
      key: this.siteKey,
      event: request.event,
      ...(request.walkthroughId
        ? { walkthroughId: request.walkthroughId }
        : {}),
      route: request.route,
    };

    const result = await this.postJson<unknown>(
      '/api/v1/embed/support/feedback',
      body,
      true,
    );
    return result.ok;
  }
}
