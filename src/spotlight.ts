import { resolveTargetElement } from './discovery';
import type {
  ActiveWalkthroughState,
  CoachCardPlacement,
  Walkthrough,
  WalkthroughStep,
} from './types';

export interface RectLike {
  left: number;
  top: number;
  width: number;
  height: number;
  right?: number;
  bottom?: number;
}

export interface ComputedCardPosition {
  left: number;
  top: number;
  placement: 'top' | 'bottom' | 'left' | 'right' | 'center';
}

export interface SpotlightCallbacks {
  autoDiscover: () => boolean;
  onStateChange: (state: ActiveWalkthroughState | null) => void;
  onTelemetry: (
    event: 'walkthrough_started' | 'walkthrough_completed' | 'walkthrough_skipped',
    walkthroughId: string,
  ) => void;
  onRouteChange?: () => void;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const DEFAULT_PADDING = 8;
const DEFAULT_RADIUS = 10;
const CARD_GAP = 14;
const VIEWPORT_MARGIN = 16;

function mkEl<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cls?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

function clamp(value: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.min(Math.max(value, min), max);
}

/**
 * Builds an SVG evenodd cutout path covering the full viewport with a smooth
 * rounded hole around the target rect (expanded by `padding` px).
 */
export function buildCutoutPath(
  viewportWidth: number,
  viewportHeight: number,
  rect: RectLike | null,
  padding = DEFAULT_PADDING,
  radius = DEFAULT_RADIUS,
): string {
  const vw = Math.max(0, Math.round(viewportWidth));
  const vh = Math.max(0, Math.round(viewportHeight));
  const outer = `M0 0 H${vw} V${vh} H0 Z`;

  if (!rect || (rect.width <= 0 && rect.height <= 0)) {
    return outer;
  }

  const x1 = clamp(Math.round(rect.left - padding), 0, vw);
  const y1 = clamp(Math.round(rect.top - padding), 0, vh);
  const x2 = clamp(Math.round(rect.left + rect.width + padding), 0, vw);
  const y2 = clamp(Math.round(rect.top + rect.height + padding), 0, vh);
  const w = x2 - x1;
  const h = y2 - y1;

  if (w <= 0 || h <= 0) {
    return outer;
  }

  const r = Math.min(radius, Math.floor(w / 2), Math.floor(h / 2));
  const hole = [
    `M${x1 + r} ${y1}`,
    `H${x2 - r}`,
    `A${r} ${r} 0 0 1 ${x2} ${y1 + r}`,
    `V${y2 - r}`,
    `A${r} ${r} 0 0 1 ${x2 - r} ${y2}`,
    `H${x1 + r}`,
    `A${r} ${r} 0 0 1 ${x1} ${y2 - r}`,
    `V${y1 + r}`,
    `A${r} ${r} 0 0 1 ${x1 + r} ${y1}`,
    'Z',
  ].join(' ');

  return `${outer} ${hole}`;
}

/**
 * Automatically chooses top/bottom/left/right placement for the HI3 Coach Card
 * so it stays cleanly inside the viewport without overlapping the spotlight ring.
 */
export function computeCoachCardPosition(
  targetRect: RectLike | null,
  cardSize: { width: number; height: number },
  viewport: { width: number; height: number },
  preferred: CoachCardPlacement = 'auto',
  padding = DEFAULT_PADDING,
  gap = CARD_GAP,
  margin = VIEWPORT_MARGIN,
): ComputedCardPosition {
  const vw = Math.max(viewport.width, cardSize.width + margin * 2);
  const vh = Math.max(viewport.height, cardSize.height + margin * 2);

  if (!targetRect || (targetRect.width <= 0 && targetRect.height <= 0)) {
    return {
      left: Math.round((vw - cardSize.width) / 2),
      top: Math.round((vh - cardSize.height) / 2),
      placement: 'center',
    };
  }

  const boxLeft = targetRect.left - padding;
  const boxTop = targetRect.top - padding;
  const boxRight = targetRect.left + targetRect.width + padding;
  const boxBottom = targetRect.top + targetRect.height + padding;
  const boxCenterX = (boxLeft + boxRight) / 2;
  const boxCenterY = (boxTop + boxBottom) / 2;

  const defaultOrder: Array<'bottom' | 'top' | 'right' | 'left'> = [
    'bottom',
    'top',
    'right',
    'left',
  ];
  const order: Array<'bottom' | 'top' | 'right' | 'left'> =
    preferred && preferred !== 'auto'
      ? [preferred, ...defaultOrder.filter((p) => p !== preferred)]
      : defaultOrder;

  const evaluate = (side: 'bottom' | 'top' | 'right' | 'left') => {
    const isVert = side === 'bottom' || side === 'top';
    const left = isVert
      ? clamp(boxCenterX - cardSize.width / 2, margin, vw - cardSize.width - margin)
      : side === 'right'
        ? boxRight + gap
        : boxLeft - gap - cardSize.width;
    const top = isVert
      ? side === 'bottom'
        ? boxBottom + gap
        : boxTop - gap - cardSize.height
      : clamp(boxCenterY - cardSize.height / 2, margin, vh - cardSize.height - margin);
    const fits =
      side === 'bottom'
        ? top + cardSize.height <= vh - margin
        : side === 'top'
          ? top >= margin
          : side === 'right'
            ? left + cardSize.width <= vw - margin
            : left >= margin;
    const space =
      side === 'bottom'
        ? vh - margin - top
        : side === 'top'
          ? boxTop - gap - margin
          : side === 'right'
            ? vw - margin - left
            : boxLeft - gap - margin;
    return { side, left, top, fits, space };
  };

  const candidates = order.map(evaluate);
  const firstFit = candidates.find((c) => c.fits);
  if (firstFit) {
    return {
      left: Math.round(firstFit.left),
      top: Math.round(firstFit.top),
      placement: firstFit.side,
    };
  }

  // Fallback: pick side with most available space and clamp inside viewport
  candidates.sort((a, b) => b.space - a.space);
  const best = candidates[0]!;
  return {
    left: Math.round(clamp(best.left, margin, vw - cardSize.width - margin)),
    top: Math.round(clamp(best.top, margin, vh - cardSize.height - margin)),
    placement: best.side,
  };
}

export class SpotlightController {
  private readonly callbacks: SpotlightCallbacks;
  private readonly rootEl: HTMLDivElement;
  private readonly svgEl: SVGSVGElement;
  private readonly pathEl: SVGPathElement;
  private readonly ringEl: HTMLDivElement;
  private readonly cardEl: HTMLDivElement;
  private readonly stepBadgeEl: HTMLSpanElement;
  private readonly dotsEl: HTMLDivElement;
  private readonly titleEl: HTMLHeadingElement;
  private readonly bodyEl: HTMLParagraphElement;
  private readonly missingEl: HTMLParagraphElement;
  private readonly backBtn: HTMLButtonElement;
  private readonly skipBtn: HTMLButtonElement;
  private readonly nextBtn: HTMLButtonElement;
  private readonly closeBtn: HTMLButtonElement;

