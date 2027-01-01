import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { autoBootFromScript, TraceSourceHelp } from '../src/index';

describe('TraceSourceHelp public API & script auto-boot', () => {
  beforeEach(() => {
    TraceSourceHelp.destroy();
    document.head.innerHTML = '';
    document.body.innerHTML = `
      <header>
        <button data-ts-help="add-customer">+ Add customer</button>
        <button>Settings</button>
      </header>
    `;
  });

  afterEach(() => {
    TraceSourceHelp.destroy();
  });

  it('auto-boots from <script data-site-key="ts_site_test">', () => {
    const script = document.createElement('script');
    script.setAttribute('data-site-key', 'ts_site_test');
    script.setAttribute('data-auto-discover', 'true');
    script.setAttribute('data-position', 'bottom-left');
    script.setAttribute('data-offline', 'true');
    document.head.appendChild(script);

    const booted = autoBootFromScript(document);
    expect(booted).toBe(true);

    const host = document.getElementById('tracesource-help-root');
    expect(host).toBeTruthy();
    expect(
      host?.shadowRoot?.querySelector('.ts-hub-anchor')?.classList.contains('is-left'),
    ).toBe(true);

    // Public methods work seamlessly after auto-boot
    TraceSourceHelp.open('guide');
    expect(
      (host?.shadowRoot?.querySelector('.ts-panel') as HTMLElement).hidden,
    ).toBe(false);

    expect(TraceSourceHelp.highlightTarget('add-customer')).toBe(true);
    expect(
      host?.shadowRoot?.querySelector('.ts-launcher')?.textContent,
    ).toContain('Help · Walkthrough 1/1');

    TraceSourceHelp.destroy();
    expect(document.getElementById('tracesource-help-root')).toBeNull();
  });

  it('supports registering walkthroughs before init and launching by ID', () => {
    TraceSourceHelp.registerWalkthroughs([
      {
        id: 'create-customer',
        title: 'Create a customer',
        steps: [
          {
            targetId: 'add-customer',
            title: 'Click + Add customer',
            body: 'Starts a new customer record.',
          },
        ],
      },
    ]);

    TraceSourceHelp.init({ siteKey: 'ts_site_manual', offline: true });
    expect(TraceSourceHelp.startWalkthrough('create-customer')).toBe(true);
    expect(TraceSourceHelp.startWalkthrough('non-existent')).toBe(false);

    const targets = TraceSourceHelp.discoverTargets();
    expect(targets.map((t) => t.label)).toEqual(['+ Add customer', 'Settings']);
  });

  it('exposes window.TraceSourceHelp globally', () => {
    expect(window.TraceSourceHelp).toBe(TraceSourceHelp);
  });

  it('auto-boots automatically when module loads with <script data-site-key="ts_site_test"> in DOM', async () => {
    TraceSourceHelp.destroy();
    const script = document.createElement('script');
    script.setAttribute('data-site-key', 'ts_site_test');
    script.setAttribute('data-auto-discover', 'true');
    script.setAttribute('data-offline', 'true');
    document.head.appendChild(script);

    const { vi } = await import('vitest');
    vi.resetModules();
    const freshMod = await import('../src/index');

    const host = document.getElementById('tracesource-help-root');
    expect(host).toBeTruthy();
    expect(host?.shadowRoot?.querySelector('.ts-launcher')?.textContent).toContain('Help');

    freshMod.TraceSourceHelp.destroy();
  });
});
