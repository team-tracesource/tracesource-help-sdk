import { beforeEach, describe, expect, it } from 'vitest';
import {
  discoverScreenTargets,
  MAX_DISCOVERED_TARGETS,
  resolveTargetElement,
} from '../src/discovery';

describe('screen target discovery', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('gives explicit data-ts-help elements precedence without duplicating them', () => {
    document.body.innerHTML = `
      <nav aria-label="Main menu">
        <a href="/dashboard">Dashboard</a>
        <a href="/settings" data-ts-help="open-settings" data-ts-help-label="Workspace Settings" data-ts-help-section="Sidebar">Settings</a>
      </nav>
      <header>
        <button data-ts-help="add-customer">+ Add customer</button>
        <button>Export CSV</button>
        <div role="tab">Active</div>
        <span role="button" aria-label="Filter list"></span>
      </header>
    `;

    const targets = discoverScreenTargets(document, { autoDiscover: true });

    // Explicit targets appear first
    expect(targets[0]).toEqual({
      id: 'open-settings',
      label: 'Workspace Settings',
      role: 'link',
      section: 'Sidebar',
    });
    expect(targets[1]).toEqual({
      id: 'add-customer',
      label: '+ Add customer',
      role: 'button',
      section: 'Header',
    });

    // No duplicate for open-settings or add-customer
    expect(targets.filter((t) => t.label === 'Settings')).toHaveLength(0);
    expect(targets.filter((t) => t.label === '+ Add customer')).toHaveLength(1);

    // Auto-discovered controls are included with inferred roles & sections
    expect(targets.some((t) => t.label === 'Dashboard' && t.section === 'Main menu')).toBe(true);
    expect(targets.some((t) => t.label === 'Export CSV' && t.role === 'button')).toBe(true);
    expect(targets.some((t) => t.label === 'Active' && t.role === 'tab')).toBe(true);
    expect(targets.some((t) => t.label === 'Filter list' && t.role === 'button')).toBe(true);
  });

  it('respects autoDiscover: false and ignores hidden, disabled, over-length, and internal SDK controls', () => {
    document.body.innerHTML = `
      <button data-ts-help="primary-cta">Create invoice</button>
      <button>Auto Button</button>
      <button hidden>Hidden Button</button>
      <button style="display: none">Display None</button>
      <button aria-hidden="true">Aria Hidden</button>
      <button disabled>Disabled Action</button>
      <button>${'Very long button label '.repeat(5)}</button>
      <div data-ts-help-internal="true"><button>SDK Internal Button</button></div>
    `;

    const explicitOnly = discoverScreenTargets(document, { autoDiscover: false });
    expect(explicitOnly).toHaveLength(1);
    expect(explicitOnly[0]?.id).toBe('primary-cta');

    const withAuto = discoverScreenTargets(document, { autoDiscover: true });
    expect(withAuto.map((t) => t.label)).toEqual(['Create invoice', 'Auto Button']);
  });

  it('caps discovered targets strictly at 40 per screen', () => {
    const buttons = Array.from(
      { length: 65 },
      (_, idx) => `<button>Action ${idx + 1}</button>`,
    ).join('');
    document.body.innerHTML = `<main>${buttons}</main>`;

    const targets = discoverScreenTargets(document, {
      autoDiscover: true,
      maxTargets: 100,
    });
    expect(targets).toHaveLength(MAX_DISCOVERED_TARGETS);
    expect(targets).toHaveLength(40);
  });

  it('resolves both explicit data-ts-help IDs and auto-discovered IDs back to DOM elements', () => {
    document.body.innerHTML = `
      <header>
        <button id="btn-add" data-ts-help="add-customer">+ Add customer</button>
        <button id="btn-export">Export CSV</button>
      </header>
    `;

    const targets = discoverScreenTargets(document, { autoDiscover: true });
    const exportTarget = targets.find((t) => t.label === 'Export CSV');
    expect(exportTarget).toBeDefined();

    expect(resolveTargetElement('add-customer')).toBe(
      document.getElementById('btn-add'),
    );
    expect(resolveTargetElement(exportTarget!.id)).toBe(
      document.getElementById('btn-export'),
    );
  });
});
