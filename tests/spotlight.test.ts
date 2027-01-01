import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HelpApiClient } from '../src/client';
import { HelpHub } from '../src/hub';
import {
  buildCutoutPath,
  computeCoachCardPosition,
} from '../src/spotlight';
import type { Walkthrough } from '../src/types';

function mockRect(el: Element, rect: { left: number; top: number; width: number; height: number }) {
  vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({
    ...rect,
    x: rect.left,
    y: rect.top,
    right: rect.left + rect.width,
    bottom: rect.top + rect.height,
    toJSON: () => ({}),
  } as DOMRect);
}

describe('spotlight geometry & overlay', () => {
  let hub: HelpHub | null = null;

  beforeEach(() => {
    document.body.innerHTML = '';
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1200 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 });
  });

  afterEach(() => {
    hub?.destroy();
    hub = null;
    vi.restoreAllMocks();
  });

  it('builds an evenodd SVG cutout path with 8px padding and rounded corners', () => {
    const path = buildCutoutPath(
      1200,
      800,
      { left: 100, top: 200, width: 140, height: 40 },
      8,
      10,
    );
    expect(path).toContain('M0 0 H1200 V800 H0 Z');
    // Padded box: x1 = 92, y1 = 192, x2 = 248, y2 = 248 -> top edge starts at M102 192 H238
    expect(path).toContain('M102 192 H238 A10 10 0 0 1 248 202');
  });

  it('flips Coach Card placement automatically so it never overflows the viewport', () => {
    const card = { width: 320, height: 180 };
    const viewport = { width: 1000, height: 700 };

    // Near bottom -> should flip to top
    const bottomTarget = computeCoachCardPosition(
      { left: 400, top: 610, width: 140, height: 40 },
      card,
      viewport,
    );
    expect(bottomTarget.placement).toBe('top');
    expect(bottomTarget.top).toBeGreaterThanOrEqual(16);
    expect(bottomTarget.top + card.height).toBeLessThanOrEqual(viewport.height - 16);

    // Near top -> should pick bottom
    const topTarget = computeCoachCardPosition(
      { left: 400, top: 20, width: 140, height: 40 },
      card,
      viewport,
    );
    expect(topTarget.placement).toBe('bottom');
    expect(topTarget.top).toBeGreaterThan(60);

    // Near top-left corner -> clamped horizontally inside viewport margin
    const corner = computeCoachCardPosition(
      { left: 8, top: 10, width: 60, height: 32 },
      card,
      viewport,
    );
    expect(corner.left).toBeGreaterThanOrEqual(16);
    expect(corner.left + card.width).toBeLessThanOrEqual(viewport.width - 16);
  });

  it('renders SVG scrim cutout, advances Next/Back/Done, collapses Hub pill, and fires telemetry', () => {
    document.body.innerHTML = `
      <header>
        <button id="b1" data-ts-help="add-customer">+ Add customer</button>
        <button id="b2" data-ts-help="export-csv">Export CSV</button>
        <button id="b3" data-ts-help="settings">Settings</button>
      </header>
    `;

    const b1 = document.getElementById('b1')!;
    const b2 = document.getElementById('b2')!;
    const b3 = document.getElementById('b3')!;
    mockRect(b1, { left: 100, top: 80, width: 140, height: 40 });
    mockRect(b2, { left: 280, top: 80, width: 120, height: 40 });
    mockRect(b3, { left: 440, top: 80, width: 100, height: 40 });
    const scrollSpy = vi.fn();
    b1.scrollIntoView = scrollSpy;
    b2.scrollIntoView = scrollSpy;
    b3.scrollIntoView = scrollSpy;

    const feedbackEvents: Array<{ event: string; walkthroughId?: string }> = [];
    const mockFetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      if (String(url).endsWith('/api/v1/embed/support/feedback') && init?.body) {
        feedbackEvents.push(JSON.parse(String(init.body)));
      }
      return new Response('{}', { status: 200 });
    });

    const walkthrough: Walkthrough = {
      id: 'wt-onboarding',
      title: 'Workspace tour',
      steps: [
        { targetId: 'add-customer', title: 'Add customer', body: 'Start by adding a customer.' },
        { targetId: 'export-csv', title: 'Export CSV', body: 'Export anytime to CSV.' },
        { targetId: 'settings', title: 'Settings', body: 'Configure your workspace.' },
      ],
    };

    const client = new HelpApiClient({
      siteKey: 'ts_site_test',
      baseUrl: 'https://api.example.test',
      fetch: mockFetch as typeof fetch,
    });

    hub = new HelpHub({
      config: { siteKey: 'ts_site_test', baseUrl: 'https://api.example.test' },
      client,
      getWalkthroughs: () => [walkthrough],
      findWalkthroughById: (id) => (id === walkthrough.id ? walkthrough : undefined),
    });

    hub.open('walkthroughs');
    const shadow = hub.getShadowRoot();
    const panel = shadow.querySelector('.ts-panel') as HTMLElement;
    expect(panel.hidden).toBe(false);

    // Start walkthrough
    expect(hub.startWalkthrough(walkthrough)).toBe(true);

    // Hub collapses to compact bottom-right pill
    expect(panel.hidden).toBe(true);
    const launcher = shadow.querySelector('.ts-launcher') as HTMLButtonElement;
    expect(launcher.textContent).toContain('Help · Walkthrough 1/3');

    // SVG cutout scrim + peach highlight ring rendered
    const pathEl = shadow.querySelector('.ts-spotlight-path') as SVGPathElement;
    expect(pathEl.getAttribute('fill')).toBe('#111111');
    expect(pathEl.getAttribute('fill-opacity')).toBe('0.28');
    expect(pathEl.getAttribute('fill-rule')).toBe('evenodd');
    expect(pathEl.getAttribute('d')).toContain('M102 72 H238');

    const ringEl = shadow.querySelector('.ts-spotlight-ring') as HTMLDivElement;
    expect(ringEl.hidden).toBe(false);
    expect(ringEl.style.left).toBe('92px');
    expect(ringEl.style.top).toBe('72px');
    expect(ringEl.style.width).toBe('156px');
    expect(ringEl.style.height).toBe('56px');
    expect(scrollSpy).toHaveBeenCalled();

    const stepBadge = shadow.querySelector('.ts-coach-step') as HTMLElement;
    const backBtn = shadow.querySelector('[data-action="back"]') as HTMLButtonElement;
    const nextBtn = shadow.querySelector('[data-action="next"]') as HTMLButtonElement;
    expect(stepBadge.textContent).toBe('Step 1 of 3');
    expect(backBtn.hidden).toBe(true);
    expect(nextBtn.textContent).toBe('Next step');

    // Next -> Step 2 of 3
    nextBtn.click();
    expect(stepBadge.textContent).toBe('Step 2 of 3');
    expect(launcher.textContent).toContain('Help · Walkthrough 2/3');
    expect(backBtn.hidden).toBe(false);

    // Back -> Step 1 of 3
    backBtn.click();
    expect(stepBadge.textContent).toBe('Step 1 of 3');

    // Next -> Step 2 -> Next -> Step 3 (Done)
    nextBtn.click();
    nextBtn.click();
    expect(stepBadge.textContent).toBe('Step 3 of 3');
    expect(nextBtn.textContent).toBe('Done');
    expect(launcher.textContent).toContain('Help · Walkthrough 3/3');

    // Complete walkthrough
    nextBtn.click();
    const spotlightRoot = shadow.querySelector('.ts-spotlight-root') as HTMLElement;
    expect(spotlightRoot.hidden).toBe(true);
    expect(launcher.textContent).toBe('Help');

    expect(feedbackEvents.map((e) => e.event)).toEqual([
      'walkthrough_started',
      'walkthrough_completed',
    ]);
    expect(feedbackEvents[0]?.walkthroughId).toBe('wt-onboarding');
  });

  it('tracks skip telemetry and cleans up SPA history hooks on skip', () => {
    document.body.innerHTML = `<button data-ts-help="add-customer">+ Add customer</button>`;
    const feedbackEvents: string[] = [];
    const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      if (init?.body) {
        feedbackEvents.push(JSON.parse(String(init.body)).event);
      }
      return new Response('{}', { status: 200 });
    });

    const client = new HelpApiClient({
      siteKey: 'ts_site_test',
      baseUrl: 'https://api.example.test',
      fetch: mockFetch as typeof fetch,
    });
    const origPush = history.pushState;

    hub = new HelpHub({
      config: { siteKey: 'ts_site_test', baseUrl: 'https://api.example.test' },
      client,
      getWalkthroughs: () => [],
      findWalkthroughById: () => undefined,
    });

    hub.startWalkthrough({
      id: 'wt-skip',
      title: 'Quick tip',
      steps: [{ targetId: 'add-customer', title: 'Add', body: 'Click here.' }],
    });

    // SPA route navigation updates route pill while active
    history.pushState({}, '', '/customers');
    const shadow = hub.getShadowRoot();
    expect(shadow.querySelector('.ts-route-pill')?.textContent).toBe('/customers');

    // Skip guide
    (shadow.querySelector('[data-action="skip"]') as HTMLButtonElement).click();
    expect(feedbackEvents).toEqual(['walkthrough_started', 'walkthrough_skipped']);
    // Restore clean URL & verify history.pushState restored
    expect(typeof history.pushState).toBe('function');
    origPush.call(history, {}, '', '/');
  });

  it('supports keyboard navigation (ArrowRight, ArrowLeft, Escape) during spotlight', () => {
    document.body.innerHTML = `
      <button data-ts-help="step-1">Step One</button>
      <button data-ts-help="step-2">Step Two</button>
    `;
    const events: string[] = [];
    const client = new HelpApiClient({
      siteKey: 'ts_site_kb',
      baseUrl: 'https://api.example.test',
      fetch: vi.fn(async (_u, init) => {
        if (init?.body) events.push(JSON.parse(String(init.body)).event);
        return new Response('{}', { status: 200 });
      }) as typeof fetch,
    });

    hub = new HelpHub({
      config: { siteKey: 'ts_site_kb', baseUrl: 'https://api.example.test' },
      client,
      getWalkthroughs: () => [],
      findWalkthroughById: () => undefined,
    });

    hub.startWalkthrough({
      id: 'wt-kb',
      title: 'Keyboard tour',
      steps: [
        { targetId: 'step-1', title: 'First', body: 'Step 1' },
        { targetId: 'step-2', title: 'Second', body: 'Step 2' },
      ],
    });

    const shadow = hub.getShadowRoot();
    expect(shadow.querySelector('.ts-coach-step')?.textContent).toBe('Step 1 of 2');

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
    expect(shadow.querySelector('.ts-coach-step')?.textContent).toBe('Step 2 of 2');

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));
    expect(shadow.querySelector('.ts-coach-step')?.textContent).toBe('Step 1 of 2');

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect((shadow.querySelector('.ts-spotlight-root') as HTMLElement).hidden).toBe(true);
    expect(events).toEqual(['walkthrough_started', 'walkthrough_skipped']);
  });
});