  private activeWalkthrough: Walkthrough | null = null;
  private stepIndex = 0;
  private rafId: number | null = null;
  private settleTimer: ReturnType<typeof setTimeout> | null = null;
  private mutationObserver: MutationObserver | null = null;
  private origPushState: History['pushState'] | null = null;
  private origReplaceState: History['replaceState'] | null = null;
  private listenersAttached = false;

  constructor(shadowRoot: ShadowRoot, callbacks: SpotlightCallbacks) {
    this.callbacks = callbacks;

    this.rootEl = mkEl('div', 'ts-spotlight-root');
    this.rootEl.hidden = true;

    this.svgEl = document.createElementNS(SVG_NS, 'svg');
    this.svgEl.setAttribute('class', 'ts-spotlight-scrim');
    this.svgEl.setAttribute('aria-hidden', 'true');

    this.pathEl = document.createElementNS(SVG_NS, 'path');
    this.pathEl.setAttribute('class', 'ts-spotlight-path');
    this.pathEl.setAttribute('fill', '#111111');
    this.pathEl.setAttribute('fill-opacity', '0.28');
    this.pathEl.setAttribute('fill-rule', 'evenodd');
    this.svgEl.appendChild(this.pathEl);

    this.ringEl = mkEl('div', 'ts-spotlight-ring');
    this.ringEl.setAttribute('aria-hidden', 'true');
    this.ringEl.hidden = true;

    this.cardEl = mkEl('div', 'ts-coach-card');
    this.cardEl.setAttribute('role', 'dialog');
    this.cardEl.setAttribute('aria-live', 'polite');

    const header = mkEl('div', 'ts-coach-head');
    const meta = mkEl('div', 'ts-coach-meta');

    this.stepBadgeEl = mkEl('span', 'ts-coach-step');
    this.dotsEl = mkEl('div', 'ts-coach-dots');
    this.dotsEl.setAttribute('aria-hidden', 'true');
    meta.append(this.stepBadgeEl, this.dotsEl);

    this.closeBtn = mkEl('button', 'ts-icon-btn');
    this.closeBtn.type = 'button';
    this.closeBtn.setAttribute('aria-label', 'Skip guide');
    this.closeBtn.innerHTML =
      '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';
    this.closeBtn.addEventListener('click', () => this.skip());
    header.append(meta, this.closeBtn);

    this.titleEl = mkEl('h3', 'ts-coach-title');
    this.bodyEl = mkEl('p', 'ts-coach-body');
    this.missingEl = mkEl('p', 'ts-coach-missing');
    this.missingEl.hidden = true;

    const footer = mkEl('div', 'ts-coach-foot');
    this.skipBtn = mkEl('button', 'ts-btn-ghost', 'Skip guide');
    this.skipBtn.type = 'button';
    this.skipBtn.dataset.action = 'skip';
    this.skipBtn.addEventListener('click', () => this.skip());

    const nav = mkEl('div', 'ts-coach-nav');
    this.backBtn = mkEl('button', 'ts-btn-secondary', 'Back');
    this.backBtn.type = 'button';
    this.backBtn.dataset.action = 'back';
    this.backBtn.addEventListener('click', () => this.prev());

    this.nextBtn = mkEl('button', 'ts-btn-primary', 'Next step');
    this.nextBtn.type = 'button';
    this.nextBtn.dataset.action = 'next';
    this.nextBtn.addEventListener('click', () => this.next());

    nav.append(this.backBtn, this.nextBtn);
    footer.append(this.skipBtn, nav);

    this.cardEl.append(header, this.titleEl, this.bodyEl, this.missingEl, footer);
    this.rootEl.append(this.svgEl, this.ringEl, this.cardEl);
    shadowRoot.appendChild(this.rootEl);
  }

