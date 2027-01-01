import type { HelpApiClient } from './client';
import { discoverScreenTargets } from './discovery';
import { matchQuestion, synthesizeWalkthroughFromTargets } from './matcher';
import { sanitizeRoute, sanitizeScreenTitle } from './privacy';
import { SpotlightController } from './spotlight';
import type {
  ActiveWalkthroughState,
  HelpSdkConfig,
  HubTab,
  ScreenContext,
  ScreenTarget,
  SupportFeedbackEvent,
  Walkthrough,
} from './types';

const HOST_ELEMENT_ID = 'tracesource-help-root';

const iconSvg = (paths: string, size = 14): string =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`;

const ICON_HELP = iconSvg(
  '<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><path d="M12 17h.01"/>',
  16,
);
const ICON_CLOSE = iconSvg('<path d="M18 6 6 18"/><path d="m6 6 12 12"/>', 15);
const ICON_ARROW = iconSvg('<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>');
const ICON_TARGET = iconSvg(
  '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3"/>',
);
const ICON_CHECK = iconSvg('<path d="M20 6 9 17l-5-5"/>');

function mk<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const SHADOW_STYLES = /*css*/`
:host{all:initial;font-family:"Outfit","Plus Jakarta Sans",-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;color:#111111;-webkit-font-smoothing:antialiased}
*,*::before,*::after{box-sizing:border-box}
[hidden]{display:none!important}
.ts-spotlight-root{position:fixed;inset:0;z-index:2147483645;pointer-events:none}
.ts-spotlight-scrim{position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none}
.ts-spotlight-ring{position:fixed;border:2px solid #ea580c;border-radius:12px;box-shadow:0 0 0 4px rgba(234,88,12,.22),0 0 22px rgba(234,88,12,.28);pointer-events:none;transition:left .18s ease,top .18s ease,width .18s ease,height .18s ease;animation:ts-ring-pulse 2.2s ease-in-out infinite}
@keyframes ts-ring-pulse{0%,100%{box-shadow:0 0 0 4px rgba(234,88,12,.22),0 0 20px rgba(234,88,12,.24)}50%{box-shadow:0 0 0 6px rgba(234,88,12,.3),0 0 28px rgba(234,88,12,.36)}}
.ts-coach-card{position:fixed;width:min(320px,calc(100vw - 32px));background:#fff;color:#111111;border:1px solid #d6d2c7;border-radius:14px;padding:14px 16px;box-shadow:0 18px 40px rgba(17,17,17,.16),0 2px 6px rgba(17,17,17,.08);pointer-events:auto;z-index:2147483646;transition:left .18s ease,top .18s ease}
.ts-coach-head,.ts-card-head,.ts-header,.ts-target-row,.ts-feedback-row,.ts-coach-foot{display:flex;align-items:center;justify-content:space-between;gap:8px}
.ts-coach-head{margin-bottom:10px}
.ts-coach-meta,.ts-coach-nav,.ts-header-title-wrap{display:flex;align-items:center;gap:8px}
.ts-header-title-wrap{min-width:0}
.ts-coach-step{display:inline-flex;align-items:center;padding:2px 8px;border-radius:999px;font-size:11px;font-weight:600;background:#ffedd5;color:#ea580c}
.ts-coach-dots{display:flex;align-items:center;gap:4px}
.ts-coach-dot{width:6px;height:6px;border-radius:999px;background:#d6d2c7;transition:width .16s ease,background-color .16s ease}
.ts-coach-dot.is-active{width:16px;background:#ea580c}
.ts-coach-dot.is-done{background:#166534}
.ts-coach-title{margin:0 0 6px;font-size:15px;font-weight:600;line-height:1.3;color:#111111}
.ts-coach-body,.ts-card-desc{margin:0;font-size:13px;line-height:1.48;color:#52504b}
.ts-coach-missing{margin:8px 0 0;padding:6px 8px;border-radius:8px;background:#f2f1ec;font-size:12px;color:#52504b}
.ts-coach-foot{margin-top:14px;padding-top:10px;border-top:1px solid #ebe9e1}
.ts-hub-anchor{position:fixed;bottom:20px;right:20px;z-index:2147483647;display:flex;flex-direction:column;align-items:flex-end;gap:10px}
.ts-hub-anchor.is-left{right:auto;left:20px;align-items:flex-start}
.ts-launcher{display:inline-flex;align-items:center;gap:8px;height:42px;padding:0 16px;border-radius:999px;border:1px solid #111111;background:#111111;color:#f2f1ec;font:600 13px/1 inherit;cursor:pointer;box-shadow:0 10px 24px rgba(17,17,17,.18);transition:transform .14s ease,background-color .14s ease,border-color .14s ease}
.ts-launcher:hover{transform:translateY(-1px);background:#262522}
.ts-launcher.is-walkthrough{background:#f2f1ec;color:#111111;border-color:#ea580c;box-shadow:0 8px 22px rgba(234,88,12,.2)}
.ts-launcher-dot{width:8px;height:8px;border-radius:999px;background:#ea580c}
.ts-panel{width:min(380px,calc(100vw - 24px));max-height:min(600px,calc(100vh - 96px));display:flex;flex-direction:column;background:#f2f1ec;color:#111111;border:1px solid #d6d2c7;border-radius:16px;overflow:hidden;box-shadow:0 22px 48px rgba(17,17,17,.18),0 2px 8px rgba(17,17,17,.08)}
.ts-header{padding:14px 16px 10px;background:#f2f1ec}
.ts-header-title{margin:0;font-size:15px;font-weight:600;color:#111111}
.ts-route-pill{max-width:150px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding:2px 7px;border-radius:6px;background:#e6e4dc;color:#52504b;font-size:11px;font-weight:500}
.ts-tabs{display:grid;grid-template-columns:repeat(3,1fr);gap:4px;margin:0 16px 12px;padding:3px;border-radius:10px;background:#e6e4dc}
.ts-tab{border:0;border-radius:8px;padding:7px 8px;background:transparent;color:#52504b;font:600 12px/1 inherit;cursor:pointer;transition:background-color .12s ease,color .12s ease}
.ts-tab[aria-selected="true"]{background:#fff;color:#111111;box-shadow:0 1px 2px rgba(17,17,17,.08)}
.ts-body{flex:1;overflow-y:auto;padding:0 16px 14px;display:flex;flex-direction:column;gap:12px}
.ts-ask-form{display:flex;gap:6px}
.ts-input,.ts-textarea{width:100%;border:1px solid #d6d2c7;border-radius:10px;background:#fff;color:#111111;font:400 13px/1.4 inherit;padding:9px 11px;outline:none}
.ts-input:focus,.ts-textarea:focus{border-color:#111111}
.ts-textarea{min-height:82px;resize:vertical}
.ts-section-label{margin:2px 0 6px;font-size:11px;font-weight:600;letter-spacing:.05em;text-transform:uppercase;color:#6b6862}
.ts-chips,.ts-actions-row{display:flex;flex-wrap:wrap;align-items:center;gap:6px}
.ts-chip{border:1px solid #d6d2c7;border-radius:999px;background:#fff;color:#111111;font:500 12px/1.2 inherit;padding:6px 10px;cursor:pointer}
.ts-chip:hover,.ts-btn-secondary:hover{border-color:#111111}
.ts-card{background:#fff;border:1px solid #dfdcd2;border-radius:12px;padding:12px 14px;display:flex;flex-direction:column;gap:8px}
.ts-card-title{margin:0;font-size:14px;font-weight:600;color:#111111}
.ts-badge{display:inline-flex;align-items:center;gap:4px;padding:2px 8px;border-radius:999px;font-size:11px;font-weight:600}
.ts-badge-emerald{background:#dcfce7;color:#166534}
.ts-badge-peach{background:#ffedd5;color:#ea580c}
.ts-badge-neutral{background:#f2f1ec;color:#52504b}
.ts-btn-primary,.ts-btn-peach,.ts-btn-secondary,.ts-btn-ghost,.ts-icon-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;border-radius:9px;font:600 12px/1 inherit;cursor:pointer;transition:background-color .12s ease,border-color .12s ease}
.ts-btn-primary{border:1px solid #111111;background:#111111;color:#fff;padding:8px 12px}
.ts-btn-primary:hover{background:#292825}
.ts-btn-primary.is-complete{background:#166534;border-color:#166534}
.ts-btn-primary.is-complete:hover{background:#14532d}
.ts-btn-peach{border:1px solid #ea580c;background:#ea580c;color:#fff;padding:8px 12px}
.ts-btn-peach:hover{background:#c2410c}
.ts-btn-secondary{border:1px solid #d6d2c7;background:#fff;color:#111111;padding:7px 11px}
.ts-btn-ghost{border:0;background:transparent;color:#52504b;padding:6px;font-weight:500}
.ts-btn-ghost:hover{color:#111111}
.ts-icon-btn{width:28px;height:28px;border:0;border-radius:8px;background:transparent;color:#52504b}
.ts-icon-btn:hover{background:#e6e4dc;color:#111111}
.ts-feedback-row{padding-top:8px;border-top:1px solid #ebe9e1;font-size:12px;color:#6b6862}
.ts-target-row{padding:9px 12px;background:#fff;border:1px solid #dfdcd2;border-radius:10px}
.ts-target-info{min-width:0}
.ts-target-name{font-size:13px;font-weight:600;color:#111111;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ts-target-meta{font-size:11px;color:#6b6862}
.ts-field{display:flex;flex-direction:column;gap:4px}
.ts-label{font-size:12px;font-weight:600;color:#111111}
.ts-footer{padding:9px 16px;border-top:1px solid #dfdcd2;background:#ebe9e1;font-size:11px;color:#6b6862;line-height:1.4}
.ts-status-box{padding:12px 14px;border-radius:12px;font-size:13px;line-height:1.45;display:flex;flex-direction:column;gap:8px}
.ts-status-emerald{background:#dcfce7;color:#166534;border:1px solid #bbf7d0}
.ts-status-peach{background:#ffedd5;color:#9a3412;border:1px solid #fed7aa}
.ts-empty{padding:16px;border-radius:12px;background:#fff;border:1px dashed #d6d2c7;font-size:13px;color:#6b6862;text-align:center}
`;

interface AnswerViewState {
  question: string;
  answer: string;
  badgeText: string;
  badgeVariant: 'emerald' | 'peach' | 'neutral';
  walkthrough?: Walkthrough;
  suggestedTargets: ScreenTarget[];
  feedbackSent?: 'helpful' | 'not_helpful';
  canEscalateToApi?: boolean;
}

export interface HubDependencies {
  config: HelpSdkConfig;
  client: HelpApiClient;
  getWalkthroughs: () => Walkthrough[];
  findWalkthroughById: (id: string) => Walkthrough | undefined;
}

export class HelpHub {
  private readonly deps: HubDependencies;
  private readonly hostEl: HTMLDivElement;
  private readonly shadow: ShadowRoot;
  private readonly spotlight: SpotlightController;
  private readonly panelEl: HTMLElement;
  private readonly launcherBtn: HTMLButtonElement;
  private readonly routePillEl: HTMLSpanElement;
  private readonly bodyEl: HTMLDivElement;
  private readonly tabButtons = new Map<HubTab, HTMLButtonElement>();

  private isOpen = false;
  private activeTab: HubTab = 'guide';
  private activeWalkthroughState: ActiveWalkthroughState | null = null;
  private conversationId?: string;
  private isLoadingAnswer = false;
  private lastAnswer: AnswerViewState | null = null;
  private reportStatus: { ok: boolean; message: string; offline?: boolean } | null =
    null;

  constructor(deps: HubDependencies) {
    this.deps = deps;

    document.getElementById(HOST_ELEMENT_ID)?.remove();

    this.hostEl = mk('div');
    this.hostEl.id = HOST_ELEMENT_ID;
    this.hostEl.setAttribute('data-ts-help-internal', 'true');
    this.shadow = this.hostEl.attachShadow({ mode: 'open' });

    const style = mk('style', undefined, SHADOW_STYLES);
    this.shadow.appendChild(style);

    this.spotlight = new SpotlightController(this.shadow, {
      autoDiscover: () => this.deps.config.autoDiscover ?? true,
      onStateChange: (state) => {
        this.activeWalkthroughState = state;
        this.updateLauncherLabel();
      },
      onTelemetry: (event, walkthroughId) => {
        this.sendFeedback(event, walkthroughId);
      },
      onRouteChange: () => this.refreshRouteDisplay(),
    });

    const anchorEl = mk(
      'div',
      deps.config.position === 'bottom-left'
        ? 'ts-hub-anchor is-left'
        : 'ts-hub-anchor',
    );

    this.panelEl = mk('section', 'ts-panel');
    this.panelEl.setAttribute('role', 'dialog');
    this.panelEl.setAttribute('aria-label', deps.config.title ?? 'Help & Guide');
    this.panelEl.hidden = true;

    const header = mk('header', 'ts-header');
    const titleWrap = mk('div', 'ts-header-title-wrap');
    const titleEl = mk('h2', 'ts-header-title', deps.config.title ?? 'Help & Guide');
    this.routePillEl = mk('span', 'ts-route-pill', sanitizeRoute());
    titleWrap.append(titleEl, this.routePillEl);

    const closeBtn = mk('button', 'ts-icon-btn');
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', 'Close help');
    closeBtn.innerHTML = ICON_CLOSE;
    closeBtn.addEventListener('click', () => this.close());
    header.append(titleWrap, closeBtn);

    const tabsEl = mk('div', 'ts-tabs');
    tabsEl.setAttribute('role', 'tablist');
    const tabs: Array<[HubTab, string]> = [
      ['guide', 'Guide'],
      ['walkthroughs', 'Walkthroughs'],
      ['report', 'Report'],
    ];
    for (const [id, label] of tabs) {
      const btn = mk('button', 'ts-tab', label);
      btn.type = 'button';
      btn.setAttribute('role', 'tab');
      btn.dataset.tab = id;
      btn.setAttribute('aria-selected', id === this.activeTab ? 'true' : 'false');
      btn.addEventListener('click', () => this.selectTab(id));
      this.tabButtons.set(id, btn);
      tabsEl.appendChild(btn);
    }

    this.bodyEl = mk('div', 'ts-body');
    const footer = mk(
      'footer',
      'ts-footer',
      'Reads visible button labels only — never your inputs or customer data.',
    );

    this.panelEl.append(header, tabsEl, this.bodyEl, footer);

    this.launcherBtn = mk('button', 'ts-launcher');
    this.launcherBtn.type = 'button';
    this.launcherBtn.setAttribute('aria-expanded', 'false');
    this.launcherBtn.addEventListener('click', () =>
      this.isOpen ? this.close() : this.open(),
    );
    this.updateLauncherLabel();

    anchorEl.append(this.panelEl, this.launcherBtn);
    this.shadow.appendChild(anchorEl);
    (document.body ?? document.documentElement).appendChild(this.hostEl);

    this.renderBody();
  }

  getShadowRoot(): ShadowRoot {
    return this.shadow;
  }

  getSpotlight(): SpotlightController {
    return this.spotlight;
  }

  open(tab?: HubTab): void {
    if (tab) {
      this.activeTab = tab;
      this.syncTabSelection();
    }
    this.isOpen = true;
    this.panelEl.hidden = false;
    this.launcherBtn.setAttribute('aria-expanded', 'true');
    this.refreshRouteDisplay();
    this.renderBody();
  }

  close(): void {
    this.isOpen = false;
    this.panelEl.hidden = true;
    this.launcherBtn.setAttribute('aria-expanded', 'false');
  }

  startWalkthrough(walkthrough: Walkthrough): boolean {
    const started = this.spotlight.start(walkthrough);
    if (started) this.close();
    return started;
  }

  refreshWalkthroughs(): void {
    if (this.isOpen && this.activeTab === 'walkthroughs') {
      this.renderBody();
    }
  }

  destroy(): void {
    this.spotlight.destroy();
    this.hostEl.remove();
  }

  private selectTab(tab: HubTab): void {
    this.activeTab = tab;
    this.syncTabSelection();
    this.renderBody();
  }

  private syncTabSelection(): void {
    for (const [id, btn] of this.tabButtons.entries()) {
      btn.setAttribute('aria-selected', id === this.activeTab ? 'true' : 'false');
    }
  }

  private refreshRouteDisplay(): void {
    this.routePillEl.textContent = sanitizeRoute();
  }

  private updateLauncherLabel(): void {
    this.launcherBtn.textContent = '';
    if (this.activeWalkthroughState) {
      const { stepIndex, totalSteps } = this.activeWalkthroughState;
      this.launcherBtn.className = 'ts-launcher is-walkthrough';
      const dot = mk('span', 'ts-launcher-dot');
      dot.setAttribute('aria-hidden', 'true');
      this.launcherBtn.append(
        dot,
        mk('span', undefined, `Help · Walkthrough ${stepIndex + 1}/${totalSteps}`),
      );
    } else {
      this.launcherBtn.className = 'ts-launcher';
      const iconWrap = mk('span');
      iconWrap.innerHTML = ICON_HELP;
      iconWrap.style.display = 'inline-flex';
      this.launcherBtn.append(iconWrap, mk('span', undefined, 'Help'));
    }
  }

  private discoverTargets(): ScreenTarget[] {
    return discoverScreenTargets(document, {
      autoDiscover: this.deps.config.autoDiscover ?? true,
      maxTargets: this.deps.config.maxTargets,
    });
  }

  private buildScreenContext(): ScreenContext {
    const route = sanitizeRoute();
    return {
      screenTitle: sanitizeScreenTitle(document.title),
      route,
      platform: 'web',
      targets: this.discoverTargets(),
      availableWalkthroughs: this.deps.getWalkthroughs().map((w) => ({
        id: w.id,
        title: w.title,
        stepCount: w.steps.length,
      })),
    };
  }

  private async handleAsk(question: string, forceApi = false): Promise<void> {
    const trimmed = question.trim();
    if (!trimmed) return;

    const screenContext = this.buildScreenContext();
    const local = matchQuestion(
      trimmed,
      this.deps.getWalkthroughs(),
      screenContext.targets,
      screenContext.route,
    );

    const localFirst = this.deps.config.localFirst ?? true;

    if (!forceApi && localFirst && local.confidence === 'high' && local.walkthrough) {
      this.lastAnswer = {
        question: trimmed,
        answer: local.answer,
        badgeText: 'Instant · 0 credits',
        badgeVariant: 'emerald',
        walkthrough: local.walkthrough,
        suggestedTargets: local.targets,
        canEscalateToApi: !this.deps.config.offline,
      };
      this.isLoadingAnswer = false;
      this.renderBody();
      return;
    }

    if (this.deps.config.offline) {
      this.lastAnswer = {
        question: trimmed,
        answer: local.answer,
        badgeText: 'Local guide · 0 credits',
        badgeVariant: 'emerald',
        walkthrough: local.synthesizedWalkthrough ?? local.walkthrough,
        suggestedTargets: local.targets,
      };
      this.isLoadingAnswer = false;
      this.renderBody();
      return;
    }

    this.isLoadingAnswer = true;
    this.renderBody();

    const apiResult = await this.deps.client.requestAnswer({
      question: trimmed,
      route: screenContext.route,
      conversationId: this.conversationId,
      locale: this.deps.config.locale,
      screenContext,
    });

    this.isLoadingAnswer = false;

    if (apiResult.ok) {
      const data = apiResult.data;
      if (data.conversationId) this.conversationId = data.conversationId;

      const targetMap = new Map(screenContext.targets.map((t) => [t.id, t]));
      const suggestedTargets = (data.suggestedTargetIds ?? [])
        .map((id) => targetMap.get(id))
        .filter((t): t is ScreenTarget => Boolean(t));

      let resolvedWalkthrough: Walkthrough | undefined;
      if (data.steps && data.steps.length > 0) {
        resolvedWalkthrough = {
          id: data.suggestedWalkthroughId ?? `guide:${Date.now()}`,
          title: data.suggestedWalkthroughTitle ?? 'Guided walkthrough',
          steps: data.steps.map((s) => ({
            targetId: s.targetId,
            title: s.title,
            body: s.body,
          })),
        };
      } else if (data.suggestedWalkthroughId) {
        resolvedWalkthrough = this.deps.findWalkthroughById(
          data.suggestedWalkthroughId,
        );
      } else if (suggestedTargets.length > 0) {
        resolvedWalkthrough = synthesizeWalkthroughFromTargets(
          suggestedTargets,
          trimmed,
        );
      } else {
        resolvedWalkthrough = local.synthesizedWalkthrough ?? local.walkthrough;
      }

      this.lastAnswer = {
        question: trimmed,
        answer: data.answer,
        badgeText: 'Contextual guide',
        badgeVariant: 'neutral',
        walkthrough: resolvedWalkthrough,
        suggestedTargets:
          suggestedTargets.length > 0 ? suggestedTargets : local.targets,
      };
    } else {
      this.lastAnswer = {
        question: trimmed,
        answer: local.answer,
        badgeText: apiResult.offline ? 'Offline guide · Local' : 'Local fallback',
        badgeVariant: 'peach',
        walkthrough: local.synthesizedWalkthrough ?? local.walkthrough,
        suggestedTargets: local.targets,
      };
    }

    this.renderBody();
  }

  private sendFeedback(event: SupportFeedbackEvent, walkthroughId?: string): void {
    void this.deps.client.sendFeedback({
      event,
      walkthroughId,
      route: sanitizeRoute(),
    });
  }

  private renderBody(): void {
    this.bodyEl.textContent = '';
    if (this.activeTab === 'guide') {
      this.renderGuideTab();
    } else if (this.activeTab === 'walkthroughs') {
      this.renderWalkthroughsTab();
    } else {
      this.renderReportTab();
    }
  }

  private renderGuideTab(): void {
    const form = mk('form', 'ts-ask-form');
    const input = mk('input', 'ts-input');
    input.type = 'text';
    input.name = 'question';
    input.placeholder = 'Ask how to do something on this page...';
    input.setAttribute('aria-label', 'Ask a question');
    if (this.lastAnswer && !this.isLoadingAnswer) {
      input.value = this.lastAnswer.question;
    }

    const submitBtn = mk('button', 'ts-btn-primary', 'Ask');
    submitBtn.type = 'submit';
    submitBtn.disabled = this.isLoadingAnswer;

    form.append(input, submitBtn);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      void this.handleAsk(input.value);
    });
    this.bodyEl.appendChild(form);

    if (this.isLoadingAnswer) {
      const loadingCard = mk('div', 'ts-card');
      loadingCard.appendChild(
        mk('p', 'ts-card-desc', 'Looking up the best steps on this page...'),
      );
      this.bodyEl.appendChild(loadingCard);
      return;
    }

    if (this.lastAnswer) {
      this.bodyEl.appendChild(this.buildAnswerCard(this.lastAnswer));
    }

    const prompts: string[] = this.deps
      .getWalkthroughs()
      .slice(0, 2)
      .map((w) => w.title);
    for (const t of this.discoverTargets()) {
      if (prompts.length >= 4) break;
      const q = `How do I use ${t.label}?`;
      if (!prompts.includes(q)) prompts.push(q);
    }

    if (prompts.length > 0) {
      const wrap = mk('div');
      wrap.appendChild(mk('div', 'ts-section-label', 'Quick guides on this screen'));
      const chips = mk('div', 'ts-chips');
      for (const promptText of prompts) {
        const chip = mk('button', 'ts-chip', promptText);
        chip.type = 'button';
        chip.addEventListener('click', () => void this.handleAsk(promptText));
        chips.appendChild(chip);
      }
      wrap.appendChild(chips);
      this.bodyEl.appendChild(wrap);
    }
  }

  private buildAnswerCard(state: AnswerViewState): HTMLElement {
    const card = mk('div', 'ts-card');
    card.dataset.tsAnswerCard = 'true';

    const head = mk('div', 'ts-card-head');
    head.appendChild(
      mk('span', `ts-badge ts-badge-${state.badgeVariant}`, state.badgeText),
    );
    card.append(head, mk('p', 'ts-card-desc', state.answer));

    if (state.walkthrough || state.suggestedTargets.length > 0) {
      const actions = mk('div', 'ts-actions-row');

      if (state.walkthrough) {
        const wt = state.walkthrough;
        const startBtn = mk('button', 'ts-btn-peach');
        startBtn.type = 'button';
        startBtn.dataset.action = 'start-answer-walkthrough';
        const stepCount = wt.steps.length;
        startBtn.innerHTML = `<span>${stepCount === 1 ? 'Show me on page' : `Start spotlight (${stepCount} steps)`}</span>${ICON_ARROW}`;
        startBtn.addEventListener('click', () => this.startWalkthrough(wt));
        actions.appendChild(startBtn);
      }

      for (const target of state.suggestedTargets.slice(0, 2)) {
        if (
          state.walkthrough &&
          state.walkthrough.steps.length === 1 &&
          state.walkthrough.steps[0]?.targetId === target.id
        ) {
          continue;
        }
        const locateBtn = mk('button', 'ts-btn-secondary');
        locateBtn.type = 'button';
        locateBtn.innerHTML = `${ICON_TARGET}<span></span>`;
        const span = locateBtn.querySelector('span');
        if (span) span.textContent = target.label;
        locateBtn.addEventListener('click', () => {
          const single = synthesizeWalkthroughFromTargets([target]);
          if (single) this.startWalkthrough(single);
        });
        actions.appendChild(locateBtn);
      }

      if (state.canEscalateToApi) {
        const moreBtn = mk('button', 'ts-btn-ghost', 'Ask server for more detail');
        moreBtn.type = 'button';
        moreBtn.addEventListener('click', () => void this.handleAsk(state.question, true));
        actions.appendChild(moreBtn);
      }

      card.appendChild(actions);
    }

    const feedbackRow = mk('div', 'ts-feedback-row');
    if (state.feedbackSent) {
      const done = mk('span', 'ts-badge ts-badge-emerald');
      done.innerHTML = `${ICON_CHECK}<span>Thanks for your feedback</span>`;
      feedbackRow.appendChild(done);
    } else {
      const btns = mk('div', 'ts-actions-row');
      const yesBtn = mk('button', 'ts-btn-secondary', 'Yes');
      yesBtn.type = 'button';
      yesBtn.dataset.feedback = 'helpful';
      yesBtn.addEventListener('click', () => {
        state.feedbackSent = 'helpful';
        this.sendFeedback('helpful', state.walkthrough?.id);
        this.renderBody();
      });

      const noBtn = mk('button', 'ts-btn-ghost', 'No');
      noBtn.type = 'button';
      noBtn.dataset.feedback = 'not_helpful';
      noBtn.addEventListener('click', () => {
        state.feedbackSent = 'not_helpful';
        this.sendFeedback('not_helpful', state.walkthrough?.id);
        this.renderBody();
      });

      btns.append(yesBtn, noBtn);
      feedbackRow.append(mk('span', undefined, 'Was this helpful?'), btns);
    }

    card.appendChild(feedbackRow);
    return card;
  }

  private renderWalkthroughsTab(): void {
    const walkthroughs = this.deps.getWalkthroughs();
    if (walkthroughs.length > 0) {
      this.bodyEl.appendChild(
        mk('div', 'ts-section-label', `Guided walkthroughs (${walkthroughs.length})`),
      );
      for (const wt of walkthroughs) {
        const card = mk('div', 'ts-card');
        const head = mk('div', 'ts-card-head');
        head.append(
          mk('h3', 'ts-card-title', wt.title),
          mk(
            'span',
            'ts-badge ts-badge-peach',
            `${wt.steps.length} ${wt.steps.length === 1 ? 'step' : 'steps'}`,
          ),
        );
        card.appendChild(head);
        if (wt.description) {
          card.appendChild(mk('p', 'ts-card-desc', wt.description));
        }
        const startBtn = mk('button', 'ts-btn-primary');
        startBtn.type = 'button';
        startBtn.dataset.walkthroughId = wt.id;
        startBtn.innerHTML = `<span>Start walkthrough</span>${ICON_ARROW}`;
        startBtn.addEventListener('click', () => this.startWalkthrough(wt));
        card.appendChild(startBtn);
        this.bodyEl.appendChild(card);
      }
    }

    const targets = this.discoverTargets();
    this.bodyEl.appendChild(
      mk('div', 'ts-section-label', `Interactive controls on this page (${targets.length})`),
    );

    if (targets.length === 0) {
      this.bodyEl.appendChild(
        mk('div', 'ts-empty', 'No interactive controls were discovered on this screen yet.'),
      );
      return;
    }

    for (const target of targets.slice(0, 12)) {
      const row = mk('div', 'ts-target-row');
      const info = mk('div', 'ts-target-info');
      info.append(
        mk('div', 'ts-target-name', target.label),
        mk(
          'div',
          'ts-target-meta',
          target.section ? `${target.section} · ${target.role}` : target.role,
        ),
      );
      const btn = mk('button', 'ts-btn-secondary');
      btn.type = 'button';
      btn.dataset.targetId = target.id;
      btn.innerHTML = `${ICON_TARGET}<span>Highlight</span>`;
      btn.addEventListener('click', () => {
        const single = synthesizeWalkthroughFromTargets([target]);
        if (single) this.startWalkthrough(single);
      });
      row.append(info, btn);
      this.bodyEl.appendChild(row);
    }
  }

  private renderReportTab(): void {
    if (this.reportStatus) {
      const box = mk(
        'div',
        this.reportStatus.ok
          ? 'ts-status-box ts-status-emerald'
          : 'ts-status-box ts-status-peach',
      );
      const resetBtn = mk('button', 'ts-btn-secondary', 'Send another report');
      resetBtn.type = 'button';
      resetBtn.addEventListener('click', () => {
        this.reportStatus = null;
        this.renderBody();
      });
      box.append(mk('div', undefined, this.reportStatus.message), resetBtn);
      this.bodyEl.appendChild(box);
      return;
    }

    const form = mk('form', 'ts-card');
    const mkField = <T extends HTMLInputElement | HTMLTextAreaElement>(
      label: string,
      input: T,
      name: string,
      placeholder: string,
      required = false,
    ): [HTMLLabelElement, T] => {
      input.name = name;
      input.placeholder = placeholder;
      input.required = required;
      const wrap = mk('label', 'ts-field');
      wrap.append(mk('span', 'ts-label', label), input);
      return [wrap, input];
    };

    const [summaryField, summaryInput] = mkField(
      'Summary',
      Object.assign(mk('input', 'ts-input'), { type: 'text' }),
      'summary',
      'Short title of the issue',
      true,
    );
    const [detailsField, detailsInput] = mkField(
      'Details',
      mk('textarea', 'ts-textarea'),
      'details',
      'What were you trying to do, and what happened?',
      true,
    );
    const [emailField, emailInput] = mkField(
      'Email (optional)',
      Object.assign(mk('input', 'ts-input'), { type: 'email' }),
      'email',
      'you@company.com',
    );

    const routeNote = mk('div', 'ts-target-meta', `Current page: ${sanitizeRoute()}`);
    const submitBtn = mk('button', 'ts-btn-primary', 'Send report');
    submitBtn.type = 'submit';

    form.append(summaryField, detailsField, emailField, routeNote, submitBtn);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const summary = summaryInput.value.trim();
      const details = detailsInput.value.trim();
      const email = emailInput.value.trim() || undefined;
      if (!summary || !details) return;

      submitBtn.disabled = true;
      submitBtn.textContent = 'Sending...';

      const res = await this.deps.client.submitReport({
        summary,
        details,
        route: sanitizeRoute(),
        email,
      });

      this.reportStatus = {
        ok: res.ok,
        offline: res.offline,
        message:
          res.message ??
          (res.ok ? 'Report sent — thank you.' : 'Unable to send report.'),
      };
      this.renderBody();
    });

    this.bodyEl.appendChild(form);
  }
}
