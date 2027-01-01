import { HelpApiClient } from './client';
import {
  discoverScreenTargets,
  discoverTargetsWithElements,
  resolveTargetElement,
} from './discovery';
import { HelpHub } from './hub';
import { matchQuestion, synthesizeWalkthroughFromTargets } from './matcher';
import {
  containsPii,
  isForbiddenElement,
  redactPii,
  sanitizeLabel,
  sanitizeRoute,
  sanitizeScreenTitle,
} from './privacy';
import {
  buildCutoutPath,
  computeCoachCardPosition,
  SpotlightController,
} from './spotlight';
import type {
  HelpSdkConfig,
  HelpSdkPosition,
  HighlightTargetOptions,
  HubTab,
  ScreenTarget,
  TraceSourceHelpApi,
  Walkthrough,
} from './types';

export * from './types';
export {
  HelpApiClient,
  HelpHub,
  SpotlightController,
  buildCutoutPath,
  computeCoachCardPosition,
  containsPii,
  discoverScreenTargets,
  discoverTargetsWithElements,
  isForbiddenElement,
  matchQuestion,
  redactPii,
  resolveTargetElement,
  sanitizeLabel,
  sanitizeRoute,
  sanitizeScreenTitle,
  synthesizeWalkthroughFromTargets,
};

let activeConfig: HelpSdkConfig | null = null;
let activeHub: HelpHub | null = null;
const registeredWalkthroughs = new Map<string, Walkthrough>();

function getWalkthroughList(): Walkthrough[] {
  return Array.from(registeredWalkthroughs.values());
}

export const TraceSourceHelp: TraceSourceHelpApi = {
  init(config: HelpSdkConfig): void {
    if (!config || !config.siteKey) {
      throw new Error('@tracesource/help-sdk: siteKey is required.');
    }

    if (activeHub) {
      activeHub.destroy();
      activeHub = null;
    }

    activeConfig = {
      autoDiscover: true,
      localFirst: true,
      position: 'bottom-right',
      ...config,
    };

    if (config.walkthroughs && config.walkthroughs.length > 0) {
      for (const wt of config.walkthroughs) {
        if (wt && wt.id && Array.isArray(wt.steps) && wt.steps.length > 0) {
          registeredWalkthroughs.set(wt.id, wt);
        }
      }
    }

    if (typeof document === 'undefined') {
      return;
    }

    const client = new HelpApiClient({
      siteKey: activeConfig.siteKey,
      baseUrl: activeConfig.baseUrl,
      offline: activeConfig.offline,
      fetch: activeConfig.fetch,
    });

    activeHub = new HelpHub({
      config: activeConfig,
      client,
      getWalkthroughs: getWalkthroughList,
      findWalkthroughById: (id) => registeredWalkthroughs.get(id),
    });
  },

  open(tab?: HubTab): void {
    activeHub?.open(tab);
  },

  close(): void {
    activeHub?.close();
  },

  startWalkthrough(walkthroughOrId: string | Walkthrough): boolean {
    if (!activeHub) return false;
    const wt =
      typeof walkthroughOrId === 'string'
        ? registeredWalkthroughs.get(walkthroughOrId)
        : walkthroughOrId;
    if (!wt || !wt.steps || wt.steps.length === 0) {
      return false;
    }
    return activeHub.startWalkthrough(wt);
  },

  highlightTarget(
    targetId: string,
    options: HighlightTargetOptions = {},
  ): boolean {
    if (!activeHub || !targetId) return false;
    const autoDiscover = activeConfig?.autoDiscover ?? true;
    const discovered = discoverTargetsWithElements(document, {
      autoDiscover,
      maxTargets: activeConfig?.maxTargets,
    });
    const matched = discovered.find((t) => t.id === targetId);
    const targetEl =
      matched?.element ?? resolveTargetElement(targetId, document, autoDiscover);

    if (!targetEl) return false;

    const label = matched?.label ?? targetId;
    const location = matched?.section ? ` in ${matched.section}` : '';
    const singleStepWalkthrough: Walkthrough = {
      id: `highlight:${targetId}`,
      title: options.title ?? label,
      steps: [
        {
          targetId,
          title: options.title ?? label,
          body:
            options.body ??
            `Click "${label}"${location} to continue.`,
          placement: options.placement,
        },
      ],
    };
    return activeHub.startWalkthrough(singleStepWalkthrough);
  },

  registerWalkthroughs(walkthroughs: Walkthrough[]): void {
    if (!Array.isArray(walkthroughs)) return;
    for (const wt of walkthroughs) {
      if (wt && wt.id && Array.isArray(wt.steps) && wt.steps.length > 0) {
        registeredWalkthroughs.set(wt.id, wt);
      }
    }
    activeHub?.refreshWalkthroughs();
  },

  discoverTargets(root?: ParentNode): ScreenTarget[] {
    return discoverScreenTargets(root, {
      autoDiscover: activeConfig?.autoDiscover ?? true,
      maxTargets: activeConfig?.maxTargets,
    });
  },

  destroy(): void {
    if (activeHub) {
      activeHub.destroy();
      activeHub = null;
    }
    activeConfig = null;
    registeredWalkthroughs.clear();
  },
};

function parseBoolAttr(value: string | null, fallback: boolean): boolean {
  if (value === null) return fallback;
  const norm = value.trim().toLowerCase();
  if (norm === 'false' || norm === '0' || norm === 'no') return false;
  if (norm === 'true' || norm === '1' || norm === 'yes' || norm === '') {
    return true;
  }
  return fallback;
}

export function autoBootFromScript(
  doc?: Document,
  preferredScript?: Element | null,
): boolean {
  const targetDoc = doc ?? (typeof document !== 'undefined' ? document : null);
  if (!targetDoc) return false;

  let scriptEl: Element | null = null;
  if (preferredScript && preferredScript.getAttribute('data-site-key')) {
    scriptEl = preferredScript;
  } else if (
    targetDoc.currentScript &&
    targetDoc.currentScript.getAttribute('data-site-key')
  ) {
    scriptEl = targetDoc.currentScript;
  } else {
    scriptEl = targetDoc.querySelector('script[data-site-key]');
  }

  if (!scriptEl) return false;

  const siteKey = scriptEl.getAttribute('data-site-key')?.trim();
  if (!siteKey) return false;

  const positionAttr = scriptEl.getAttribute('data-position')?.trim();
  const position: HelpSdkPosition =
    positionAttr === 'bottom-left' ? 'bottom-left' : 'bottom-right';

  const config: HelpSdkConfig = {
    siteKey,
    baseUrl: scriptEl.getAttribute('data-base-url')?.trim() || undefined,
    autoDiscover: parseBoolAttr(scriptEl.getAttribute('data-auto-discover'), true),
    locale: scriptEl.getAttribute('data-locale')?.trim() || undefined,
    position,
    title: scriptEl.getAttribute('data-title')?.trim() || undefined,
    offline: parseBoolAttr(scriptEl.getAttribute('data-offline'), false),
    localFirst: parseBoolAttr(scriptEl.getAttribute('data-local-first'), true),
  };

  TraceSourceHelp.init(config);
  return true;
}

declare global {
  interface Window {
    TraceSourceHelp?: TraceSourceHelpApi;
  }
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  window.TraceSourceHelp = TraceSourceHelp;

  const currentScript = document.currentScript;
  const boot = (): void => {
    if (!activeHub) {
      autoBootFromScript(document, currentScript);
    }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
}

export default TraceSourceHelp;
