import type {
  LocalMatchResult,
  ScreenTarget,
  Walkthrough,
  WalkthroughStep,
} from './types';

const STOP_WORDS = new Set([
  'a',
  'an',
  'and',
  'are',
  'as',
  'at',
  'be',
  'by',
  'can',
  'could',
  'do',
  'does',
  'find',
  'for',
  'from',
  'get',
  'help',
  'here',
  'how',
  'i',
  'in',
  'into',
  'is',
  'it',
  'me',
  'my',
  'need',
  'of',
  'on',
  'or',
  'page',
  'please',
  'screen',
  'should',
  'show',
  'that',
  'the',
  'this',
  'to',
  'want',
  'we',
  'what',
  'where',
  'with',
  'would',
  'you',
]);

const QUERY_SYNONYMS: Record<string, string[]> = {
  add: ['create', 'new'],
  create: ['add', 'new'],
  new: ['add', 'create'],
  client: ['customer'],
  customer: ['client'],
  download: ['export'],
  export: ['download', 'csv'],
  csv: ['export'],
  config: ['setting'],
  preference: ['setting'],
  setting: ['config', 'preference'],
  remove: ['delete'],
  delete: ['remove'],
  edit: ['update'],
  update: ['edit'],
  invite: ['member', 'team'],
  bill: ['invoice'],
  invoice: ['bill'],
};

const BM25_K1 = 1.5;
const BM25_B = 0.75;

function stemToken(token: string): string {
  if (token.length <= 3) return token;
  if (token.endsWith('ies') && token.length > 4) {
    return `${token.slice(0, -3)}y`;
  }
  if (token.endsWith('ing') && token.length > 5) {
    return token.slice(0, -3);
  }
  if (token.endsWith('ed') && token.length > 4) {
    return token.slice(0, -2);
  }
  if (token.endsWith('es') && token.length > 4 && /(?:sh|ch|x|z|s)es$/.test(token)) {
    return token.slice(0, -2);
  }
  if (token.endsWith('s') && !token.endsWith('ss') && token.length > 3) {
    return token.slice(0, -1);
  }
  return token;
}

export function tokenize(text: string): string[] {
  const raw = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  if (!raw) return [];

  const tokens: string[] = [];
  for (const part of raw.split(' ')) {
    if (!part || STOP_WORDS.has(part)) continue;
    const stemmed = stemToken(part);
    if (stemmed && !STOP_WORDS.has(stemmed)) {
      tokens.push(stemmed);
    }
  }
  return tokens;
}

function expandQueryTokens(tokens: string[]): Array<{ term: string; weight: number }> {
  const expanded = new Map<string, number>();
  for (const token of tokens) {
    expanded.set(token, 1);
    const syns = QUERY_SYNONYMS[token];
    if (syns) {
      for (const syn of syns) {
        if (!expanded.has(syn)) {
          expanded.set(syn, 0.55);
        }
      }
    }
  }
  return Array.from(expanded.entries()).map(([term, weight]) => ({
    term,
    weight,
  }));
}

interface IndexedDoc<T> {
  item: T;
  tf: Map<string, number>;
  length: number;
}

function buildIndex<T>(
  items: T[],
  extractTokens: (item: T) => string[],
): { docs: IndexedDoc<T>[]; df: Map<string, number>; avgdl: number } {
  const docs: IndexedDoc<T>[] = [];
  const df = new Map<string, number>();
  let totalLength = 0;

  for (const item of items) {
    const tokens = extractTokens(item);
    const tf = new Map<string, number>();
    for (const token of tokens) {
      tf.set(token, (tf.get(token) ?? 0) + 1);
    }
    for (const uniqueTerm of tf.keys()) {
      df.set(uniqueTerm, (df.get(uniqueTerm) ?? 0) + 1);
    }
    totalLength += tokens.length;
    docs.push({ item, tf, length: tokens.length });
  }

  const avgdl = docs.length > 0 ? totalLength / docs.length : 1;
  return { docs, df, avgdl: avgdl || 1 };
}