  getState(): ActiveWalkthroughState | null {
    if (!this.activeWalkthrough) return null;
    const step = this.activeWalkthrough.steps[this.stepIndex];
    if (!step) return null;
    return {
      walkthroughId: this.activeWalkthrough.id,
      title: this.activeWalkthrough.title,
      stepIndex: this.stepIndex,
      totalSteps: this.activeWalkthrough.steps.length,
      step,
    };
  }

  start(walkthrough: Walkthrough): boolean {
    if (!walkthrough.steps || walkthrough.steps.length === 0) {
      return false;
    }

    this.activeWalkthrough = walkthrough;
    this.stepIndex = 0;
    this.rootEl.hidden = false;
    this.attachObservers();
    this.callbacks.onTelemetry('walkthrough_started', walkthrough.id);
    this.renderStep(true);
    return true;
  }

  next(): void {
    if (!this.activeWalkthrough) return;
    if (this.stepIndex + 1 >= this.activeWalkthrough.steps.length) {
      const id = this.activeWalkthrough.id;
      this.stopSilent();
      this.callbacks.onTelemetry('walkthrough_completed', id);
      return;
    }
    this.stepIndex += 1;
    this.renderStep(true);
  }

  prev(): void {
    if (!this.activeWalkthrough || this.stepIndex <= 0) return;
    this.stepIndex -= 1;
    this.renderStep(true);
  }

