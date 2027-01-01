import { beforeEach, describe, expect, it } from 'vitest';
import { discoverScreenTargets } from '../src/discovery';
import {
  containsEmail,
  containsPhoneNumber,
  containsPii,
  isForbiddenElement,
  redactPii,
  sanitizeLabel,
  sanitizeRoute,
  sanitizeScreenTitle,
} from '../src/privacy';

describe('privacy guard', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('detects emails and phone numbers without flagging safe UI labels', () => {
    expect(containsEmail('jane.doe@acme.co')).toBe(true);
    expect(containsEmail('Add customer')).toBe(false);

    expect(containsPhoneNumber('+1 (555) 123-4567')).toBe(true);
    expect(containsPhoneNumber('555-123-4567')).toBe(true);
    expect(containsPhoneNumber('Call 555-0199')).toBe(true);
    expect(containsPhoneNumber('+46 70 123 45 67')).toBe(true);
    expect(containsPhoneNumber('0701234567')).toBe(true);

    // Safe non-PII numbers & dates
    expect(containsPhoneNumber('Export 2026 CSV')).toBe(false);
    expect(containsPhoneNumber('2026-09-06')).toBe(false);
    expect(containsPhoneNumber('Version 2.1.0')).toBe(false);
    expect(containsPhoneNumber('Step 1 of 4')).toBe(false);

    expect(containsPii('Reach bob@example.com')).toBe(true);
    expect(containsPii('+ Add customer')).toBe(false);
  });

  it('redacts PII from screen titles and strips query/hash from routes', () => {
    expect(sanitizeScreenTitle('Alice (alice@acme.com) — CRM')).toBe(
      'Alice ([redacted]) — CRM',
    );
    expect(sanitizeScreenTitle('Call +1 (555) 234-5678')).toBe(
      'Call [redacted]',
    );
    expect(sanitizeRoute('/customers?email=jane@acme.com&token=secret#tab')).toBe(
      '/customers',
    );
    expect(sanitizeRoute('/users/jane@acme.com/profile')).toBe(
      '/users/:redacted/profile',
    );
  });

  it('rejects labels that exceed 64 chars or contain PII', () => {
    expect(sanitizeLabel('  + Add   customer  ')).toBe('+ Add customer');
    expect(sanitizeLabel('a'.repeat(65))).toBeNull();
    expect(sanitizeLabel('Contact support@company.com')).toBeNull();
    expect(sanitizeLabel('Call +1 555-123-4567')).toBeNull();
  });

  it('never scrapes inputs, textareas, selects, contenteditable, password, data-ts-private, or table body cells', () => {
    document.body.innerHTML = `
      <header>
        <button data-ts-help="add-customer">+ Add customer</button>
      </header>
      <main>
        <input type="text" value="Secret Customer Name" data-ts-help="name-input" aria-label="Customer name" />
        <input type="password" value="hunter2" data-ts-help="pw" />
        <textarea data-ts-help="notes">Private medical note</textarea>
        <select data-ts-help="tier"><option selected>Enterprise</option></select>
        <div contenteditable="true" role="button" data-ts-help="editable">Inline secret draft</div>
        <section data-ts-private>
          <button data-ts-help="private-btn">Delete SSN 123-45-6789</button>
          <button>Private billing action</button>
        </section>
        <button>Email alice@acme.com</button>
        <button>Call +1 (555) 987-6543</button>
        <table>
          <thead>
            <tr><th><button>Sort by Name</button></th></tr>
          </thead>
          <tbody>
            <tr>
              <td>Alice Johnson</td>
              <td><button>Edit Alice Johnson</button></td>
              <td><button data-ts-help="row-delete">Delete row</button></td>
            </tr>
          </tbody>
        </table>
      </main>
    `;

    const targets = discoverScreenTargets(document, { autoDiscover: true });
    const labels = targets.map((t) => t.label);
    const ids = targets.map((t) => t.id);

    expect(ids).toContain('add-customer');
    expect(labels).toContain('Sort by Name'); // thead is safe header chrome

    // Strictly excluded elements
    expect(ids).not.toContain('name-input');
    expect(ids).not.toContain('pw');
    expect(ids).not.toContain('notes');
    expect(ids).not.toContain('tier');
    expect(ids).not.toContain('editable');
    expect(ids).not.toContain('private-btn');
    expect(ids).not.toContain('row-delete');

    const serialized = JSON.stringify(targets);
    expect(serialized).not.toContain('Secret Customer Name');
    expect(serialized).not.toContain('hunter2');
    expect(serialized).not.toContain('Private medical note');
    expect(serialized).not.toContain('Inline secret draft');
    expect(serialized).not.toContain('Private billing action');
    expect(serialized).not.toContain('alice@acme.com');
    expect(serialized).not.toContain('987-6543');
    expect(serialized).not.toContain('Alice Johnson');
  });

  it('flags forbidden elements directly via isForbiddenElement', () => {
    document.body.innerHTML = `
      <div data-ts-private><button id="p1">Hidden</button></div>
      <div contenteditable="true"><span id="ce1">Editable</span></div>
      <table><tbody><tr><td id="td1"><button id="tb1">Row</button></td></tr></tbody></table>
      <input id="in1" type="password" />
      <button id="ok1">Export CSV</button>
    `;

    expect(isForbiddenElement(document.getElementById('p1')!)).toBe(true);
    expect(isForbiddenElement(document.getElementById('ce1')!)).toBe(true);
    expect(isForbiddenElement(document.getElementById('td1')!)).toBe(true);
    expect(isForbiddenElement(document.getElementById('tb1')!)).toBe(true);
    expect(isForbiddenElement(document.getElementById('in1')!)).toBe(true);
    expect(isForbiddenElement(document.getElementById('ok1')!)).toBe(false);
    expect(redactPii('Test user@test.io')).toBe('Test [redacted]');
  });

  it('strips nested data-ts-private spans inside visible buttons', () => {
    document.body.innerHTML = `
      <button data-ts-help="profile-menu">Account <span data-ts-private>jane@acme.com</span></button>
    `;
    const targets = discoverScreenTargets(document, { autoDiscover: true });
    expect(targets).toEqual([
      { id: 'profile-menu', label: 'Account', role: 'button' },
    ]);
  });
});
