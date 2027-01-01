export type HelpSdkPosition = 'bottom-right' | 'bottom-left';

export type CoachCardPlacement = 'auto' | 'top' | 'bottom' | 'left' | 'right';

export type HubTab = 'guide' | 'walkthroughs' | 'report';

export type SupportFeedbackEvent =
  | 'helpful'
  | 'not_helpful'
  | 'walkthrough_started'
  | 'walkthrough_completed'
  | 'walkthrough_skipped';

export interface ScreenTarget {
  id: string;
  label: string;
  role: string;
  section?: string;
}

export interface DiscoveredTarget extends ScreenTarget {
  source: 'explicit' | 'auto';
  element: Element;
}

export interface WalkthroughStep {
  targetId: string;
  title: string;
  body: string;
  placement?: CoachCardPlacement;
  route?: string;
}

export interface Walkthrough {
  id: string;
  title: string;
  description?: string;
  keywords?: string[];
  routes?: string[];
  steps: WalkthroughStep[];
}

export interface HelpSdkConfig {
  siteKey: string;
  baseUrl?: string;
  autoDiscover?: boolean;
  locale?: string;
  position?: HelpSdkPosition;
  title?: string;
  offline?: boolean;
  localFirst?: boolean;
  maxTargets?: number;
  walkthroughs?: Walkthrough[];
  fetch?: typeof globalThis.fetch;
}

export interface ScreenContext {
  screenTitle: string;
  route: string;
  platform: 'web';
  targets: ScreenTarget[];
  availableWalkthroughs: Array<{
    id: string;
    title: string;
    stepCount: number;
  }>;
}

export interface SupportAnswerRequest {
  key: string;
  question: string;
  route: string;
  conversationId?: string;
  locale?: string;
  screenContext: ScreenContext;
}

export interface SupportAnswerStep {
  targetId: string;
  title: string;
  body: string;
}

export interface SupportAnswerResponse {
  answer: string;
  conversationId?: string;
  suggestedWalkthroughId?: string;
  suggestedWalkthroughTitle?: string;
  suggestedTargetIds?: string[];
  steps?: SupportAnswerStep[];
}

export interface SupportReportRequest {
  key: string;
  summary: string;
  details: string;
  route: string;
  email?: string;
}

export interface SupportReportResponse {
  ok: boolean;
  offline?: boolean;
  message?: string;
}

export interface SupportFeedbackRequest {
  key: string;
  event: SupportFeedbackEvent;
  walkthroughId?: string;
  route: string;
}

export interface ActiveWalkthroughState {
  walkthroughId: string;
  title: string;
  stepIndex: number;
  totalSteps: number;
  step: WalkthroughStep;
}

export interface LocalMatchResult {
  confidence: 'high' | 'medium' | 'none';
  walkthrough?: Walkthrough;
  walkthroughScore: number;
  targets: ScreenTarget[];
  targetScore: number;
  synthesizedWalkthrough?: Walkthrough;
  answer: string;
}

export interface HighlightTargetOptions {
  title?: string;
  body?: string;
  placement?: CoachCardPlacement;
}

export interface TraceSourceHelpApi {
  init(config: HelpSdkConfig): void;
  open(tab?: HubTab): void;
  close(): void;
  startWalkthrough(walkthroughOrId: string | Walkthrough): boolean;
  highlightTarget(targetId: string, options?: HighlightTargetOptions): boolean;
  registerWalkthroughs(walkthroughs: Walkthrough[]): void;
  discoverTargets(root?: ParentNode): ScreenTarget[];
  destroy(): void;
}
