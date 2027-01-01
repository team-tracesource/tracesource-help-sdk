import { describe, expect, it } from 'vitest';
import { matchQuestion, tokenize } from '../src/matcher';
import type { ScreenTarget, Walkthrough } from '../src/types';

const WALKTHROUGHS: Walkthrough[] = [
  {
    id: 'wt-add-customer',
    title: 'Add a new customer',
    description: 'Create a customer record and assign a billing contact.',
    keywords: ['customer', 'client', 'create', 'add'],
    routes: ['/customers'],
    steps: [
      {
        targetId: 'add-customer',
        title: 'Open the customer form',
        body: 'Click + Add customer in the top right.',
      },
      {
        targetId: 'save-customer',
        title: 'Save details',
        body: 'Review fields and click Save.',
      },
    ],
  },
  {
    id: 'wt-export-report',
    title: 'Export monthly CSV report',
    description: 'Download filtered records as a spreadsheet.',
    keywords: ['export', 'csv', 'download'],
    routes: ['/reports'],
    steps: [
      {
        targetId: 'export-csv',
        title: 'Click Export CSV',
        body: 'Download the current filtered view.',
      },
    ],
  },
];

const TARGETS: ScreenTarget[] = [
  { id: 'add-customer', label: '+ Add customer', role: 'button', section: 'Header' },
  { id: 'auto:header-export-csv', label: 'Export CSV', role: 'button', section: 'Header' },
  { id: 'auto:sidebar-settings', label: 'Settings', role: 'link', section: 'Sidebar' },
];

describe('0-credit BM25 matcher', () => {
  it('tokenizes and stems user questions cleanly', () => {
    expect(tokenize('How do I add new customers?')).toEqual(['add', 'new', 'customer']);
    expect(tokenize('Exporting invoices to CSV')).toEqual(['export', 'invoice', 'csv']);
  });

  it('matches registered walkthroughs at high confidence with route boost', () => {
    const res = matchQuestion(
      'How do I add a new customer?',
      WALKTHROUGHS,
      TARGETS,
      '/customers',
    );

    expect(res.confidence).toBe('high');
    expect(res.walkthrough?.id).toBe('wt-add-customer');
    expect(res.answer).toContain('Add a new customer');
  });

  it('synthesizes dynamic spotlight guides from discovered targets when no walkthrough is registered', () => {
    const res = matchQuestion(
      'How do I create a new client?',
      [],
      TARGETS,
      '/customers',
    );

    expect(res.confidence).toBe('medium');
    expect(res.targets[0]?.id).toBe('add-customer');
    expect(res.synthesizedWalkthrough).toBeDefined();
    expect(res.synthesizedWalkthrough?.steps[0]?.targetId).toBe('add-customer');
    expect(res.answer).toContain('+ Add customer');
  });

  it('handles synonym matching for export/download and preferences/settings', () => {
    const exportMatch = matchQuestion('Where can I download my data?', [], TARGETS);
    expect(exportMatch.targets[0]?.label).toBe('Export CSV');

    const settingsMatch = matchQuestion('Change workspace preferences', [], TARGETS);
    expect(settingsMatch.targets[0]?.label).toBe('Settings');
  });

  it('returns a calm none-confidence fallback when nothing matches', () => {
    const res = matchQuestion('Quantum flux capacitor', [], TARGETS);
    expect(res.confidence).toBe('none');
    expect(res.targets).toHaveLength(0);
    expect(res.answer).toContain('Visible actions include');
  });
});
