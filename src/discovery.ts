import {
  containsPii,
  extractSafeElementText,
  isForbiddenElement,
  sanitizeLabel,
} from './privacy';
import type { DiscoveredTarget, ScreenTarget } from './types';

export const MAX_DISCOVERED_TARGETS = 40;

const AUTO_DISCOVER_SELECTOR =
  'button, a[href], [role="button"], [role="tab"], nav a';

export interface DiscoverOptions {
  autoDiscover?: boolean;
  maxTargets?: number;
}

function hasRealLayout(doc: Document | null): boolean {
  if (!doc || !doc.body || typeof doc.body.getBoundingClientRect !== 'function') {
    return false;
  }
  const bodyRect = doc.body.getBoundingClientRect();
  return bodyRect.width > 0 || bodyRect.height > 0;
}

export function isElementVisible(el: Element): boolean {
  if ((el as HTMLElement).hidden) return false;
  if (el.getAttribute('aria-hidden') === 'true') return false;
  if (el.closest('[hidden], [aria-hidden="true"], template') !== null) {
    return false;
  }

  const doc = el.ownerDocument;
  const win = doc?.defaultView;
  if (win && typeof win.getComputedStyle === 'function') {
    const style = win.getComputedStyle(el);
    if (
      style.display === 'none' ||
      style.visibility === 'hidden' ||
      style.opacity === '0'
    ) {
      return false;
    }
  } else {
    const inlineStyle = (el as HTMLElement).style;
    if (
      inlineStyle &&
      (inlineStyle.display === 'none' ||
        inlineStyle.visibility === 'hidden' ||
        inlineStyle.opacity === '0')
    ) {
      return false;
    }
  }

  // Enforce non-zero geometry when a real layout engine is active
  if (hasRealLayout(doc) && typeof el.getBoundingClientRect === 'function') {
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 && rect.height <= 0) {
      return false;
    }
  }

  return true;
}

function isDisabledElement(el: Element): boolean {
  if (el.hasAttribute('disabled')) return true;
  if (el.getAttribute('aria-disabled') === 'true') return true;
  return false;
}

function inferRole(el: Element): string {
  const explicitRole = el.getAttribute('role')?.trim().toLowerCase();
  if (explicitRole) return explicitRole;

  const tag = el.tagName.toUpperCase();
  if (tag === 'BUTTON') return 'button';
  if (tag === 'A') return 'link';
  return 'control';
}

function inferSection(el: Element): string | undefined {
  const directSection = sanitizeLabel(el.getAttribute('data-ts-help-section'));
  if (directSection) return directSection;

  const taggedAncestor = el.closest('[data-ts-help-section]');
  if (taggedAncestor) {
    const ancestorLabel = sanitizeLabel(
      taggedAncestor.getAttribute('data-ts-help-section'),
    );
    if (ancestorLabel) return ancestorLabel;
  }

  const landmark = el.closest(
    'nav, header, aside, footer, main, section[aria-label], [role="navigation"], [role="banner"], [role="toolbar"]',
  );
  if (!landmark) return undefined;

  const ariaLabel = sanitizeLabel(landmark.getAttribute('aria-label'));
  if (ariaLabel) return ariaLabel;

  const tag = landmark.tagName.toUpperCase();
  if (tag === 'NAV' || landmark.getAttribute('role') === 'navigation') {
    return 'Navigation';
  }
  if (tag === 'HEADER' || landmark.getAttribute('role') === 'banner') {
    return 'Header';
  }
  if (tag === 'ASIDE') return 'Sidebar';
  if (tag === 'FOOTER') return 'Footer';
  if (landmark.getAttribute('role') === 'toolbar') return 'Toolbar';
  return undefined;
}

function slugify(value: string): string {
  const slug = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return slug || 'control';
}