  skip(): void {
    if (!this.activeWalkthrough) return;
    const id = this.activeWalkthrough.id;
    this.stopSilent();
    this.callbacks.onTelemetry('walkthrough_skipped', id);
  }

  reposition(): void {
    if (!this.activeWalkthrough) return;
    const step = this.activeWalkthrough.steps[this.stepIndex];
    if (!step) return;
    this.positionForStep(step);
  }

  destroy(): void {
    this.stopSilent();
    this.rootEl.remove();
  }

  private stopSilent(): void {
    this.activeWalkthrough = null;
    this.stepIndex = 0;
    this.rootEl.hidden = true;
    this.ringEl.hidden = true;
    this.detachObservers();
    if (this.rafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.settleTimer !== null) {
      clearTimeout(this.settleTimer);
      this.settleTimer = null;
    }
    this.callbacks.onStateChange(null);
  }

  private renderStep(scrollTarget: boolean): void {
    if (!this.activeWalkthrough) return;
    const total = this.activeWalkthrough.steps.length;
    const step = this.activeWalkthrough.steps[this.stepIndex];
    if (!step) return;

    const stepNum = this.stepIndex + 1;
    this.stepBadgeEl.textContent = `Step ${stepNum} of ${total}`;
    this.titleEl.textContent = step.title;
    this.bodyEl.textContent = step.body;

    // Render progress dots
    this.dotsEl.textContent = '';
    for (let i = 0; i < total; i += 1) {
      const dot = document.createElement('span');
      dot.className =
        i === this.stepIndex
          ? 'ts-coach-dot is-active'
          : i < this.stepIndex
            ? 'ts-coach-dot is-done'
            : 'ts-coach-dot';
      this.dotsEl.appendChild(dot);
    }

    const isFirst = this.stepIndex === 0;
    const isLast = stepNum === total;
    this.backBtn.hidden = isFirst;
    this.backBtn.disabled = isFirst;
    this.nextBtn.textContent = isLast ? 'Done' : 'Next step';
    this.nextBtn.className = isLast
      ? 'ts-btn-primary is-complete'
      : 'ts-btn-primary';

    if (scrollTarget) {
      const targetEl = resolveTargetElement(
        step.targetId,
        document,
        this.callbacks.autoDiscover(),
      );
      if (targetEl && typeof targetEl.scrollIntoView === 'function') {
        try {
          targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        } catch {
          targetEl.scrollIntoView();
        }
      }
    }

    this.positionForStep(step);

    if (scrollTarget) {
      if (this.settleTimer !== null) clearTimeout(this.settleTimer);
      this.settleTimer = setTimeout(() => {
        this.reposition();
      }, 240);
    }

    this.callbacks.onStateChange(this.getState());
  }

  private positionForStep(step: WalkthroughStep): void {
    const vw =
      (typeof window !== 'undefined' && window.innerWidth) ||
      document.documentElement?.clientWidth ||
      1024;
    const vh =
      (typeof window !== 'undefined' && window.innerHeight) ||
      document.documentElement?.clientHeight ||
      768;

    this.svgEl.setAttribute('viewBox', `0 0 ${vw} ${vh}`);

    const targetEl = resolveTargetElement(
      step.targetId,
      document,
      this.callbacks.autoDiscover(),
    );

    let targetRect: RectLike | null = null;
    if (targetEl && typeof targetEl.getBoundingClientRect === 'function') {
      const rect = targetEl.getBoundingClientRect();
      if (rect.width > 0 || rect.height > 0) {
        targetRect = {
          left: rect.left,
          top: rect.top,
          width: rect.width,
          height: rect.height,
        };
      }
    }

    if (!targetEl) {
      this.missingEl.textContent = step.route
        ? `Navigate to ${step.route} to highlight this control.`
        : 'This control is not currently visible on the screen.';
      this.missingEl.hidden = false;
    } else {
      this.missingEl.hidden = true;
    }

    const cutoutPath = buildCutoutPath(vw, vh, targetRect, DEFAULT_PADDING, DEFAULT_RADIUS);
    this.pathEl.setAttribute('d', cutoutPath);

    if (targetRect) {
      this.ringEl.hidden = false;
      this.ringEl.style.left = `${Math.round(targetRect.left - DEFAULT_PADDING)}px`;
      this.ringEl.style.top = `${Math.round(targetRect.top - DEFAULT_PADDING)}px`;
      this.ringEl.style.width = `${Math.round(targetRect.width + DEFAULT_PADDING * 2)}px`;
      this.ringEl.style.height = `${Math.round(targetRect.height + DEFAULT_PADDING * 2)}px`;
    } else {
      this.ringEl.hidden = true;
    }

    const cardRect = this.cardEl.getBoundingClientRect();
    const cardSize = {
      width: cardRect.width > 0 ? cardRect.width : 316,
      height: cardRect.height > 0 ? cardRect.height : 172,
    };

    const pos = computeCoachCardPosition(
      targetRect,
      cardSize,
      { width: vw, height: vh },
      step.placement ?? 'auto',
    );
    this.cardEl.style.left = `${pos.left}px`;
    this.cardEl.style.top = `${pos.top}px`;
    this.cardEl.dataset.placement = pos.placement;
  }