function scoreBm25<T>(
  queryTokens: string[],
  items: T[],
  extractTokens: (item: T) => string[],
): Array<{ item: T; score: number; coverage: number }> {
  if (queryTokens.length === 0 || items.length === 0) return [];

  const { docs, df, avgdl } = buildIndex(items, extractTokens);
  const N = docs.length;
  const expanded = expandQueryTokens(queryTokens);
  const uniquePrimary = new Set(queryTokens);

  const scored: Array<{ item: T; score: number; coverage: number }> = [];

  for (const doc of docs) {
    if (doc.length === 0) continue;
    let score = 0;
    let primaryHits = 0;
    const hitPrimary = new Set<string>();

    for (const { term, weight } of expanded) {
      const freq = doc.tf.get(term) ?? 0;
      if (freq === 0) continue;

      const docFreq = df.get(term) ?? 0;
      // Positive Robertson-Sparck Jones IDF safe for small corpora
      const idf = Math.log(1 + (N - docFreq + 0.5) / (docFreq + 0.5));
      const denom = freq + BM25_K1 * (1 - BM25_B + (BM25_B * doc.length) / avgdl);
      score += weight * idf * ((freq * (BM25_K1 + 1)) / denom);

      if (uniquePrimary.has(term)) {
        hitPrimary.add(term);
      } else {
        // Count synonym hits toward coverage
        for (const primary of uniquePrimary) {
          if (QUERY_SYNONYMS[primary]?.includes(term)) {
            hitPrimary.add(primary);
          }
        }
      }
    }

    primaryHits = hitPrimary.size;
    if (score > 0) {
      scored.push({
        item: doc.item,
        score,
        coverage: uniquePrimary.size > 0 ? primaryHits / uniquePrimary.size : 0,
      });
    }
  }

  scored.sort((a, b) => b.score - a.score || b.coverage - a.coverage);
  return scored;
}

function matchesRoute(routes: string[] | undefined, currentRoute: string): boolean {
  if (!routes || routes.length === 0) return false;
  return routes.some((pattern) => {
    if (pattern === '*' || pattern === currentRoute) return true;
    if (pattern.endsWith('*')) {
      return currentRoute.startsWith(pattern.slice(0, -1));
    }
    return currentRoute.startsWith(`${pattern}/`);
  });
}

export function synthesizeWalkthroughFromTargets(
  targets: ScreenTarget[],
  question?: string,
): Walkthrough | undefined {
  if (targets.length === 0) return undefined;

  const first = targets[0];
  if (!first) return undefined;

  const steps: WalkthroughStep[] = targets.map((target, index) => {
    const location = target.section ? ` in ${target.section}` : '';
    const actionVerb = target.role === 'link' ? 'Open' : 'Click';
    const body =
      index === 0 && targets.length > 1
        ? `Start here — ${actionVerb.toLowerCase()} "${target.label}"${location}.`
        : `${actionVerb} "${target.label}"${location} to continue.`;
    return {
      targetId: target.id,
      title: target.label,
      body,
    };
  });

  const title =
    targets.length === 1
      ? first.label
      : question
        ? `Guide: ${first.label}`
        : 'Guided steps on this page';

  return {
    id: `dynamic:${first.id}`,
    title,
    description: `Generated directly from controls visible on this screen.`,
    steps,
  };
}