function humanizeId(id: string): string {
  return id
    .replace(/^auto:/, '')
    .replace(/[-_.:/]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function allocateUniqueId(base: string, usedIds: Set<string>): string {
  if (!usedIds.has(base)) {
    usedIds.add(base);
    return base;
  }
  let suffix = 2;
  while (usedIds.has(`${base}-${suffix}`)) {
    suffix += 1;
  }
  const unique = `${base}-${suffix}`;
  usedIds.add(unique);
  return unique;
}

function getExplicitTargetLabel(el: Element, rawId: string): string | null {
  return (
    sanitizeLabel(el.getAttribute('data-ts-help-label')) ??
    sanitizeLabel(el.getAttribute('aria-label')) ??
    sanitizeLabel(extractSafeElementText(el)) ??
    sanitizeLabel(humanizeId(rawId))
  );
}

function getAutoTargetLabel(el: Element): string | null {
  const aria = el.getAttribute('aria-label');
  if (aria !== null) {
    return sanitizeLabel(aria);
  }
  return sanitizeLabel(extractSafeElementText(el));
}

export function discoverTargetsWithElements(
  root?: ParentNode,
  options: DiscoverOptions = {},
): DiscoveredTarget[] {
  const container: ParentNode | null =
    root ?? (typeof document !== 'undefined' ? document : null);
  if (!container) return [];

  const autoDiscover = options.autoDiscover ?? true;
  const maxTargets = Math.min(
    Math.max(1, options.maxTargets ?? MAX_DISCOVERED_TARGETS),
    MAX_DISCOVERED_TARGETS,
  );

  const results: DiscoveredTarget[] = [];
  const seenElements = new Set<Element>();
  const usedIds = new Set<string>();

  // Pass 1: Explicit [data-ts-help] elements take highest precedence
  const explicitNodes = container.querySelectorAll('[data-ts-help]');
  for (let i = 0; i < explicitNodes.length && results.length < maxTargets; i += 1) {
    const el = explicitNodes[i];
    if (!el || seenElements.has(el)) continue;
    if (isForbiddenElement(el) || !isElementVisible(el)) continue;

    const rawId = el.getAttribute('data-ts-help')?.trim();
    if (!rawId || containsPii(rawId)) continue;

    const label = getExplicitTargetLabel(el, rawId);
    if (!label) continue;

    const id = allocateUniqueId(rawId, usedIds);
    const section = inferSection(el);
    const role = inferRole(el);

    seenElements.add(el);
    results.push({
      id,
      label,
      role,
      ...(section ? { section } : {}),
      source: 'explicit',
      element: el,
    });
  }

  // Pass 2: Safe auto-discovery of visible interactive controls
  if (autoDiscover && results.length < maxTargets) {
    const candidates = container.querySelectorAll(AUTO_DISCOVER_SELECTOR);
    for (let i = 0; i < candidates.length && results.length < maxTargets; i += 1) {
      const el = candidates[i];
      if (!el || seenElements.has(el)) continue;
      if (
        isForbiddenElement(el) ||
        isDisabledElement(el) ||
        !isElementVisible(el)
      ) {
        continue;
      }

      const label = getAutoTargetLabel(el);
      if (!label) continue;

      const section = inferSection(el);
      const role = inferRole(el);
      const slugBase = `auto:${slugify(section ? `${section}-${label}` : label)}`;
      const id = allocateUniqueId(slugBase, usedIds);

      seenElements.add(el);
      results.push({
        id,
        label,
        role,
        ...(section ? { section } : {}),
        source: 'auto',
        element: el,
      });
    }
  }

  return results;
}

export function toScreenTargets(discovered: DiscoveredTarget[]): ScreenTarget[] {
  return discovered.map(({ id, label, role, section }) => ({
    id,
    label,
    role,
    ...(section ? { section } : {}),
  }));
}

export function discoverScreenTargets(
  root?: ParentNode,
  options: DiscoverOptions = {},
): ScreenTarget[] {
  return toScreenTargets(discoverTargetsWithElements(root, options));
}

export function resolveTargetElement(
  targetId: string,
  root?: ParentNode,
  autoDiscover = true,
): Element | null {
  const container: ParentNode | null =
    root ?? (typeof document !== 'undefined' ? document : null);
  if (!container || !targetId) return null;

  // Direct check against [data-ts-help] first (fast path)
  const explicitNodes = container.querySelectorAll('[data-ts-help]');
  for (let i = 0; i < explicitNodes.length; i += 1) {
    const el = explicitNodes[i];
    if (
      el &&
      el.getAttribute('data-ts-help')?.trim() === targetId &&
      !isForbiddenElement(el) &&
      isElementVisible(el)
    ) {
      return el;
    }
  }

  // Match against discovered targets (including deterministic auto: IDs)
  const discovered = discoverTargetsWithElements(container, { autoDiscover });
  const exact = discovered.find((t) => t.id === targetId);
  if (exact) return exact.element;

  // Case-insensitive label fallback
  const lower = targetId.toLowerCase();
  const byLabel = discovered.find((t) => t.label.toLowerCase() === lower);
  return byLabel ? byLabel.element : null;
}
