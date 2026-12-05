export type Video = {
  id: string;
  aid: number;
  bvid: string;
  cid: number;
  title: string;
  creator: string;
  creatorId: number;
  avatar: string;
  cover: string;
  duration: string;
  durationSeconds: number;
  views: number;
  danmaku: number;
  likes: number;
  coins: number;
  favorites: number;
  publishedAt: number;
  published: string;
  reason: string;
  followed: boolean;
  trackId: string;
  freshness: number;
  popularity: number;
  engagement: number;
  novelty: number;
  interestMatch?: number;
  wideDeepScore?: number;
  creatorPenalty?: number;
  tagPenalty?: number;
  category?: string;
  tags?: string[];
};

export type RankWeights = { novelty: number; freshness: number; diversity: number };
export type Feedback = { liked: string[]; hidden: string[]; likedCreators: Record<string, number>; dislikedCreators: Record<string, number> };
export type Ranker = (relevance: number, novelty: number, freshness: number, diversity: number, noveltyWeight: number, freshnessWeight: number, diversityWeight: number) => number;

type MLP = { input: number[][]; hiddenBias: number[]; output: number[]; outputBias: number };
type RawVideo = Record<string, unknown> & { owner?: Record<string, unknown>; stat?: Record<string, unknown>; rcmd_reason?: Record<string, unknown> };

const initialFeedback: Feedback = { liked: [], hidden: [], likedCreators: {}, dislikedCreators: {} };
const defaultModel: MLP = {
  input: [
    [.20, .08, .06, .08, .12, .25, .08], [.08, .30, .08, .04, .04, .12, .12],
    [.06, .08, .34, .08, .05, .08, .10], [.08, .05, .07, .31, .09, .10, .12],
    [.06, .08, .04, .08, .32, .10, .10], [.11, .05, .07, .08, .08, .27, .12],
  ],
  hiddenBias: [-.10, -.14, -.12, -.13, -.12, -.10],
  output: [.25, .22, .23, .19, .18, .22],
  outputBias: -.23,
};

function safeLocalGet(key: string): string | null { try { return localStorage.getItem(key); } catch { return null; } }
function safeLocalSet(key: string, value: string): void { try { localStorage.setItem(key, value); } catch { /* storage can be disabled or full */ } }
function number(value: unknown): number { const parsed = Number(value); return Number.isFinite(parsed) ? parsed : 0; }
function text(value: unknown, fallback = ''): string { return typeof value === 'string' || typeof value === 'number' ? String(value) : fallback; }
function safeCover(value: unknown): string {
  try {
    const url = new URL(text(value));
    return url.protocol === 'https:' && (url.hostname.endsWith('.hdslb.com') || url.hostname.endsWith('.bilivideo.com')) ? url.href : '';
  } catch { return ''; }
}
function formatCount(value: number): string {
  if (value >= 100_000_000) return `${(value / 100_000_000).toFixed(1)}亿`;
  if (value >= 10_000) return `${(value / 10_000).toFixed(value >= 100_000 ? 0 : 1)}万`;
  return String(value);
}
function formatDuration(value: number): string {
  const hours = Math.floor(value / 3600);
  const minutes = Math.floor((value % 3600) / 60);
  const seconds = value % 60;
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}` : `${minutes}:${String(seconds).padStart(2, '0')}`;
}
function relativeTime(timestamp: number): string {
  if (!timestamp) return 'B 站推荐';
  const hours = Math.max(0, (Date.now() / 1000 - timestamp) / 3600);
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))} 分钟前`;
  if (hours < 24) return `${Math.floor(hours)} 小时前`;
  if (hours < 24 * 30) return `${Math.floor(hours / 24)} 天前`;
  return new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'numeric', day: 'numeric' }).format(new Date(timestamp * 1000));
}

export function getFeedback(): Feedback {
  try {
    const data = JSON.parse(safeLocalGet('manyou-feedback-v2') || 'null') as Partial<Feedback> | null;
    return data ? { ...initialFeedback, ...data } : structuredClone(initialFeedback);
  } catch { return structuredClone(initialFeedback); }
}
export function saveFeedback(feedback: Feedback): void { safeLocalSet('manyou-feedback-v2', JSON.stringify(feedback)); }
export function getModel(): MLP {
  try {
    const model = JSON.parse(safeLocalGet('manyou-mlp-v2') || 'null') as MLP | null;
    if (model?.input?.length === 6 && model.output?.length === 6) return model;
  } catch { /* initialize */ }
  return structuredClone(defaultModel);
}
export function saveModel(model: MLP): void { safeLocalSet('manyou-mlp-v2', JSON.stringify(model)); }

