export const MAX_LABEL_LENGTH = 64;

const FORBIDDEN_TAGS = new Set([
  'INPUT',
  'TEXTAREA',
  'SELECT',
  'OPTION',
  'OPTGROUP',
  'SCRIPT',
  'STYLE',
  'NOSCRIPT',
  'TEMPLATE',
  'IFRAME',
  'OBJECT',
  'EMBED',
  'AUDIO',
  'VIDEO',
  'CANVAS',
  'TD',
]);

const EMAIL_RE = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/;
const EMAIL_GLOBAL_RE = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;

const PHONE_CANDIDATE_RE = /(?:\+?\d[\d\s().-]{6,}\d)/g;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const VERSION_RE = /^\d+\.\d+\.\d+(?:\.\d+)?$/;
const LOCAL_7_DIGIT_PHONE_RE = /^\d{3}[\s.-]\d{4}$/;

const SENSITIVE_AUTOCOMPLETE_RE = /(?:password|cc-|one-time-code|tel|email)/i;

function isLikelyPhoneSpan(candidate: string): boolean {
  const trimmed = candidate.trim();
  if (ISO_DATE_RE.test(trimmed) || VERSION_RE.test(trimmed)) {
    return false;
  }

  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) {
    return false;
  }

  if (trimmed.startsWith('+') && digits.length >= 7) {
    return true;
  }

  if (trimmed.includes('(') && trimmed.includes(')') && digits.length >= 7) {
    return true;
  }

  if (digits.length >= 10) {
    return true;
  }

  // Catch 7–9 digit hyphenated/spaced phone numbers such as 555-0199 or 555 0199
  if (LOCAL_7_DIGIT_PHONE_RE.test(trimmed)) {
    return true;
  }

  const groups = trimmed.split(/[\s.-]+/).filter(Boolean);
  return groups.length >= 3 && digits.length >= 7;
}

export function containsEmail(text: string): boolean {
  return EMAIL_RE.test(text);
}

export function containsPhoneNumber(text: string): boolean {
  PHONE_CANDIDATE_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = PHONE_CANDIDATE_RE.exec(text)) !== null) {
    if (isLikelyPhoneSpan(match[0])) {
      return true;
    }
  }
  return false;
}

export function containsPii(text: string): boolean {
  if (!text) return false;
  return containsEmail(text) || containsPhoneNumber(text);
}

export function redactPii(text: string): string {
  if (!text) return '';
  const withoutEmails = text.replace(EMAIL_GLOBAL_RE, '[redacted]');
  return withoutEmails.replace(PHONE_CANDIDATE_RE, (span) =>
    isLikelyPhoneSpan(span) ? '[redacted]' : span,
  );
}

export function isContentEditableElement(el: Element): boolean {
  let current: Element | null = el;
  while (current) {
    const attr = current.getAttribute('contenteditable');
    if (attr !== null && attr.toLowerCase() !== 'false') {
      return true;
    }
    current = current.parentElement;
  }
  return false;
}

/**
 * Strict Privacy Guard:
 * NEVER reads <input>, <textarea>, <select>, [contenteditable], [data-ts-private],
 * password/sensitive fields, table body cells (<td> / <tbody>), or the SDK's own UI.
 */
export function isForbiddenElement(el: Element): boolean {
  const tag = el.tagName.toUpperCase();
  if (FORBIDDEN_TAGS.has(tag)) {
    return true;
  }

  if (
    el.closest(
      '[data-ts-private], [data-ts-help-internal], tbody, td, input, textarea, select',
    ) !== null
  ) {
    return true;
  }

  if (isContentEditableElement(el)) {
    return true;
  }

  const typeAttr = el.getAttribute('type');
  if (typeAttr && typeAttr.toLowerCase() === 'password') {
    return true;
  }

  const autocomplete = el.getAttribute('autocomplete');
  if (autocomplete && SENSITIVE_AUTOCOMPLETE_RE.test(autocomplete)) {
    return true;
  }

  return false;
}

/**
 * Extracts visible text from an element while strictly skipping any nested
 * private, input, SVG, script, or aria-hidden subtrees.
 */
export function extractSafeElementText(el: Element): string {
  if (isForbiddenElement(el)) return '';

  const chunks: string[] = [];
  const walk = (node: Node): void => {
    if (node.nodeType === 3) {
      // TEXT_NODE
      const val = node.nodeValue;
      if (val) chunks.push(val);
      return;
    }
    if (node.nodeType !== 1) return; // ELEMENT_NODE only
    const childEl = node as Element;
    const tag = childEl.tagName.toUpperCase();
    if (
      tag === 'SVG' ||
      childEl.getAttribute('aria-hidden') === 'true' ||
      isForbiddenElement(childEl)
    ) {
      return;
    }
    for (let i = 0; i < childEl.childNodes.length; i += 1) {
      const child = childEl.childNodes[i];
      if (child) walk(child);
    }
  };

  for (let i = 0; i < el.childNodes.length; i += 1) {
    const child = el.childNodes[i];
    if (child) walk(child);
  }

  return chunks.join(' ').replace(/\s+/g, ' ').trim();
}

export function sanitizeLabel(
  raw: string | null | undefined,
  maxLength = MAX_LABEL_LENGTH,
): string | null {
  if (!raw) return null;
  const normalized = raw.replace(/\s+/g, ' ').trim();
  if (!normalized || normalized.length > maxLength) {
    return null;
  }
  if (containsPii(normalized)) {
    return null;
  }
  return normalized;
}

export function sanitizeScreenTitle(raw: string | null | undefined): string {
  if (!raw) return '';
  const cleaned = redactPii(raw).replace(/\s+/g, ' ').trim();
  return cleaned.length > 96 ? cleaned.slice(0, 96).trim() : cleaned;
}

export function sanitizeRoute(raw?: string): string {
  const input =
    raw ??
    (typeof window !== 'undefined' && window.location
      ? window.location.pathname
      : '/');
  if (!input) return '/';

  let pathname = input;
  try {
    if (/^https?:\/\//i.test(input)) {
      pathname = new URL(input).pathname;
    } else {
      const qIdx = input.indexOf('?');
      const hIdx = input.indexOf('#');
      const cut =
        qIdx >= 0 && hIdx >= 0
          ? Math.min(qIdx, hIdx)
          : qIdx >= 0
            ? qIdx
            : hIdx;
      pathname = cut >= 0 ? input.slice(0, cut) : input;
    }
  } catch {
    pathname = '/';
  }

  const segments = pathname
    .split('/')
    .map((seg) => (containsPii(decodeSafe(seg)) ? ':redacted' : seg));
  const joined = segments.join('/');
  return joined.startsWith('/') ? joined || '/' : `/${joined}`;
}

function decodeSafe(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
