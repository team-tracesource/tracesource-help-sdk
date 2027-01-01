import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HelpApiClient } from '../src/client';
import { HelpHub } from '../src/hub';
import type { Walkthrough } from '../src/types';

async function flushPromises(): Promise<void> {
  await new Promise((r) => setTimeout(r, 0));
}

describe('Shadow DOM Help Intelligence Hub', () => {
  let hub: HelpHub | null = null;

  beforeEach(() => {
    document.title = 'Customers — TraceSource';
    history.replaceState({}, '', '/customers');
    document.body.innerHTML = `
      <header>
        <button data-ts-help="add-customer">+ Add customer</button>
        <button>Export CSV</button>
      </header>
      <main>
        <input type="text" value="secret@private.com" />
      </main>
    `;
  });

  afterEach(() => {
    hub?.destroy();
    hub = null;
    vi.restoreAllMocks();
  });

  it('sends the exact screenContext wire contract to /api/v1/embed/support/answer and renders API steps', async () => {
    const requests: Array<{ url: string; body: Record<string, unknown> }> = [];
    const mockFetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      requests.push({ url: String(url), body });
      return new Response(
        JSON.stringify({
          answer: 'Click Export CSV in the header to download all visible customers.',
          conversationId: 'conv_123',
          suggestedWalkthroughId: 'server-export',
          suggestedWalkthroughTitle: 'Export customers',
          suggestedTargetIds: ['auto:header-export-csv'],
          steps: [
            {
              targetId: 'auto:header-export-csv',
              title: 'Export CSV',
              body: 'Click Export CSV to save a spreadsheet copy.',
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const walkthroughs: Walkthrough[] = [
      {
        id: 'wt-billing',
        title: 'Set up billing',
        steps: [{ targetId: 'add-customer', title: 'Step 1', body: 'Open billing.' }],
      },
    ];

    const client = new HelpApiClient({
      siteKey: 'ts_site_live',
      baseUrl: 'https://api.tracesource.co',
      fetch: mockFetch as typeof fetch,
    });

    hub = new HelpHub({
      config: {
        siteKey: 'ts_site_live',
        baseUrl: 'https://api.tracesource.co',
        locale: 'en-US',
      },
      client,
      getWalkthroughs: () => walkthroughs,
      findWalkthroughById: (id) => walkthroughs.find((w) => w.id === id),
    });

    const host = document.getElementById('tracesource-help-root');
    expect(host?.shadowRoot).toBeTruthy();
    expect(host?.getAttribute('data-ts-help-internal')).toBe('true');

    hub.open('guide');
    const shadow = hub.getShadowRoot();
    const input = shadow.querySelector('input[name="question"]') as HTMLInputElement;
    const form = shadow.querySelector('.ts-ask-form') as HTMLFormElement;
    input.value = 'How do I export a CSV file?';
    form.dispatchEvent(new Event('submit', { cancelable: true }));

    await flushPromises();

    expect(requests).toHaveLength(1);
    expect(requests[0]?.url).toBe(
      'https://api.tracesource.co/api/v1/embed/support/answer',
    );
    expect(requests[0]?.body).toEqual({
      key: 'ts_site_live',
      question: 'How do I export a CSV file?',
      route: '/customers',
      locale: 'en-US',
      screenContext: {
        screenTitle: 'Customers — TraceSource',
        route: '/customers',
        platform: 'web',
        targets: [
          {
            id: 'add-customer',
            label: '+ Add customer',
            role: 'button',
            section: 'Header',
          },
          {
            id: 'auto:header-export-csv',
            label: 'Export CSV',
            role: 'button',
            section: 'Header',
          },
        ],
        availableWalkthroughs: [
          { id: 'wt-billing', title: 'Set up billing', stepCount: 1 },
        ],
      },
    });

    const answerCard = shadow.querySelector('[data-ts-answer-card]') as HTMLElement;
    expect(answerCard.textContent).toContain('Click Export CSV in the header');

    // Clicking "Show me on page" launches Spotlight from API steps
    const startBtn = shadow.querySelector(
      '[data-action="start-answer-walkthrough"]',
    ) as HTMLButtonElement;
    startBtn.click();
    expect(shadow.querySelector('.ts-launcher')?.textContent).toContain(
      'Help · Walkthrough 1/1',
    );

    // Feedback button fires exact wire contract
    hub.open('guide');
    const yesBtn = shadow.querySelector(
      '[data-feedback="helpful"]',
    ) as HTMLButtonElement;
    yesBtn.click();
    await flushPromises();

    const feedbackReq = requests.find((r) =>
      r.url.endsWith('/api/v1/embed/support/feedback') &&
      r.body.event === 'helpful',
    );
    expect(feedbackReq?.body).toEqual({
      key: 'ts_site_live',
      event: 'helpful',
      walkthroughId: 'server-export',
      route: '/customers',
    });
  });

  it('resolves high-confidence registered walkthroughs at 0 AI credits without calling fetch', async () => {
    const mockFetch = vi.fn();
    const walkthrough: Walkthrough = {
      id: 'wt-add-customer',
      title: 'Add a new customer',
      keywords: ['add', 'customer'],
      steps: [
        {
          targetId: 'add-customer',
          title: 'Click + Add customer',
          body: 'Use this button to add a customer.',
        },
      ],
    };

    const client = new HelpApiClient({
      siteKey: 'ts_site_zero',
      baseUrl: 'https://api.tracesource.co',
      fetch: mockFetch as typeof fetch,
    });

    hub = new HelpHub({
      config: { siteKey: 'ts_site_zero', baseUrl: 'https://api.tracesource.co' },
      client,
      getWalkthroughs: () => [walkthrough],
      findWalkthroughById: (id) => (id === walkthrough.id ? walkthrough : undefined),
    });

    hub.open('guide');
    const shadow = hub.getShadowRoot();
    const input = shadow.querySelector('input[name="question"]') as HTMLInputElement;
    const form = shadow.querySelector('.ts-ask-form') as HTMLFormElement;
    input.value = 'How do I add a new customer?';
    form.dispatchEvent(new Event('submit', { cancelable: true }));

    await flushPromises();

    expect(mockFetch).not.toHaveBeenCalled();
    expect(shadow.querySelector('.ts-badge-emerald')?.textContent).toContain(
      '0 credits',
    );
  });

  it('falls back gracefully to deterministic local spotlight steps when offline or API fails', async () => {
    const failingFetch = vi.fn(async () => {
      throw new Error('Network offline');
    });

    const client = new HelpApiClient({
      siteKey: 'ts_site_offline',
      baseUrl: 'https://api.tracesource.co',
      fetch: failingFetch as typeof fetch,
    });

    hub = new HelpHub({
      config: { siteKey: 'ts_site_offline', baseUrl: 'https://api.tracesource.co' },
      client,
      getWalkthroughs: () => [],
      findWalkthroughById: () => undefined,
    });

    hub.open('guide');
    const shadow = hub.getShadowRoot();
    const input = shadow.querySelector('input[name="question"]') as HTMLInputElement;
    const form = shadow.querySelector('.ts-ask-form') as HTMLFormElement;
    input.value = 'How do I add a new customer?';
    form.dispatchEvent(new Event('submit', { cancelable: true }));

    await flushPromises();

    const card = shadow.querySelector('[data-ts-answer-card]') as HTMLElement;
    expect(card.textContent).toContain('Offline guide · Local');
    expect(card.textContent).toContain('+ Add customer');

    const startBtn = shadow.querySelector(
      '[data-action="start-answer-walkthrough"]',
    ) as HTMLButtonElement;
    expect(startBtn).toBeTruthy();
    startBtn.click();
    expect(shadow.querySelector('.ts-coach-title')?.textContent).toBe(
      '+ Add customer',
    );
  });

  it('renders Walkthroughs and Report tabs and posts exact report payload', async () => {
    const reports: Array<Record<string, unknown>> = [];
    const mockFetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      if (String(url).endsWith('/api/v1/embed/support/report') && init?.body) {
        reports.push(JSON.parse(String(init.body)));
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });

    const client = new HelpApiClient({
      siteKey: 'ts_site_report',
      baseUrl: 'https://api.tracesource.co',
      fetch: mockFetch as typeof fetch,
    });

    hub = new HelpHub({
      config: { siteKey: 'ts_site_report', baseUrl: 'https://api.tracesource.co' },
      client,
      getWalkthroughs: () => [],
      findWalkthroughById: () => undefined,
    });

    hub.open('walkthroughs');
    const shadow = hub.getShadowRoot();
    expect(shadow.textContent).toContain('+ Add customer');
    expect(shadow.textContent).toContain('Export CSV');

    // Switch to Report tab
    (shadow.querySelector('[data-tab="report"]') as HTMLButtonElement).click();
    const summary = shadow.querySelector('input[name="summary"]') as HTMLInputElement;
    const details = shadow.querySelector('textarea[name="details"]') as HTMLTextAreaElement;
    const email = shadow.querySelector('input[name="email"]') as HTMLInputElement;
    summary.value = 'Export button slow';
    details.value = 'Clicking Export CSV takes 12 seconds.';
    email.value = 'ops@company.com';

    const form = shadow.querySelector('form') as HTMLFormElement;
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    await flushPromises();

    expect(reports).toEqual([
      {
        key: 'ts_site_report',
        summary: 'Export button slow',
        details: 'Clicking Export CSV takes 12 seconds.',
        route: '/customers',
        email: 'ops@company.com',
      },
    ]);
    expect(shadow.querySelector('.ts-status-emerald')?.textContent).toContain(
      'Report sent',
    );
  });
});