export function normalizebilibiliResponse(raw: unknown): { videos: Video[]; fetchedAt: string; page: number } {
  const payload = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  const response = payload.response && typeof payload.response === 'object' ? payload.response as Record<string, unknown> : payload;
  const data = response.data && typeof response.data === 'object' ? response.data as Record<string, unknown> : response;
  const items = Array.isArray(data.item) ? data.item as RawVideo[] : Array.isArray(payload.videos) ? payload.videos as RawVideo[] : [];
  const fetchedAt = text(payload.fetchedAt, new Date().toISOString());
  const page = number(payload.page) || 1;
  const seen = new Set<string>();
  const videos = items.flatMap((item) => {
    if (!item || typeof item !== 'object' || item.goto === 'ad' || item.goto === 'live' || item.goto === 'banner') return [];
    const bvid = text(item.bvid);
    const aid = number(item.id ?? item.aid);
    const id = bvid || (aid ? `av${aid}` : '');
    const title = text(item.title).trim();
    const owner = item.owner && typeof item.owner === 'object' ? item.owner : {};
    const stat = item.stat && typeof item.stat === 'object' ? item.stat : {};
    if (!id || !title || seen.has(id)) return [];
    seen.add(id);
    const views = number(stat.view);
    const likes = number(stat.like);
    const coins = number(stat.coin);
    const favorites = number(stat.favorite);
    const danmaku = number(stat.danmaku);
    const publishedAt = number(item.pubdate);
    const durationSeconds = number(item.duration);
    const creatorId = number(owner.mid);
    const freshness = publishedAt ? Math.exp(-Math.max(0, Date.now() / 1000 - publishedAt) / (7 * 86400)) : .25;
    const engagement = Math.min(1, ((likes + coins * 2 + favorites * .7) / Math.max(views, 1)) * 90);
    const popularity = Math.min(1, Math.log1p(views) / Math.log(100_000_000));
    return [{
      id, aid, bvid, cid: number(item.cid), title, creator: text(owner.name, 'bilibili 创作者'), creatorId, category: text(item.tname),
      tags: Array.isArray(item.tags) ? [...new Set(item.tags.filter((tag): tag is string => typeof tag === 'string').map(tag => tag.trim()).filter(Boolean))].slice(0, 30) : [],
      avatar: safeCover(owner.face), cover: safeCover(item.pic), duration: formatDuration(durationSeconds), durationSeconds,
      views, danmaku, likes, coins, favorites, publishedAt, published: relativeTime(publishedAt),
      reason: text((item.rcmd_reason as Record<string, unknown> | undefined)?.content),
      followed: Boolean(item.is_followed), trackId: text(item.track_id), freshness, popularity, engagement,
      novelty: Math.min(1, .42 + (1 - popularity) * .34 + freshness * .24),
    } satisfies Video];
  });
  return { videos, fetchedAt, page };
}

export function videoFeatures(video: Video, feedback: Feedback): number[] {
  const creatorPreference = (feedback.likedCreators[String(video.creatorId)] ?? 0) - (feedback.dislikedCreators[String(video.creatorId)] ?? 0);
  return [
    video.popularity,
    video.engagement,
    video.freshness,
    Math.min(1, Math.log1p(video.durationSeconds) / 9),
    video.followed ? 1 : 0,
    Math.max(0, Math.min(1, .5 + creatorPreference * .25)),
    video.interestMatch ?? 0,
  ];
}

export function scoreNeural(video: Video, feedback: Feedback, model: MLP): number {
  const features = videoFeatures(video, feedback);
  const hidden = model.input.map((weights, index) => Math.tanh(weights.reduce((sum, weight, featureIndex) => sum + weight * features[featureIndex], model.hiddenBias[index])));
  const logit = hidden.reduce((sum, value, index) => sum + value * model.output[index], model.outputBias);
  return 1 / (1 + Math.exp(-logit));
}

export function trainNeural(video: Video, label: 0 | 1, feedback: Feedback, model: MLP): MLP {
  const features = videoFeatures(video, feedback);
  const hidden = model.input.map((weights, index) => Math.tanh(weights.reduce((sum, weight, featureIndex) => sum + weight * features[featureIndex], model.hiddenBias[index])));
  const prediction = 1 / (1 + Math.exp(-hidden.reduce((sum, value, index) => sum + value * model.output[index], model.outputBias)));
  const error = prediction - label;
  const learningRate = .035;
  const outputGradient = hidden.map(value => error * value);
  const hiddenGradient = model.input.map((_weights, index) => error * model.output[index] * (1 - hidden[index] ** 2));
  const next: MLP = {
    input: model.input.map((weights, hiddenIndex) => weights.map((weight, featureIndex) => weight - learningRate * hiddenGradient[hiddenIndex] * features[featureIndex])),
    hiddenBias: model.hiddenBias.map((bias, index) => bias - learningRate * hiddenGradient[index]),
    output: model.output.map((weight, index) => weight - learningRate * outputGradient[index]),
    outputBias: model.outputBias - learningRate * error,
  };
  saveModel(next);
  return next;
}

export function diversifyWithWasm(items: Video[], feedback: Feedback, model: MLP, ranker: Ranker, weights: RankWeights): Video[] {
  const scored = items.map(video => {
    const relevance = scoreNeural(video, feedback, model);
    const novelty = video.novelty;
    const freshness = video.freshness;
    const diversity = feedback.likedCreators[String(video.creatorId)] || !video.followed ? .76 : .24;
    return { video, relevance, novelty, freshness, diversity, score: ranker(relevance, novelty, freshness, diversity, weights.novelty, weights.freshness, weights.diversity) + (video.interestMatch ?? 0) * .45 + ((video.wideDeepScore ?? .5) - .5) * 1.2 - (video.creatorPenalty ?? 0) - (video.tagPenalty ?? 0) };
  });
  const result: Video[] = [];
  const selected: typeof scored = [];
  while (scored.length) {
    scored.sort((a, b) => {
      const repeatA = a.video.creatorId ? selected.filter(item => item.video.creatorId === a.video.creatorId).length : 0;
      const repeatB = b.video.creatorId ? selected.filter(item => item.video.creatorId === b.video.creatorId).length : 0;
      return (b.score - repeatB * .07) - (a.score - repeatA * .07);
    });
    const next = scored.shift()!;
    result.push(next.video);
    selected.push(next);
  }
  return result;
}

export function formatViews(value: number): string { return formatCount(value); }
