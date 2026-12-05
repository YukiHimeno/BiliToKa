import type { Video } from './recommender';

// Per-interest Beta posterior. A viewable exposure adds one Bernoulli trial;
// a click adds one success to that trial. Explicit votes contribute bounded
// pseudo-observations and are kept separately from CTR.
export type TopicStats = { impressions: number; clicks: number; likes: number; dislikes: number };
export type BehaviorState = { topics: Record<string, TopicStats> };
export type BehaviorEvent = 'impression' | 'click' | 'like' | 'dislike';
const key = 'manyou-behavior-v1';
const empty = (): TopicStats => ({ impressions: 0, clicks: 0, likes: 0, dislikes: 0 });

export function loadBehavior(): BehaviorState {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) || 'null') as BehaviorState | null;
    return parsed?.topics && typeof parsed.topics === 'object' ? parsed : { topics: {} };
  } catch { return { topics: {} }; }
}
export function saveBehavior(state: BehaviorState): void {
  try { localStorage.setItem(key, JSON.stringify(state)); } catch { /* browser storage may be unavailable */ }
}
export function recordBehavior(state: BehaviorState, terms: string[], event: BehaviorEvent): void {
  for (const term of new Set(terms)) {
    const stat = state.topics[term] ??= empty();
    if (event === 'impression') stat.impressions++;
    if (event === 'click') stat.clicks = Math.min(stat.impressions, stat.clicks + 1);
    if (event === 'like') stat.likes++;
    if (event === 'dislike') stat.dislikes++;
  }
  saveBehavior(state);
}
export function interestPosterior(state: BehaviorState, term: string): number {
  const stat = state.topics[term] ?? empty();
  // Beta(2,2) prior, with votes worth two observations each. Counts are
  // capped via proportional scaling so old behavior cannot dominate forever.
  const scale = Math.min(1, 200 / Math.max(1, stat.impressions + 2 * (stat.likes + stat.dislikes)));
  const successes = scale * (stat.clicks + 2 * stat.likes);
  const trials = scale * (stat.impressions + 2 * (stat.likes + stat.dislikes));
  return (2 + successes) / (4 + trials);
}
export function interestPriority(state: BehaviorState, term: string): number {
  const stat = state.topics[term] ?? empty();
  const observations = stat.impressions + 2 * (stat.likes + stat.dislikes);
  return interestPosterior(state, term) + .12 / Math.sqrt(1 + observations);
}
export function tagTerms(tags: string[]): string[] {
  return [...new Set(tags.map(tag => tag.trim().toLocaleLowerCase()).filter(Boolean).slice(0, 30).map(tag => `tag:${tag}`))];
}

// Namespaces keep learned content features distinct from user-selected interests.
export function contentTerms(video: Video): string[] {
  const title = video.title.toLocaleLowerCase();
  const Segmenter = (Intl as unknown as { Segmenter?: new (locale: string, options: { granularity: 'word' }) => { segment(input: string): Iterable<{ segment: string; isWordLike?: boolean }> } }).Segmenter;
  const words = Segmenter
    ? Array.from(new Segmenter('zh', { granularity: 'word' }).segment(title)).filter(part => part.isWordLike).map(part => part.segment)
    : title.match(/[\p{Script=Han}]{2,}|[\p{L}\p{N}]{2,}/gu) ?? [];
  const clean = (value: string) => value.trim().toLocaleLowerCase();
  return [...new Set([
    ...words.filter(word => Array.from(word).length >= 2).slice(0, 30).map(word => `title:${clean(word)}`),
    ...tagTerms(video.tags ?? []),
    ...(video.category?.trim() ? [`category:${clean(video.category)}`] : []),
  ])];
}

// Explicit dislikes of original Bilibili tags lower future candidates carrying them.
export function tagDislikePenalty(state: BehaviorState, video: Video): number {
  const penalties = tagTerms(video.tags ?? []).map(term => {
    const stat = state.topics[term];
    return stat ? Math.max(0, stat.dislikes - stat.likes) / (2 + stat.dislikes + stat.likes) : 0;
  });
  return penalties.length ? .45 * Math.max(...penalties) : 0;
}

// Return a bounded adjustment; unseen features have no effect on ranking.
export function contentPreference(state: BehaviorState, video: Video): number {
  const observed = contentTerms(video).filter(term => {
    const stat = state.topics[term];
    return stat && (stat.impressions + stat.likes + stat.dislikes) > 0;
  });
  if (!observed.length) return 0;
  return observed.reduce((sum, term) => sum + (interestPosterior(state, term) - .5), 0) / observed.length;
}

export function matchedInterests(video: Video, terms: string[]): string[] {
  const text = `${video.title} ${video.creator} ${video.category ?? ''} ${(video.tags ?? []).join(' ')}`.toLocaleLowerCase();
  const reason = video.reason.startsWith('搜索 · ') ? video.reason.slice('搜索 · '.length).toLocaleLowerCase() : '';
  return terms.filter(term => {
    const clean = term.toLocaleLowerCase();
    if (reason === clean || reason.startsWith(`${clean} `) || text.includes(clean)) return true;
    const parts = clean.split(/\s+/).filter(p => p.length >= 2);
    return parts.length > 1 && parts.every(part => text.includes(part));
  });
}