export function matchQuestion(
  question: string,
  walkthroughs: Walkthrough[],
  targets: ScreenTarget[],
  route = '/',
): LocalMatchResult {
  const queryTokens = tokenize(question);

  // 1. Score registered walkthroughs with BM25
  const walkthroughScores = scoreBm25(queryTokens, walkthroughs, (w) => {
    const titleTokens = tokenize(w.title);
    const keywordTokens = (w.keywords ?? []).flatMap((k) => tokenize(k));
    const descTokens = w.description ? tokenize(w.description) : [];
    const stepTokens = w.steps.flatMap((s) =>
      tokenize(`${s.title} ${s.body} ${s.targetId}`),
    );
    return [
      ...titleTokens,
      ...titleTokens,
      ...keywordTokens,
      ...keywordTokens,
      ...descTokens,
      ...stepTokens,
    ];
  }).map((entry) => ({
    ...entry,
    score: matchesRoute(entry.item.routes, route)
      ? entry.score * 1.25
      : entry.score,
  }));

  walkthroughScores.sort((a, b) => b.score - a.score || b.coverage - a.coverage);

  // 2. Score discovered screen targets with BM25
  const targetScores = scoreBm25(queryTokens, targets, (t) => {
    const labelTokens = tokenize(t.label);
    const idTokens = tokenize(t.id.replace(/^auto:/, ''));
    const sectionTokens = t.section ? tokenize(t.section) : [];
    return [...labelTokens, ...labelTokens, ...idTokens, ...sectionTokens];
  });

  const bestWalkthrough = walkthroughScores[0];
  const bestTarget = targetScores[0];

  const matchedTargets: ScreenTarget[] = bestTarget
    ? targetScores
        .filter((entry) => entry.score >= Math.max(0.35, bestTarget.score * 0.55))
        .slice(0, 3)
        .map((entry) => entry.item)
    : [];

  const synthesizedWalkthrough = synthesizeWalkthroughFromTargets(
    matchedTargets,
    question,
  );

  // Determine confidence & concise answer
  const walkthroughHigh =
    bestWalkthrough !== undefined &&
    ((bestWalkthrough.coverage >= 0.5 && bestWalkthrough.score >= 0.75) ||
      (bestWalkthrough.coverage >= 0.34 && bestWalkthrough.score >= 1.6));

  if (walkthroughHigh && bestWalkthrough) {
    const w = bestWalkthrough.item;
    const stepCount = w.steps.length;
    const stepSummary = w.steps
      .slice(0, 3)
      .map((s, idx) => `${idx + 1}. ${s.title}`)
      .join(' ');
    return {
      confidence: 'high',
      walkthrough: w,
      walkthroughScore: bestWalkthrough.score,
      targets: matchedTargets,
      targetScore: bestTarget?.score ?? 0,
      synthesizedWalkthrough,
      answer: `${w.title} (${stepCount} ${stepCount === 1 ? 'step' : 'steps'}): ${w.description ? `${w.description} ` : ''}${stepSummary}`,
    };
  }

  const targetMatched =
    bestTarget !== undefined &&
    matchedTargets.length > 0 &&
    (bestTarget.coverage >= 0.45 || bestTarget.score >= 0.7);

  if (targetMatched && matchedTargets[0]) {
    const primary = matchedTargets[0];
    const location = primary.section ? ` in ${primary.section}` : '';
    const extra =
      matchedTargets.length > 1
        ? ` Related controls: ${matchedTargets
            .slice(1)
            .map((t) => `"${t.label}"`)
            .join(', ')}.`
        : '';
    return {
      confidence: 'medium',
      walkthrough: bestWalkthrough?.item,
      walkthroughScore: bestWalkthrough?.score ?? 0,
      targets: matchedTargets,
      targetScore: bestTarget.score,
      synthesizedWalkthrough,
      answer: `Use "${primary.label}"${location} on this page.${extra}`,
    };
  }

  if (bestWalkthrough && bestWalkthrough.score >= 0.45) {
    return {
      confidence: 'medium',
      walkthrough: bestWalkthrough.item,
      walkthroughScore: bestWalkthrough.score,
      targets: matchedTargets,
      targetScore: bestTarget?.score ?? 0,
      synthesizedWalkthrough,
      answer: `The closest walkthrough is "${bestWalkthrough.item.title}" (${bestWalkthrough.item.steps.length} steps).`,
    };
  }

  const availableLabels = targets
    .slice(0, 3)
    .map((t) => `"${t.label}"`)
    .join(', ');
  return {
    confidence: 'none',
    walkthroughScore: 0,
    targets: [],
    targetScore: 0,
    answer: availableLabels
      ? `No exact walkthrough matched on this page. Visible actions include ${availableLabels} — or switch to Walkthroughs to browse guides.`
      : 'No matching guide was found on this page. Try browsing Walkthroughs or send a quick report.',
  };
}
