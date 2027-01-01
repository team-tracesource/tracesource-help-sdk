# `@tracesource/help-sdk`

The official **1-Line Contextual Help Intelligence & Live Spotlight Walkthrough SDK** for any web app or website (HTML, React, Vue, Next.js, Nuxt, Shopify).

- **Zero runtime dependencies** — tiny minified `<script>` bundle (`< 15 KB` gzip).
- **Shadow DOM isolated** — host stylesheets never clash with the floating Help Hub or Spotlight Coach Card.
- **Live Spotlight Walkthroughs** — full-viewport SVG `evenodd` cutout scrim, warm peach highlight ring, smart viewport-flipping Coach Card, `scroll`/`resize`/`MutationObserver`/SPA route tracking, and compact `Help · Walkthrough X/Y` pill.
- **Zero-PII Auto-Discovery** — safely discovers visible controls (`data-ts-help` + ARIA/button labels) while strictly ignoring `<input>`, `<textarea>`, `<select>`, `[contenteditable]`, `[data-ts-private]`, password fields, emails, phone numbers, and `<tbody>`/`<td>` table body cells.
- **0-Credit Local BM25 Matching** — matches registered walkthroughs and synthesizes dynamic spotlight steps locally before hitting the API, with graceful offline fallback.

---

## 1-Line HTML Drop-In

Add a single `<script>` tag to any page:

```html
<script
  src="https://cdn.tracesource.co/help-sdk.js"
  data-site-key="ts_site_..."
  data-auto-discover="true"
  async
></script>
```

### Supported `data-*` Attributes

| Attribute | Default | Description |
| --- | --- | --- |
| `data-site-key` | *(required)* | Your TraceSource site key (`ts_site_...`). |
| `data-auto-discover` | `"true"` | Automatically discover safe visible interactive controls (capped at 40/screen). |
| `data-base-url` | `"https://api.tracesource.co"` | Custom API base URL. |
| `data-locale` | browser default | Optional locale hint sent with answer requests. |
| `data-position` | `"bottom-right"` | `"bottom-right"` or `"bottom-left"`. |
| `data-title` | `"Help & Guide"` | Floating Hub header title. |
| `data-offline` | `"false"` | Run strictly in local 0-credit preview mode (no network calls). |

---

## Tagging Key Elements (`data-ts-help`)

Explicit `data-ts-help` attributes take precedence over auto-discovered controls and provide stable IDs across UI copy changes:

```html
<button
  data-ts-help="add-customer"
  data-ts-help-label="Add customer"
  data-ts-help-section="Header"
>
  + Add customer
</button>
```

Mark any sensitive region with `data-ts-private` to exclude it unconditionally:

```html
<section data-ts-private>
  <!-- Never inspected or discovered -->
</section>
```

---

## npm Usage (React, Vue, Next.js, Nuxt)

```bash
npm install @tracesource/help-sdk
```

### React / Next.js

```tsx
'use client';

import { useEffect } from 'react';
import { TraceSourceHelp } from '@tracesource/help-sdk';

export function HelpProvider() {
  useEffect(() => {
    TraceSourceHelp.init({
      siteKey: 'ts_site_...',
      autoDiscover: true,
    });

    TraceSourceHelp.registerWalkthroughs([
      {
        id: 'add-customer',
        title: 'Add a new customer',
        keywords: ['customer', 'create', 'new'],
        routes: ['/customers'],
        steps: [
          {
            targetId: 'add-customer',
            title: 'Open the customer form',
            body: 'Click + Add customer in the top right.',
          },
        ],
      },
    ]);

    return () => TraceSourceHelp.destroy();
  }, []);

  return null;
}
```

### Vue 3 / Nuxt

```ts
import { onMounted, onUnmounted } from 'vue';
import { TraceSourceHelp } from '@tracesource/help-sdk';

export function useTraceSourceHelp() {
  onMounted(() => {
    TraceSourceHelp.init({
      siteKey: 'ts_site_...',
      autoDiscover: true,
    });
  });

  onUnmounted(() => {
    TraceSourceHelp.destroy();
  });
}
```

### Custom Walkthroughs via Global `<script>` API

```html
<script>
  window.addEventListener('load', () => {
    window.TraceSourceHelp?.registerWalkthroughs([
      {
        id: 'customer-quickstart',
        title: 'Add & export customers',
        description: 'Create a customer and download a CSV copy.',
        steps: [
          {
            targetId: 'add-customer',
            title: 'Add your first customer',
            body: 'Click "+ Add customer" in the header.',
          },
          {
            targetId: 'auto:header-export-csv',
            title: 'Export CSV',
            body: 'Download the filtered list anytime.',
          },
        ],
      },
    ]);
  });
</script>
```

---

## Public API

- `TraceSourceHelp.init(config)` — initialize and mount the Shadow DOM Hub and Spotlight overlay.
- `TraceSourceHelp.open(tab?)` — open the floating Hub (`'guide' | 'walkthroughs' | 'report'`).
- `TraceSourceHelp.close()` — close the floating Hub.
- `TraceSourceHelp.registerWalkthroughs(walkthroughs)` — register multi-step walkthroughs.
- `TraceSourceHelp.startWalkthrough(idOrWalkthrough)` — launch a live Spotlight walkthrough.
- `TraceSourceHelp.highlightTarget(targetId, options?)` — spotlight a single screen target.
- `TraceSourceHelp.discoverTargets(root?)` — return the sanitized, zero-PII target list for the current screen.
- `TraceSourceHelp.destroy()` — cleanly unmount Shadow DOM, observers, and event listeners.

---

## Backend Wire Contract

- `POST {baseUrl}/api/v1/embed/support/answer`
  - Request: `{ key, question, route, conversationId?, locale?, screenContext: { screenTitle, route, platform: "web", targets: [{ id, label, role, section? }], availableWalkthroughs: [{ id, title, stepCount }] } }`
  - Response: `{ answer, conversationId?, suggestedWalkthroughId?, suggestedWalkthroughTitle?, suggestedTargetIds?, steps?: [{ targetId, title, body }] }`
- `POST {baseUrl}/api/v1/embed/support/report`
  - Request: `{ key, summary, details, route, email? }`
- `POST {baseUrl}/api/v1/embed/support/feedback`
  - Request: `{ key, event: "helpful" | "not_helpful" | "walkthrough_started" | "walkthrough_completed" | "walkthrough_skipped", walkthroughId?, route }`

---

## Local Development & Standalone Demo

```bash
npm install
npm run typecheck
npm run build
npm test
```

Open [`demo/index.html`](./demo/index.html) directly in a browser (after `npm run build`) to try the live Spotlight walkthroughs and Zero-PII auto-discovery with zero server required.