  private readonly handleScheduleReposition = (): void => {
    if (!this.activeWalkthrough) return;
    if (typeof requestAnimationFrame === 'function') {
      if (this.rafId !== null) return;
      this.rafId = requestAnimationFrame(() => {
        this.rafId = null;
        this.reposition();
      });
    } else {
      this.reposition();
    }
  };

  private readonly handleRouteEvent = (): void => {
    this.callbacks.onRouteChange?.();
    this.handleScheduleReposition();
  };

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (!this.activeWalkthrough) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      this.skip();
      return;
    }
    const target = event.target as HTMLElement | null;
    const tag = target?.tagName?.toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    if (event.key === 'ArrowRight') {
      this.next();
    } else if (event.key === 'ArrowLeft') {
      this.prev();
    }
  };

  private attachObservers(): void {
    if (this.listenersAttached || typeof window === 'undefined') return;
    this.listenersAttached = true;

    window.addEventListener('scroll', this.handleScheduleReposition, true);
    window.addEventListener('resize', this.handleScheduleReposition);
    window.addEventListener('popstate', this.handleRouteEvent);
    window.addEventListener('hashchange', this.handleRouteEvent);
    window.addEventListener('keydown', this.handleKeyDown);

    if (typeof MutationObserver !== 'undefined' && document.body) {
      this.mutationObserver = new MutationObserver(() => {
        this.handleScheduleReposition();
      });
      this.mutationObserver.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['class', 'style', 'hidden', 'data-ts-help'],
      });
    }

    if (typeof history !== 'undefined') {
      this.origPushState = history.pushState.bind(history);
      this.origReplaceState = history.replaceState.bind(history);
      const notify = this.handleRouteEvent;
      const origPush = this.origPushState;
      const origReplace = this.origReplaceState;

      history.pushState = function patchedPushState(...args) {
        const res = origPush(...args);
        notify();
        return res;
      };
      history.replaceState = function patchedReplaceState(...args) {
        const res = origReplace(...args);
        notify();
        return res;
      };
    }
  }

  private detachObservers(): void {
    if (!this.listenersAttached || typeof window === 'undefined') return;
    this.listenersAttached = false;

    window.removeEventListener('scroll', this.handleScheduleReposition, true);
    window.removeEventListener('resize', this.handleScheduleReposition);
    window.removeEventListener('popstate', this.handleRouteEvent);
    window.removeEventListener('hashchange', this.handleRouteEvent);
    window.removeEventListener('keydown', this.handleKeyDown);

    if (this.mutationObserver) {
      this.mutationObserver.disconnect();
      this.mutationObserver = null;
    }

    if (typeof history !== 'undefined') {
      if (this.origPushState) {
        history.pushState = this.origPushState;
        this.origPushState = null;
      }
      if (this.origReplaceState) {
        history.replaceState = this.origReplaceState;
        this.origReplaceState = null;
      }
    }
  }
}
