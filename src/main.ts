import './style.css';
import './account.css';
import './feed.css';
import './theme-rounded.css';
import { call, isMyGo } from 'mygo-runtime';
import QRCode from 'qrcode';
import { Hct, SchemeContent, SchemeExpressive, SchemeFidelity, SchemeFruitSalad, SchemeMonochrome, SchemeNeutral, SchemeRainbow, SchemeTonalSpot, SchemeVibrant } from '@material/material-color-utilities';
import { interestGroups, allInterestTopics } from './interests';
import { loadBehavior, recordBehavior, interestPosterior, interestPriority, matchedInterests, contentTerms, contentPreference, tagTerms, tagDislikePenalty } from './behavior';
import { loadCreatorPreferences, blockCreator, unblockCreator, isBlockedCreator, creatorPenalty } from './creator-preferences';
import { matchesFeedPreferences } from './feed-filter';
import { createBackup, parseBackup, replaceBackup, type Backup } from './data-backup';
import encodedBlockedNames from './blocked-names.json';
import { diversifyWithWasm, formatViews, getFeedback, getModel, normalizebilibiliResponse, saveFeedback, trainNeural, type Feedback, type RankWeights, type Video } from './recommender';

type Style = 'tonalSpot' | 'vibrant' | 'content' | 'expressive' | 'rainbow' | 'fruitSalad' | 'monochrome' | 'neutral' | 'fidelity';
type Mode = 'light' | 'dark' | 'system';
type Profile = { topics: string[]; custom: string; excluded: string; depth: string; length: string; seed: string[]; completed: boolean; rotation: number; round: number; topicFeedback: Record<string, number> };
type Discovery = { fetchedAt: string; terms: string[]; videos: unknown[]; warnings?: string[] };
type Ranker = (a: number,b: number,c: number,d: number,e: number,f: number,g: number) => number;
const app = document.querySelector<HTMLDivElement>('#app')!;
// Android's MyGo host already lays the WebView inside system bars.
if (isMyGo() && 'mygoAndroid' in window) document.documentElement.dataset.nativeInsets = 'true';
const styleNames: [Style, string][] = [['tonalSpot','Tonal Spot'],['vibrant','Vibrant'],['content','Content'],['expressive','Expressive'],['rainbow','Rainbow'],['fruitSalad','Fruit Salad'],['monochrome','Monochrome'],['neutral','Neutral'],['fidelity','Fidelity']];
const initialProfile: Profile = { topics: [], custom: '', excluded: '', depth: 'any', length: 'any', seed: [], completed: false, rotation: 0, round: 0, topicFeedback: {} };
function read<T>(key: string, fallback: T): T { try { const s = localStorage.getItem(key); return s ? JSON.parse(s) as T : fallback; } catch { return fallback; } }
function save(key: string, value: unknown): void { try { localStorage.setItem(key, JSON.stringify(value)); } catch { notify('无法保存本地数据，请检查存储空间'); } }
function esc(value: unknown): string { return String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!)); }
let profile: Profile = { ...initialProfile, ...read<Partial<Profile>>('manyou-profile-v1', {}) };
const storedSelectedBlacklist = read<unknown>('bilitoka-selected-blacklist-v1', []);
let selectedBlacklist: string[] = Array.isArray(storedSelectedBlacklist) ? storedSelectedBlacklist.filter((term): term is string => typeof term === 'string' && term.length > 0) : [];
let theme = read<'one'|'two'>('manyou-layout', 'one');
let appearance = read<Mode>('manyou-appearance', 'system');
let style = read<Style>('manyou-style', 'tonalSpot');
let spec = read<'2021'|'2025'>('manyou-spec', '2025');
let hue = read('manyou-hue-v3', 80);
let weights: RankWeights = read('manyou-weights-v3', { novelty: .14, freshness: .12, diversity: .2 });
let feedback: Feedback = getFeedback();
const creatorPreferences = loadCreatorPreferences();
let followedCreatorIDs = new Set<number>();
let followedIDsGeneration = 0;
let model = getModel();
let wideDeepModel = read<Record<string, unknown> | null>('bilitoka-wide-deep-v1', null);
let wideDeepScores = new Map<string, number>();
let wideDeepBusy = false;
async function scoreWideDeep(items: Video[]): Promise<void> {
  if (!wideDeepModel || !items.length) return;
  for (let i = 0; i < items.length; i += 100) {
    const candidates = items.slice(i, i + 100).map(v => ({ bvid: v.bvid, author: v.creatorId, tags: v.tags ?? [], views: v.views, likes: v.likes, favorites: v.favorites }));
    const scores = await call<{ bvid: string; score: number }[]>('AccountService.ScoreWideDeep', wideDeepModel, candidates);
    for (const item of scores) if (Number.isFinite(item.score)) wideDeepScores.set(item.bvid, item.score);
  }
}
async function trainWideDeep(): Promise<void> {
  if (wideDeepBusy) return;
  wideDeepBusy = true; render();
  try {
    const result = await call<{ model: Record<string, unknown>; skipped: number; read: number; truncated: boolean }>('AccountService.TrainWideDeep', 100);
    wideDeepModel = result.model; save('bilitoka-wide-deep-v1', wideDeepModel); wideDeepScores.clear();
    await scoreWideDeep(videos);
    notify(`已读取 ${result.read} 条记录，跳过 ${result.skipped} 条${result.truncated ? '；因限时或接口失败提前停止' : ''}`);
  } catch (e) { notify(`训练失败：${e instanceof Error ? e.message : String(e)}`); }
  finally { wideDeepBusy = false; render(); }
}
const behavior = loadBehavior();
let seenImpressions = new Set<string>();
let seenClicks = new Set<string>();
let impressionSnapshots = new Map<string, { video: Video; terms: string[] }>();
let visibilityObserver: IntersectionObserver | null = null;
const visibilityTimers = new Map<Element, ReturnType<typeof setTimeout>>();
let cached = read<Discovery | null>('manyou-discovery-v1', null);
let videos: Video[] = cached ? normalizebilibiliResponse(cached).videos : [];
let seedSuggestions: string[] = [];
type YouTubeVideo = { id: string; title: string; channel: string };
let youtubeVideos: YouTubeVideo[] = [];
function importYouTube(raw: unknown): void {
  if (!raw || typeof raw !== 'object') throw new Error('无效的 YouTube 数据');
  const data = raw as { source?: unknown; videos?: unknown };
  if (data.source !== 'youtube-home-feed' || !Array.isArray(data.videos)) throw new Error('无效的 YouTube 数据');
  youtubeVideos = data.videos.slice(0, 100).flatMap(item => {
    if (!item || typeof item !== 'object') return [];
    const v = item as Record<string, unknown>;
    if (typeof v.videoId !== 'string' || !/^[\w-]{11}$/.test(v.videoId) || typeof v.title !== 'string') return [];
    const channel = typeof v.channel === 'string' ? v.channel.slice(0, 150) : '';
    if (blockedMedia.some(name => channel.includes(name))) return [];
    return [{ id: v.videoId, title: v.title.slice(0, 300), channel }];
  });
  if (!youtubeVideos.length) throw new Error('没有找到可用的推荐');
  render();
}
let surveyOpen = !profile.completed;
let settingsOpen = false;
let accountOpen = false;
let dataBusy = false;
let dataConfirmation: 'restore' | 'clear' | null = null;
let pendingBackup: Backup | null = null;
let accountName = '';
let loginMessage = '';
let qrImage = '';
let loginTimer: ReturnType<typeof setTimeout> | undefined;
let loginGeneration = 0;
let tinyfishEnabled = false;
let lastOfficialFetch = 0;
let hotSearchBusy = false;
async function refreshHotKeywords(): Promise<void> {
  if (!tinyfishEnabled || hotSearchBusy || Date.now() - read('bilitoka-hot-search-at', 0) < 12 * 3600_000) return;
  const terms = selectedTerms().slice(0, 4); if (!terms.length) return;
  hotSearchBusy = true;
  try {
    const result = await call<{ keywords: { keyword: string }[] }>('DiscoveryService.SuggestHotKeywords', terms);
    const excluded = profile.excluded.split(/[\n,，、;；]+/).map(x => x.trim().toLowerCase()).filter(Boolean);
    const added = result.keywords.map(x => x.keyword).filter(x => typeof x === 'string' && x.length >= 2 && x.length <= 24 && !excluded.some(term => x.toLowerCase().includes(term)) && !profile.seed.includes(x)).slice(0, 4);
    profile.seed = [...new Set([...profile.seed, ...added])];
    save('manyou-profile-v1', profile); save('bilitoka-hot-search-at', Date.now());
    if (added.length) { render(); notify(`已从近期搜索结果添加 ${added.length} 个关键词`); }
  } catch { /* Keep current interests if TinySearch is unavailable. */ }
  finally { hotSearchBusy = false; }
}
let followedNames: string[] = [];
let isLoading = false;
let loadObserver: IntersectionObserver | null = null;
let autoLoadStopped = false;
let emptyBatches = 0;
const blockedMedia: string[] = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(encodedBlockedNames), character => character.charCodeAt(0))));
function allowedVideo(v: Video): boolean { return /^BV[0-9A-Za-z]{10}$/.test(v.bvid) && !!v.creatorId && !!v.cover && !!v.durationSeconds && !!v.publishedAt && !!v.creator && !blockedMedia.some(name => v.creator.includes(name)); }
let errorText = '';
let showSaved = false;
let query = '';
let feedOrder: string[] = [];
let savedOrder: string[] = [];
let wasm: Ranker | null = null;
let message = '';
let messageTimer: ReturnType<typeof setTimeout>;
const systemTheme = window.matchMedia('(prefers-color-scheme: dark)');

function notify(text: string): void { message = text; const el = document.querySelector('#toast'); if (el) { el.textContent = text; el.classList.add('show'); } clearTimeout(messageTimer); messageTimer = setTimeout(() => { message = ''; document.querySelector('#toast')?.classList.remove('show'); }, 3500); }
function isDark(): boolean { return appearance === 'dark' || (appearance === 'system' && systemTheme.matches); }
function makeScheme(selected: Style) {
  const classes = { tonalSpot: SchemeTonalSpot, vibrant: SchemeVibrant, content: SchemeContent, expressive: SchemeExpressive, rainbow: SchemeRainbow, fruitSalad: SchemeFruitSalad, monochrome: SchemeMonochrome, neutral: SchemeNeutral, fidelity: SchemeFidelity };
  const Scheme = classes[selected] ?? SchemeTonalSpot;
  return new Scheme(Hct.from(hue, 60, 50), isDark(), 0, spec);
}
function paletteDots(selected: Style): string {
  const scheme = makeScheme(selected);
  return [scheme.colors.primary(), scheme.colors.secondary(), scheme.colors.tertiary()].map(color => `<i style="background:#${(color.getArgb(scheme) & 0xffffff).toString(16).padStart(6, '0')}"></i>`).join('');
}
let nativeSurface = '';
let nativeSurfaceQueue: Promise<void> = Promise.resolve();
function syncNativeSurface(color: string, dark: boolean): void {
  const key = `${color}:${dark}`;
  if (key === nativeSurface) return;
  nativeSurface = key;
  nativeSurfaceQueue = nativeSurfaceQueue.catch(() => {}).then(() => call<void>('DiscoveryService.SetSurface', color, dark)).catch(() => { if (nativeSurface === key) nativeSurface = ''; });
}
function applyTheme(): void {
  const scheme = makeScheme(style);
  const colors = scheme.colors;
  const roles = { '--accent': colors.primary(), '--on-accent': colors.onPrimary(), '--accent-2': colors.secondary(), '--accent-3': colors.tertiary(), '--surface': colors.surface(), '--surface-raised': colors.surfaceContainerLow(), '--surface-low': colors.surfaceContainer(), '--ink': colors.onSurface(), '--muted': colors.onSurfaceVariant(), '--line': colors.outlineVariant(), '--outline': colors.outline() };
  for (const [key, value] of Object.entries(roles)) document.documentElement.style.setProperty(key, `#${(value.getArgb(scheme) & 0xffffff).toString(16).padStart(6, '0')}`);
  document.documentElement.dataset.appearance = isDark() ? 'dark' : 'light';
  document.documentElement.dataset.mode = theme;
  document.documentElement.style.colorScheme = isDark() ? 'dark' : 'light';
  syncNativeSurface(document.documentElement.style.getPropertyValue('--surface'), isDark());
}
systemTheme.addEventListener('change', () => { if (appearance === 'system') { applyTheme(); render(); } });
function icon(name: string): string {
  const paths: Record<string,string> = { search:'<circle cx="11" cy="11" r="7"/><path d="m16 16 4 4"/>', settings:'<circle cx="12" cy="12" r="3"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M19 5l-1.5 1.5m-11 11L5 19"/>', heart:'<path d="M20.8 8.6c0 4.4-8.8 10-8.8 10s-8.8-5.6-8.8-10a4.3 4.3 0 0 1 8.8-1.1 4.3 4.3 0 0 1 8.8 1.1z"/>', bookmark:'<path d="M6 4h12v17l-6-4-6 4z"/>', refresh:'<path d="M20 7v5h-5M4 17v-5h5M5 9a7 7 0 0 1 12-2l3 5M4 12l3 5a7 7 0 0 0 12-2"/>', close:'<path d="m6 6 12 12M18 6 6 18"/>', spark:'<path d="m12 2 2 7 7 3-7 2-2 8-2-8-7-2 7-3z"/>', arrow:'<path d="M4 12h16m-6-6 6 6-6 6"/>' };
  return `<svg viewBox="0 0 24 24" aria-hidden="true">${paths[name] ?? paths.spark}</svg>`;
}
function termsFromText(value: string): string[] { return value.split(/[\n,，、;；]+/).map(s => s.trim()).filter(s => s.length >= 2 && s.length <= 60); }
function selectedTerms(): string[] {
  const topics = allInterestTopics.filter(t => profile.topics.includes(t.id));
  const primary = [...termsFromText(profile.custom), ...profile.seed, ...topics.map(t => t.terms[0])];
  const secondary = topics.flatMap(t => t.terms.slice(1));
  return [...new Set([...primary, ...secondary])].sort((a,b) => interestPriority(behavior, b) - interestPriority(behavior, a));
}
function computeInterest(video: Video): number {
  const matches = matchedInterests(video, selectedTerms());
  const base = matches.length ? Math.max(...matches.map(term => .35 + .65 * interestPosterior(behavior, term))) : 0;
  return Math.max(0, Math.min(1, base + .4 * contentPreference(behavior, video)));
}
function rankedVideos(): Video[] {
  const exclude = [...profile.excluded.split(/[\n,，、;；]+/), ...selectedBlacklist].map(s => s.trim().toLowerCase()).filter(Boolean);
  const saved = read<string[]>('manyou-saved-v3', []);
  const source = showSaved ? read<Video[]>('manyou-saved-videos-v1', []) : videos;
  const items = source.filter(allowedVideo).filter(v => !showSaved || saved.includes(v.id))
    .map(v => ({ ...v, interestMatch: computeInterest(v), wideDeepScore: wideDeepScores.get(v.bvid), creatorPenalty: creatorPenalty(creatorPreferences, v, followedCreatorIDs), tagPenalty: tagDislikePenalty(behavior, v) }));
  const byId = new Map(items.map(v => [v.id, v]));
  const order = (showSaved ? savedOrder : feedOrder).filter(id => byId.has(id));
  const known = new Set(order);
  const newcomers = items.filter(v => !known.has(v.id));
  if (newcomers.length) {
    const ranker: Ranker = wasm ?? ((r, n, f, d, wn, wf, wd) => r + n * wn + f * wf + d * wd);
    const visible = (v: Video) => matchesFeedPreferences(v, exclude, feedback.hidden, isBlockedCreator(creatorPreferences, v.creatorId), profile.length, query);
    const visibleNew = newcomers.filter(visible);
    const previous = order.map(id => byId.get(id)!).filter(visible).slice(-4);
    const random = visibleNew.find(v => v.reason.startsWith('随机探索'));
    const options = { interests: selectedTerms(), previous, ...(!showSaved && random ? { random } : {}) };
    const ranked = diversifyWithWasm(visibleNew.filter(v => v !== random), feedback, model, ranker, weights, options);
    if (random && showSaved) ranked.push(random);
    const hiddenNew = newcomers.filter(v => !visible(v));
    ranked.push(...diversifyWithWasm(hiddenNew, feedback, model, ranker, weights, { interests: options.interests, previous: [...previous, ...ranked].slice(-4) }));
    for (const video of ranked) if (!known.has(video.id)) { order.push(video.id); known.add(video.id); }
  }
  if (showSaved) savedOrder = order; else feedOrder = order;
  return order.map(id => byId.get(id)!).filter(v => matchesFeedPreferences(v, exclude, feedback.hidden, isBlockedCreator(creatorPreferences, v.creatorId), profile.length, query));
}
function card(v: Video): string {
  const saved = read<string[]>('manyou-saved-v3', []).includes(v.id);
  const liked = feedback.liked.includes(v.id);
  const link = v.bvid ? `https://www.bilibili.com/video/${encodeURIComponent(v.bvid)}` : `https://www.bilibili.com/video/av${v.aid}`;
  return `<article class="video-card" data-id="${esc(v.id)}"><a href="${link}" target="_blank" rel="noopener noreferrer" class="cover" draggable="true" data-action="open-video">${v.cover ? `<img src="${esc(v.cover)}" alt="" draggable="false" loading="lazy" referrerpolicy="no-referrer">` : '<span>无封面</span>'}<small>${esc(v.duration)}</small></a><div class="video-info"><div class="video-title">${esc(v.title)}</div><div class="video-details"><span class="creator-name">${esc(v.creator)}</span> <span>·</span> ${esc(v.published)}</div><div class="video-details">${formatViews(v.views)} 播放 · ${formatViews(v.danmaku)} 弹幕</div><div class="video-bottom"><span></span><div><button data-action="like" aria-label="${liked ? '已喜欢' : '喜欢'}" ${liked ? 'disabled' : ''} class="icon-button ${liked ? 'selected' : ''}">${icon('heart')}</button><button data-action="save" aria-label="${saved ? '取消收藏' : '收藏'}" class="icon-button ${saved ? 'selected' : ''}">${icon('bookmark')}</button><button data-action="hide" class="quiet-button">踩 / 不感兴趣</button><button data-action="block-creator" class="quiet-button" aria-label="屏蔽 UP 主 ${esc(v.creator)}">屏蔽 UP</button></div></div></div></article>`;
}
function results(): string {
  const items = rankedVideos();
  if (isLoading && !items.length) return '<div class="empty"><span class="spinner"></span><h2>正在寻找新视频</h2><p>正在按兴趣搜索 bilibili 的公开视频。</p></div>';
  if (errorText && !items.length) return `<div class="empty"><h2>暂时无法发现视频</h2><p>${esc(errorText)}</p><button class="button primary" data-action="discover">重试</button></div>`;
  if (!items.length) return `<div class="empty"><h2>${showSaved ? '还没有收藏的视频' : videos.length ? '没有符合条件的视频' : '先告诉我你的兴趣'}</h2><p>${videos.length ? '试试调整关键词或内容偏好。' : '选择具体领域、作品和不想看的内容，BiliToKa 会主动搜索视频。'}</p><button class="button primary" data-action="survey">完善兴趣画像 ${icon('arrow')}</button></div>`;
  return `<div class="video-grid">${items.map(card).join('')}</div>${!showSaved && !query ? `<div id="load-more" class="empty">${isLoading ? '正在加载更多…' : autoLoadStopped ? '<button class="button outline" data-action="more">继续尝试加载</button>' : '继续滚动以加载更多'}</div>` : ''}`;
}
function header(): string {
  return `<header class="topbar"><div class="topbar-inner"><a href="#" class="brand"><img src="/bilitoka-icon.svg" alt=""> BiliToKa</a><nav><button data-action="home" class="${!showSaved ? 'active' : ''}">发现</button><button data-action="saved" class="${showSaved ? 'active' : ''}">收藏</button><button data-action="survey">兴趣画像</button></nav><div class="topbar-actions"><button class="icon-button" data-action="settings" title="显示设置" aria-label="显示设置">${icon('settings')}</button></div></div></header>`;
}
function shell(): string {
  const terms = selectedTerms();
  return `<div class="shell theme-${theme}">${header()}<div class="page-layout"><aside class="sidebar"><div class="side-block"><span class="eyebrow">YOUR INTERESTS</span><h2>兴趣画像</h2><p>由你选择的具体兴趣，决定从哪里寻找视频。</p><div class="tag-list">${terms.slice(0, 8).map(t => `<span data-interest="${esc(t)}" title="兴趣分数：根据曝光、点击和点赞/踩平滑计算">${esc(t)} · ${Math.round(interestPosterior(behavior, t) * 100)}%</span>`).join('') || '<span>尚未设置</span>'}</div><button class="text-button" data-action="survey">编辑兴趣 ${icon('arrow')}</button></div><div class="side-block"><span class="eyebrow">DISCOVERY</span><p>优先匿名搜索与随机探索。已登录时偶尔使用账号搜索，每五分钟最多一次，结果可能个性化。</p><button class="text-button" data-action="discover" ${isLoading ? 'disabled' : ''}>${icon('refresh')} 寻找新视频</button></div><div class="side-note">画像与反馈保存在本机。搜索词发送给 bilibili；启用 TinySearch 时也会发送给 TinyFish。</div></aside><main class="content">${theme === 'two' ? `<section class="hero"><span class="eyebrow">${showSaved ? 'YOUR COLLECTION' : 'DISCOVER SOMETHING NEW'}</span><h1>${showSaved ? '收藏的视频' : '发现你的下一次上单'}</h1><p>${showSaved ? 'can can need' : 'cherry lemon 什么时候熟啊'}</p>${showSaved ? '' : `<button class="button primary" data-action="discover" ${isLoading ? 'disabled' : ''}>${icon('spark')} 寻找新视频</button>`}</section>` : `<div class="page-title"><span class="eyebrow">PERSONAL DISCOVERY / 01</span><h1>${showSaved ? '收藏的视频' : '发现新视频'}</h1><p>依据你的兴趣寻找内容，由本地模型排序。</p></div>`}<div class="feed-heading"><div><span class="eyebrow">${showSaved ? 'SAVED' : 'FOR YOU'}</span><h2>${showSaved ? '稍后观看' : '为你发现'} <small>${rankedVideos().length}</small></h2></div><div class="feed-tools"><label class="search">${icon('search')}<input id="search" value="${esc(query)}" placeholder="筛选当前结果" aria-label="筛选当前结果"></label><button class="button outline" data-action="discover" ${isLoading ? 'disabled' : ''}>${icon('refresh')} 换一批</button></div></div>${errorText && videos.length ? `<p class="error-inline">${esc(errorText)}</p>` : ''}<div id="results">${results()}</div><footer>BiliToKa · 独立候选发现 / 本地排序 <span>${cached ? `最近更新 ${esc(new Date(cached.fetchedAt).toLocaleString('zh-CN'))}` : '等待首次发现'}</span></footer></main></div>${surveyOpen ? survey() : ''}${settingsOpen ? settings() : ''}<div id="toast" class="toast ${message ? 'show' : ''}">${esc(message)}</div></div>`;
}
function blacklistTutorial(): string {
  return `<section class="first-guide" aria-label="快速上手"><h3>快速上手 BiliToKa</h3><p>先填写兴趣，保存后开始发现视频。以下示意会循环播放；也可以直接阅读每一步。</p><div class="guide-grid">
    <div class="guide-step"><div class="guide-demo" aria-hidden="true"><span class="guide-chip">动画</span><span class="guide-chip guide-chip-active">音乐 ✓</span><span class="guide-chip">科技</span></div><strong>1 · 选择兴趣</strong><p>选择细分方向，两个文本框各填写至少五个非空行。</p></div>
    <div class="guide-step"><div class="guide-demo" aria-hidden="true"><span class="guide-cover">▶</span><span class="guide-feedback">♡　踩 / 不感兴趣</span></div><strong>2 · 浏览和反馈</strong><p>点击封面优先用客户端打开视频；喜欢或踩会调整本机推荐，继续滚动加载更多。</p></div>
    <div class="guide-step"><div class="guide-demo guide-select-demo" aria-hidden="true"><span>视频标题里的<span class="guide-selection">屏蔽词</span></span><span class="guide-pointer">↖</span><span class="guide-menu">加入黑名单</span></div><strong>3 · 拖选并屏蔽</strong><p>在标题或 UP 主名称中拖选文字，右键选择“加入黑名单”；也可直接屏蔽 UP 主。</p></div>
    <div class="guide-step"><div class="guide-demo" aria-hidden="true"><span class="guide-chip">登录</span><span class="guide-chip guide-settings-icon">⚙</span></div><strong>4 · 账号与外观</strong><p>顶部“登录”管理账号和已屏蔽 UP 主；齿轮调整主题和选词黑名单。</p></div>
  </div></section>`;
}
function survey(): string {
  return `<div class="overlay"><section class="dialog survey" role="dialog" aria-modal="true" aria-label="兴趣调研"><div class="dialog-head"><div><span class="eyebrow">INTEREST RESEARCH</span><h2>认识你的兴趣</h2><p>可以选择多个细分方向，也可以直接填写具体作品、UP 主、题材与搜索词。</p></div>${profile.completed ? `<button class="icon-button" data-action="close-survey" aria-label="关闭">${icon('close')}</button>` : ''}</div><div class="survey-body">${!profile.completed ? blacklistTutorial() : ''}<div class="survey-section"><div class="section-title"><h3>选择感兴趣的方向</h3><span>可多选 · 随时更改</span></div>${interestGroups.map(g => `<details class="interest-group" ${g.topics.some(t => profile.topics.includes(t.id)) ? 'open' : ''}><summary><strong>${esc(g.label)}</strong><span>${esc(g.description)}</span><b>${g.topics.filter(t => profile.topics.includes(t.id)).length || '+'}</b></summary><div class="interest-grid">${g.topics.map(t => `<label class="topic ${profile.topics.includes(t.id) ? 'checked' : ''}"><input type="checkbox" data-topic="${t.id}" ${profile.topics.includes(t.id) ? 'checked' : ''}><span>${esc(t.label)}</span></label>`).join('')}</div></details>`).join('')}</div><div class="survey-section"><h3>更细一点</h3><p>请填写具体作品、角色、游戏机制或创作者；下面两个输入框均须至少填写五个非空行，每行一个。</p><textarea id="custom" rows="4" placeholder="例如：Ave Mujica 乐队、Niri 窗口管理器、动画作画分析">${esc(profile.custom)}</textarea><label class="field-label">不感兴趣的关键词</label><textarea id="excluded" rows="2" placeholder="每行一个；匹配到的视频不会显示">${esc(profile.excluded)}</textarea><div class="select-row"><label>观看时长<select id="length"><option value="any" ${profile.length==='any'?'selected':''}>不限</option><option value="short" ${profile.length==='short'?'selected':''}>10 分钟以内</option><option value="medium" ${profile.length==='medium'?'selected':''}>10–30 分钟</option><option value="long" ${profile.length==='long'?'selected':''}>30 分钟以上</option></select></label><label>内容深度<select id="depth"><option value="any" ${profile.depth==='any'?'selected':''}>不限</option><option value="intro" ${profile.depth==='intro'?'selected':''}>入门 / 概览</option><option value="deep" ${profile.depth==='deep'?'selected':''}>深入 / 分析</option></select></label></div></div><div class="survey-section"><h3>从 B 站首页辅助调研 <small>可选</small></h3><p>导入 userscript 复制的首页推荐 JSON，本机只从标题提取兴趣线索供你确认；这些首页视频不会直接进入候选池。</p><div class="inline-actions"><a class="button outline" href="/userscript/bili-feed-capture.user.js" download>下载采集脚本</a><button class="button outline" data-action="seed-clipboard">读取剪贴板</button></div><details><summary>或者手动粘贴 JSON</summary><textarea id="seed-json" rows="4" placeholder="粘贴 bilibili 首页接口返回的 JSON"></textarea><button class="button outline" data-action="seed-paste">分析线索</button></details>${seedSuggestions.length ? `<p>选择要加入画像的线索（词语可能不准确）：</p><div class="interest-grid">${seedSuggestions.map(s => `<label class="topic ${profile.seed.includes(s) ? 'checked' : ''}"><input type="checkbox" data-seed="${esc(s)}" ${profile.seed.includes(s)?'checked':''}><span>${esc(s)}</span></label>`).join('')}</div>` : ''}${profile.seed.length ? `<p>已选线索：${profile.seed.map(esc).join('、')}</p>` : ''}</div></div><div class="dialog-footer"><span>画像仅保存在此设备</span><button class="button primary" data-action="finish-survey">保存并发现视频 ${icon('arrow')}</button></div></section></div>`;
}
function settings(): string {
  return `<div class="overlay" data-action="close-settings"><section class="dialog settings" role="dialog" aria-modal="true" aria-label="显示设置" data-stop><div class="dialog-head"><div><span class="eyebrow">DISPLAY SETTINGS</span><h2>显示设置</h2></div><button class="icon-button" data-action="close-settings" aria-label="关闭">${icon('close')}</button></div><div class="survey-body"><h3>界面主题</h3><div class="segmented" aria-label="界面主题"><button data-theme="one" aria-pressed="${theme==='one'}" class="${theme==='one'?'active':''}">直板</button><button data-theme="two" aria-pressed="${theme==='two'}" class="${theme==='two'?'active':''}">圆润</button></div><h3>明暗模式</h3><div class="segmented">${([['light','浅色'],['dark','深色'],['system','跟随系统']] as const).map(([id,label]) => `<button data-appearance="${id}" class="${appearance===id?'active':''}">${label}</button>`).join('')}</div><h3>主题色 <span id="hue-value">${hue}°</span></h3><input id="hue" type="range" min="0" max="360" step="1" value="${hue}"><h3>配色风格</h3><div class="palette-grid">${styleNames.map(([id,label]) => `<button data-style="${id}" class="${style===id?'active':''}"><span class="palette-dots">${paletteDots(id)}</span>${label}</button>`).join('')}</div><h3>配色规范</h3><div class="segmented"><button data-spec="2021" class="${spec==='2021'?'active':''}">MD3 2021</button><button data-spec="2025" class="${spec==='2025'?'active':''}">M3E 2025</button></div><h3>排序偏好</h3>${([['novelty','探索新内容'],['freshness','优先新投稿'],['diversity','UP 主多样性']] as const).map(([key,label])=>`<label class="weight-label">${label}<output>${weights[key].toFixed(2)}</output><input type="range" min="0" max="0.6" step="0.01" value="${weights[key]}" data-weight="${key}"></label>`).join('')}<p>当前使用 HCT / Material 动态配色，颜色与主题布局独立。</p></div></section></div>`;
}
function accountPanel(): string {
  return `<div class="overlay"><section class="dialog settings" role="dialog" aria-modal="true" aria-label="账号与搜索"><div class="dialog-head"><div><span class="eyebrow">ACCOUNT & SEARCH</span><h2>账号与搜索</h2></div><button class="icon-button" data-action="close-account" aria-label="关闭">${icon('close')}</button></div><div class="survey-body"><h3>bilibili 账号</h3><p>扫码后可以选择从关注列表导入 UP 主作为兴趣。账号仅保存在本次运行内。优先使用匿名搜索；已登录时按每批 30% 的概率尝试账号搜索，匿名搜索无结果也会尝试；最多每五分钟一次，结果可能个性化。其他来源不使用账号 Cookie。</p>${accountName ? `<p>已登录：${esc(accountName)}</p><div class="inline-actions"><button class="button outline" data-action="followings">读取关注列表</button><button class="button outline" data-action="logout">退出登录</button></div>` : `<button class="button outline" data-action="start-login">生成登录二维码</button>`}${qrImage ? `<div class="login-qr"><img src="${esc(qrImage)}" alt="使用 bilibili 手机客户端扫描的登录二维码"><p>${esc(loginMessage)}</p></div>` : `<p>${esc(loginMessage)}</p>`}${followedNames.length ? `<p>勾选要作为搜索兴趣的 UP 主：</p><div class="interest-grid">${followedNames.map(name => `<label class="topic"><input type="checkbox" data-followed="${esc(name)}"><span>${esc(name)}</span></label>`).join('')}</div><button class="button outline" data-action="import-followings">添加所选兴趣</button>` : ''}<h3>观看历史模型</h3><p>手动训练会读取最近最多 100 条 bilibili 观看记录及公开视频标签，训练结果保存在本机；需要登录且样本包含不同观看进度。训练后将用模型筛选少量 bilibili 官方推荐，每五分钟最多获取一次；标签和作者权重属于个人数据。</p><div class="inline-actions"><button class="button outline" data-action="train-wide-deep" ${wideDeepBusy ? 'disabled' : ''}>${wideDeepBusy ? '正在读取并训练…' : '用观看记录训练模型'}</button>${wideDeepModel ? '<button class="button outline" data-action="clear-wide-deep">删除本地模型</button>' : ''}</div><p>${wideDeepModel ? '已启用本地 Wide &amp; Deep 排序信号。' : '尚未训练历史模型。'}</p><h3>YouTube 首页推荐</h3><p>在浏览器登录 YouTube 并安装脚本，首页点击复制，然后在这里导入。数据仅保存在本次运行的内存；勾选的频道会成为搜索词并发送给 bilibili，以及启用时的 TinyFish。过滤名单并不完整。</p><div class="inline-actions"><a class="button outline" href="/userscript/youtube-feed-capture.user.js" download>下载脚本</a><button class="button outline" data-action="youtube-import">读取剪贴板</button></div>${youtubeVideos.length ? `<p>已导入 ${youtubeVideos.length} 条，勾选频道后加入画像：</p>${youtubeVideos.map(v => `<label class="topic"><input type="checkbox" data-youtube-channel="${esc(v.channel)}"><span>${esc(v.channel || '未知频道')} · ${esc(v.title)}</span></label><button class="text-button" data-action="youtube-open" data-youtube-id="${esc(v.id)}">在浏览器观看</button>`).join('')}<button class="button outline" data-action="youtube-add">添加所选频道</button>` : ''}<h3>TinySearch（可选）</h3><p>启用后会把每批最多四个兴趣搜索词发送给 TinyFish，仅使用公开搜索，不发送 bilibili Cookie。最多每十二小时搜索近期相关主题并自动加入最多四个关键词；搜索结果的日期和热度可能不准确。密钥只在本次运行保存在内存中。</p><label class="field-label" for="tiny-key">TinyFish API Key</label><input id="tiny-key" type="password" autocomplete="off" placeholder="输入密钥以启用"><div class="inline-actions"><button class="button outline" data-action="enable-tiny">启用搜索</button>${tinyfishEnabled ? '<button class="button outline" data-action="disable-tiny">关闭搜索</button>' : ''}</div><p>${tinyfishEnabled ? 'TinySearch 已启用。' : 'TinySearch 未启用。'}</p></div></section></div>`;
}
async function startLogin(): Promise<void> {
  const generation = ++loginGeneration;
  clearTimeout(loginTimer); qrImage = ''; loginMessage = '正在生成二维码…'; render();
  try {
    const result = await call<{url: string}>('AccountService.StartLogin');
    if (generation !== loginGeneration) return;
    const image = await QRCode.toDataURL(result.url, { width: 220, margin: 2 });
    if (generation !== loginGeneration || !accountOpen) return;
    qrImage = image;
    loginMessage = '请使用 bilibili 手机客户端扫码并确认'; render();
    const poll = async () => {
      if (generation !== loginGeneration || !accountOpen) return;
      try {
        const status = await call<{state: string; name?: string}>('AccountService.PollLogin');
        if (generation !== loginGeneration) return;
        if (status.state === 'logged-in') {
          accountName = status.name || '已登录'; qrImage = ''; loginMessage = ''; followedCreatorIDs.clear(); render();
          const request = ++followedIDsGeneration;
          void call<number[]>('AccountService.FollowedCreatorIDs').then(ids => {
            if (request === followedIDsGeneration && accountName) followedCreatorIDs = new Set(ids.filter(id => Number.isSafeInteger(id) && id > 0));
          }).catch(() => { if (request === followedIDsGeneration && accountName) notify('读取关注的 UP 主失败，相似内容降权可能包含关注的 UP 主'); });
          return;
        }
        if (status.state === 'expired') { qrImage = ''; loginMessage = '二维码已过期，请重新生成'; render(); return; }
        loginMessage = status.state === 'confirm' ? '已扫码，请在手机上确认' : '请使用 bilibili 手机客户端扫码并确认';
        const text = document.querySelector('.login-qr p'); if (text) text.textContent = loginMessage;
        loginTimer = setTimeout(() => { void poll(); }, 2500);
      } catch { qrImage = ''; loginMessage = '登录状态查询失败，请重试'; render(); }
    };
    loginTimer = setTimeout(() => { void poll(); }, 2500);
  } catch { if (generation === loginGeneration) { qrImage = ''; loginMessage = '无法生成二维码，请检查网络'; render(); } }
}
function trackImpression(video: Video): void {
  if (seenImpressions.has(video.id)) return;
  seenImpressions.add(video.id);
  const snapshot = { video: { ...video, interestMatch: computeInterest(video) }, terms: [...matchedInterests(video, selectedTerms()), ...contentTerms(video)] };
  impressionSnapshots.set(video.id, snapshot);
  recordBehavior(behavior, snapshot.terms, 'impression');
  document.querySelectorAll<HTMLElement>('[data-interest]').forEach(node => { const term = node.dataset.interest; if (term) node.textContent = `${term} · ${Math.round(interestPosterior(behavior, term) * 100)}%`; });
}
function observeCards(): void {
  visibilityObserver?.disconnect();
  for (const timer of visibilityTimers.values()) clearTimeout(timer);
  visibilityTimers.clear();
  if (showSaved || surveyOpen || settingsOpen || accountOpen || isLoading || document.hidden || !('IntersectionObserver' in window)) return;
  visibilityObserver = new IntersectionObserver(entries => {
    for (const entry of entries) {
      const prior = visibilityTimers.get(entry.target);
      if (!entry.isIntersecting || entry.intersectionRatio < .5) { if (prior) clearTimeout(prior); visibilityTimers.delete(entry.target); continue; }
      const id = (entry.target as HTMLElement).dataset.id;
      if (!id || seenImpressions.has(id) || prior) continue;
      visibilityTimers.set(entry.target, setTimeout(() => {
        visibilityTimers.delete(entry.target);
        const video = videos.find(v => v.id === id);
        if (video && entry.target.isConnected && !document.hidden && !surveyOpen && !settingsOpen && !accountOpen) trackImpression(video);
      }, 1000));
    }
  }, { threshold: [.5] });
  document.querySelectorAll('.video-card').forEach(card => visibilityObserver?.observe(card));
}
function render(): void {
  const previousScroll = window.scrollY;
  document.documentElement.classList.toggle('modal-open', surveyOpen || settingsOpen || accountOpen || dataConfirmation !== null);
  applyTheme(); app.innerHTML = shell() + (accountOpen ? accountPanel() : '') + (dataConfirmation ? `<div class="overlay"><section class="dialog settings" role="alertdialog" aria-modal="true" aria-label="确认数据操作"><div class="dialog-head"><h2>${dataConfirmation === 'restore' ? '还原本机数据？' : '清除本机数据？'}</h2></div><div class="survey-body"><p>${dataConfirmation === 'restore' ? '备份将替换当前的兴趣画像、反馈、模型、收藏、屏蔽名单、缓存和设置。' : '兴趣画像、反馈、模型、收藏、屏蔽名单、缓存和设置都将被清除。'}当前账号会退出，搜索密钥会从内存移除。</p><div class="inline-actions"><button class="button outline" data-action="cancel-data" ${dataBusy ? 'disabled' : ''}>取消</button><button class="button primary" data-action="confirm-data" ${dataBusy ? 'disabled' : ''}>${dataBusy ? '正在处理…' : '确认'}</button></div></div></section></div>` : '');
  const dataControls = `<section class="blocked-creators"><h3>数据管理</h3><p>导出包含本机兴趣、反馈、收藏、模型和设置；备份不包含登录 Cookie 或搜索密钥，请妥善保管。</p><div class="inline-actions"><button class="button outline" data-action="export-data" ${dataBusy ? 'disabled' : ''}>导出数据</button><button class="button outline" data-action="import-data" ${dataBusy ? 'disabled' : ''}>还原数据</button><button class="button outline" data-action="clear-data" ${dataBusy ? 'disabled' : ''}>清除数据</button></div></section>`;
  document.querySelector('.dialog[aria-label="显示设置"] .survey-body')?.insertAdjacentHTML('beforeend', dataControls);
  if (!profile.completed) document.querySelector('.dialog[aria-label="兴趣调研"] .survey-body')?.insertAdjacentHTML('afterbegin', dataControls);
  document.querySelector('.topbar-actions')?.insertAdjacentHTML('afterbegin', `<button class="layout-toggle" data-action="account">${accountName ? '账号' : '登录'}</button>`);
  document.querySelector('.dialog[aria-label="显示设置"] .survey-body')?.insertAdjacentHTML('beforeend', `<section class="blocked-creators"><h3>选词黑名单</h3><p>从视频标题或 UP 主名称中选择的文字保存在本机。</p>${selectedBlacklist.length ? selectedBlacklist.map((term, index) => `<div class="blocked-creator"><span>${esc(term)}</span><button class="quiet-button" data-action="remove-blacklist-term" data-index="${index}">移除</button></div>`).join('') : '<p>暂无选词黑名单。</p>'}</section>`);
  document.querySelector('.dialog[aria-label="账号与搜索"] .survey-body')?.insertAdjacentHTML('beforeend', `<section class="blocked-creators"><h3>已屏蔽的 UP 主</h3><p>屏蔽名单保存在本机，相似内容会在新推荐中适当降权。</p>${creatorPreferences.blocked.length ? creatorPreferences.blocked.map(creator => `<div class="blocked-creator"><span>${esc(creator.name)} · ${creator.id}</span><button class="quiet-button" data-action="unblock-creator" data-creator-id="${creator.id}">解除屏蔽</button></div>`).join('') : '<p>暂无屏蔽的 UP 主。</p>'}</section>`);
  if (window.scrollY !== previousScroll) window.scrollTo(0, previousScroll);
  observeCards();
  loadObserver?.disconnect();
  const sentinel = document.querySelector('#load-more');
  if (sentinel && !autoLoadStopped && !isLoading && !surveyOpen && !settingsOpen && !accountOpen && 'IntersectionObserver' in window) {
    loadObserver = new IntersectionObserver(entries => { if (entries.some(entry => entry.isIntersecting)) void discover(true); }, { rootMargin: '400px' });
    loadObserver.observe(sentinel);
  }
}
document.addEventListener('visibilitychange', observeCards);
function storeSurveyFields(): void {
  const custom = document.querySelector<HTMLTextAreaElement>('#custom');
  const excluded = document.querySelector<HTMLTextAreaElement>('#excluded');
  const length = document.querySelector<HTMLSelectElement>('#length');
  const depth = document.querySelector<HTMLSelectElement>('#depth');
  if (custom) profile.custom = custom.value;
  if (excluded) profile.excluded = excluded.value;
  if (length) profile.length = length.value;
  if (depth) profile.depth = depth.value;
}
function inferSeeds(raw: unknown): void {
  storeSurveyFields();
  const feed = normalizebilibiliResponse(raw).videos;
  if (!feed.length) { notify('没有找到可分析的视频，请检查导入的 JSON'); return; }
  const counts = new Map<string, number>();
  const segmenter = new Intl.Segmenter('zh-CN', { granularity: 'word' });
  const stop = new Set(['一个','这个','什么','如何','视频','真的','我们','你们','他们','我的','你的','可以','不是','没有','为什么','到底','自己','如何','开始','今天','最新','这些','推荐']);
  for (const v of feed) {
    const words = new Set(Array.from(segmenter.segment(v.title), part => part.isWordLike ? part.segment.toLowerCase() : '').filter(w => w.length >= 2 && w.length <= 12 && !stop.has(w) && !/^\d+$/.test(w)));
    for (const word of words) counts.set(word, (counts.get(word) || 0) + 1);
  }
  seedSuggestions = [...counts].filter(([,count]) => count >= 2).sort((a,b) => b[1]-a[1]).slice(0,24).map(([word]) => word);
  render();
  notify(seedSuggestions.length ? `已从 ${feed.length} 个标题提取线索，请自行选择` : '未找到重复的兴趣线索，请手动填写');
}
async function discover(append = false): Promise<void> {
  if (isLoading) return;
  const all = selectedTerms();
  if (!all.length) { surveyOpen = true; render(); notify('请先选择或填写兴趣'); return; }
  const offset = profile.rotation % all.length;
  const selected = Array.from({ length: Math.min(6, all.length) }, (_, i) => all[(offset + i) % all.length]);
  const suffix = profile.depth === 'deep' ? ' 分析' : profile.depth === 'intro' ? ' 入门' : '';
  const terms = selected.map(t => t + suffix);
  isLoading = true; errorText = ''; showSaved = false; render();
  void refreshHotKeywords();
  try {
    const result = await call<Discovery>('DiscoveryService.Discover', terms, 1 + (profile.round % 50));
    let official: unknown[] = [];
    if (accountName && wideDeepModel && Date.now() - lastOfficialFetch >= 5 * 60_000) {
      lastOfficialFetch = Date.now();
      try { const supplemental = await call<{ videos: unknown[] }>('AccountService.RecommendWideDeep', wideDeepModel, 2); official = supplemental.videos ?? []; }
      catch { result.warnings = [...(result.warnings ?? []), '官方推荐候选暂不可用']; }
    }
    const prior = new Set((append ? videos : []).map(v => v.id));
    const next = normalizebilibiliResponse({ ...result, videos: [...result.videos, ...official] }).videos.filter(v => { if (!allowedVideo(v) || prior.has(v.id)) return false; prior.add(v.id); return true; });
    result.videos = [...result.videos, ...official];
    profile.rotation = (offset + selected.length) % all.length; profile.round++;
    if (!append) { videos = []; feedOrder = []; seenImpressions = new Set(); seenClicks = new Set(); impressionSnapshots = new Map(); }
    videos = [...videos, ...next];
    try { await scoreWideDeep(next); } catch { errorText = '本地模型评分失败，使用现有排序。'; }
    emptyBatches = next.length ? 0 : emptyBatches + 1;
    autoLoadStopped = emptyBatches >= 2;
    cached = append && cached ? { ...result, videos: [...cached.videos, ...result.videos] } : result;
    save('manyou-profile-v1', profile); save('manyou-discovery-v1', cached);
    errorText = result.warnings?.length ? `部分来源不可用：${result.warnings.join('；')}` : '';
    if (!next.length) errorText = '本批没有新的完整视频，可继续尝试加载。';
    if (!append && next.length) notify(`发现 ${next.length} 个视频`);
  } catch (e) { autoLoadStopped = true; errorText = e instanceof Error ? e.message : String(e); }
  finally { isLoading = false; render(); }
}
function feedbackFor(video: Video, type: 'like'|'hide'): void {
  if ((type === 'like' && feedback.liked.includes(video.id)) || (type === 'hide' && feedback.hidden.includes(video.id))) return;
  const terms = [...new Set([...(impressionSnapshots.get(video.id)?.terms ?? [...matchedInterests(video, selectedTerms()), ...contentTerms(video)]), ...tagTerms(video.tags ?? [])])];
  const matched = impressionSnapshots.get(video.id)?.video ?? { ...video, interestMatch: computeInterest(video) };
  const label = type === 'like' ? 1 : 0;
  // Train with features from before applying this vote, to avoid label leakage.
  model = trainNeural(matched, label, feedback, model);
  recordBehavior(behavior, terms, label ? 'like' : 'dislike');
  if (label) { feedback.liked.push(video.id); if (video.creatorId) feedback.likedCreators[String(video.creatorId)] = (feedback.likedCreators[String(video.creatorId)] || 0) + 1; }
  else { feedback.hidden.push(video.id); if (video.creatorId) feedback.dislikedCreators[String(video.creatorId)] = (feedback.dislikedCreators[String(video.creatorId)] || 0) + .5; }
  saveFeedback(feedback); render();
  if (type === 'hide' && !(video.tags?.length) && /^BV[0-9A-Za-z]{10}$/.test(video.bvid)) {
    void call<string[]>('DiscoveryService.VideoTags', video.bvid).then(tags => {
      if (!Array.isArray(tags) || !tags.length) { notify('未能获取该视频的 B 站标签，已记录其他不感兴趣反馈'); return; }
      recordBehavior(behavior, tagTerms(tags.filter((tag): tag is string => typeof tag === 'string')), 'dislike');
    }).catch(() => notify('未能获取该视频的 B 站标签，已记录其他不感兴趣反馈'));
  }
}
app.addEventListener('change', event => {
  const el = event.target as HTMLInputElement;
  if (el.dataset.topic) { storeSurveyFields(); profile.topics = el.checked ? [...new Set([...profile.topics, el.dataset.topic])] : profile.topics.filter(t => t !== el.dataset.topic); el.closest('.topic')?.classList.toggle('checked', el.checked); }
  if (el.dataset.seed) { storeSurveyFields(); profile.seed = el.checked ? [...new Set([...profile.seed, el.dataset.seed])] : profile.seed.filter(s => s !== el.dataset.seed); el.closest('.topic')?.classList.toggle('checked', el.checked); }
  if (el.dataset.followed) el.closest('.topic')?.classList.toggle('checked', el.checked);
});
app.addEventListener('input', event => {
  const el = event.target as HTMLInputElement;
  if (el.id === 'search') { query = el.value; const target = document.querySelector('#results'); if (target) target.innerHTML = results(); observeCards(); }
  if (el.id === 'hue') { hue = Number(el.value); save('manyou-hue-v3', hue); applyTheme(); const label = document.querySelector('#hue-value'); if (label) label.textContent = `${hue}°`; document.querySelectorAll<HTMLElement>('[data-style]').forEach(button => { const dots = button.querySelector('.palette-dots'); if (dots) dots.innerHTML = paletteDots(button.dataset.style as Style); }); }
  if (el.dataset.weight) { weights[el.dataset.weight as keyof RankWeights] = Number(el.value); save('manyou-weights-v3', weights); const output = el.parentElement?.querySelector('output'); if (output) output.textContent = Number(el.value).toFixed(2); }
});
app.addEventListener('dragstart', event => {
  const cover = (event.target as Element).closest<HTMLAnchorElement>('a.cover');
  if (!cover || !event.dataTransfer) return;
  event.dataTransfer.clearData();
  event.dataTransfer.setData('text/uri-list', cover.href);
  event.dataTransfer.setData('text/plain', cover.href);
  event.dataTransfer.setData('text/html', `<a href="${esc(cover.href)}">${esc(cover.closest('.video-card')?.querySelector('.video-title')?.textContent || cover.href)}</a>`);
  event.dataTransfer.effectAllowed = 'link';
});
let blacklistMenu: HTMLButtonElement | null = null;
let selectedBlacklistTerm = '';
let blacklistMenuPressed = false;
let lastSelectionWasTouch = false;
function closeBlacklistMenu(): void { blacklistMenu?.remove(); blacklistMenu = null; selectedBlacklistTerm = ''; }
function blacklistSelection(): { term: string; range: Range; field: Element } | null {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || !selection.rangeCount || !selection.anchorNode || !selection.focusNode) return null;
  const node = selection.anchorNode instanceof Element ? selection.anchorNode : selection.anchorNode.parentElement;
  const field = node?.closest('.video-title, .creator-name');
  const term = selection.toString().trim();
  if (!field || !app.contains(field) || !field.contains(selection.focusNode) || !term) return null;
  return { term, range: selection.getRangeAt(0), field };
}
function updateBlacklistMenu(point?: { x: number; y: number }): boolean {
  const selected = blacklistSelection();
  if (!selected) { if (!blacklistMenuPressed) closeBlacklistMenu(); return false; }
  selectedBlacklistTerm = selected.term;
  if (!blacklistMenu) {
    const button = document.createElement('button');
    button.className = 'blacklist-menu'; button.type = 'button';
    button.addEventListener('pointerdown', event => { blacklistMenuPressed = true; if (event.pointerType === 'mouse') event.preventDefault(); });
    button.addEventListener('pointercancel', () => { blacklistMenuPressed = false; closeBlacklistMenu(); });
    button.addEventListener('click', () => {
      const term = selectedBlacklistTerm;
      blacklistMenuPressed = false;
      if (!term) return;
      if (!selectedBlacklist.some(s => s.toLocaleLowerCase() === term.toLocaleLowerCase())) selectedBlacklist.push(term);
      save('bilitoka-selected-blacklist-v1', selectedBlacklist); closeBlacklistMenu(); window.getSelection()?.removeAllRanges(); render(); notify(`已屏蔽：${term}`);
    });
    document.body.append(button);
    blacklistMenu = button;
  }
  blacklistMenu.textContent = `将“${selected.term}”加入黑名单`;
  const rect = selected.range.getBoundingClientRect();
  const viewport = window.visualViewport;
  const rootStyle = getComputedStyle(document.documentElement);
  const inset = (side: string) => Number.parseFloat(rootStyle.getPropertyValue(`--safe-${side}`)) || 0;
  const left = (viewport?.offsetLeft ?? 0) + inset('left') + 8;
  const top = (viewport?.offsetTop ?? 0) + inset('top') + 8;
  const right = (viewport?.offsetLeft ?? 0) + (viewport?.width ?? innerWidth) - inset('right') - 8;
  const bottom = (viewport?.offsetTop ?? 0) + (viewport?.height ?? innerHeight) - inset('bottom') - 8;
  const x = point?.x ?? rect.left + rect.width / 2 - blacklistMenu.offsetWidth / 2;
  const y = point?.y ?? (rect.top >= top + blacklistMenu.offsetHeight + 20 ? rect.top - blacklistMenu.offsetHeight - 20 : rect.bottom + 28);
  blacklistMenu.style.left = `${Math.max(left, Math.min(x, right - blacklistMenu.offsetWidth))}px`;
  blacklistMenu.style.top = `${Math.max(top, Math.min(y, bottom - blacklistMenu.offsetHeight))}px`;
  return true;
}
app.addEventListener('contextmenu', event => {
  const field = (event.target as Element).closest('.video-title, .creator-name');
  if (field && field === blacklistSelection()?.field && updateBlacklistMenu(lastSelectionWasTouch ? undefined : { x: event.clientX, y: event.clientY })) event.preventDefault();
});
document.addEventListener('selectionchange', () => {
  if (blacklistMenu || lastSelectionWasTouch || window.matchMedia('(any-pointer: coarse)').matches) updateBlacklistMenu();
});
window.addEventListener('scroll', () => { if (blacklistMenu) updateBlacklistMenu(); }, { passive: true });
window.visualViewport?.addEventListener('resize', () => { if (blacklistMenu) updateBlacklistMenu(); });
document.addEventListener('pointerdown', event => {
  if (event.target === blacklistMenu) return;
  lastSelectionWasTouch = event.pointerType === 'touch';
  blacklistMenuPressed = false;
  if (blacklistMenu) closeBlacklistMenu();
});
document.addEventListener('pointerup', () => { if (blacklistMenuPressed) setTimeout(() => { blacklistMenuPressed = false; }, 500); });
document.addEventListener('keydown', event => { if (event.key === 'Escape') closeBlacklistMenu(); });
async function manageData(action: 'export-data' | 'import-data' | 'confirm-data'): Promise<void> {
  if (dataBusy) return;
  if (isLoading || wideDeepBusy || hotSearchBusy) { notify('请等待当前搜索或训练完成后再管理数据'); return; }
  dataBusy = true; render();
  try {
    if (action === 'export-data') {
      const saved = await call<boolean>('DiscoveryService.ExportData', JSON.stringify(createBackup(localStorage), null, 2));
      if (saved) notify('数据已导出');
    } else if (action === 'import-data') {
      const text = await call<string>('DiscoveryService.ImportData');
      if (text) { pendingBackup = parseBackup(text); dataConfirmation = 'restore'; }
    } else {
      loginGeneration++; followedIDsGeneration++; clearTimeout(loginTimer);
      await call('AccountService.Logout');
      accountName = ''; followedNames = []; followedCreatorIDs.clear(); qrImage = ''; loginMessage = '';
      await call('DiscoveryService.SetSearchKey', '');
      tinyfishEnabled = false;
      replaceBackup(localStorage, dataConfirmation === 'restore' ? pendingBackup : null);
      window.location.reload();
      return;
    }
  } catch (error) {
    notify(`数据操作失败：${error instanceof Error ? error.message : String(error)}`);
  } finally { dataBusy = false; render(); }
}

app.addEventListener('click', event => {
  const target = (event.target as HTMLElement).closest<HTMLElement>('button,a,[data-action]');
  if (!target) return;
  if (target.dataset.theme === 'one' || target.dataset.theme === 'two') { const next = target.dataset.theme; const scroll = target.closest('.survey-body')?.scrollTop ?? 0; const change = () => { theme = next; save('manyou-layout', theme); render(); const body = document.querySelector<HTMLElement>('.settings .survey-body'); if (body) body.scrollTop = scroll; }; if (document.startViewTransition && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) document.startViewTransition(change); else change(); return; }
  if (target.dataset.appearance) { appearance = target.dataset.appearance as Mode; save('manyou-appearance', appearance); render(); return; }
  if (target.dataset.style) { style = target.dataset.style as Style; save('manyou-style', style); render(); return; }
  if (target.dataset.spec) { spec = target.dataset.spec as '2021'|'2025'; save('manyou-spec', spec); render(); return; }
  const action = target.dataset.action;
  if (dataBusy) return;
  if (dataConfirmation && action !== 'confirm-data' && action !== 'cancel-data') return;
  if (action === 'cancel-data') { dataConfirmation = null; pendingBackup = null; render(); return; }
  if (action === 'clear-data') { dataConfirmation = 'clear'; pendingBackup = null; render(); return; }
  if (action === 'export-data' || action === 'import-data' || action === 'confirm-data') { void manageData(action); return; }
  if (action === 'account') { accountOpen = true; render(); return; }
  if (action === 'close-account') { accountOpen = false; loginGeneration++; clearTimeout(loginTimer); qrImage = ''; render(); return; }
  if (action === 'youtube-import') { void navigator.clipboard.readText().then(text => importYouTube(JSON.parse(text))).catch(() => notify('无法导入 YouTube 推荐，请先在浏览器复制')); return; }
  if (action === 'youtube-add') { const names = [...document.querySelectorAll<HTMLInputElement>('[data-youtube-channel]:checked')].map(el => el.dataset.youtubeChannel || '').filter(Boolean); profile.seed = [...new Set([...profile.seed, ...names])]; save('manyou-profile-v1', profile); notify(`已添加 ${names.length} 个频道`); return; }
  if (action === 'youtube-open') { void call('DiscoveryService.OpenYouTube', target.dataset.youtubeId).catch(() => notify('无法打开系统浏览器')); return; }
  if (action === 'train-wide-deep') { void trainWideDeep(); return; }
  if (action === 'clear-wide-deep') { wideDeepModel = null; wideDeepScores.clear(); try { localStorage.removeItem('bilitoka-wide-deep-v1'); } catch { notify('无法删除本地模型'); return; } render(); return; }
  if (action === 'start-login') { void startLogin(); return; }
  if (action === 'logout') { void call('AccountService.Logout').then(() => { loginGeneration++; followedIDsGeneration++; accountName = ''; followedNames = []; followedCreatorIDs.clear(); loginMessage = ''; render(); }).catch(() => notify('退出失败')); return; }
  if (action === 'remove-blacklist-term') { const index = Number(target.dataset.index); if (Number.isInteger(index) && index >= 0 && index < selectedBlacklist.length) { selectedBlacklist.splice(index, 1); save('bilitoka-selected-blacklist-v1', selectedBlacklist); render(); notify('已移除黑名单词'); } return; }
  if (action === 'unblock-creator') { const id = Number(target.dataset.creatorId); if (Number.isSafeInteger(id) && id > 0) { unblockCreator(creatorPreferences, id); render(); notify('已解除屏蔽'); } return; }
  if (action === 'followings') { void call<string[]>('AccountService.FollowedCreators').then(names => { followedNames = names; render(); if (!names.length) notify('没有读取到关注的 UP 主'); }).catch(() => notify('读取关注列表失败')); return; }
  if (action === 'import-followings') { const names = [...document.querySelectorAll<HTMLInputElement>('[data-followed]:checked')].map(input => input.dataset.followed!).filter(Boolean); profile.seed = [...new Set([...profile.seed, ...names])]; save('manyou-profile-v1', profile); followedNames = []; render(); notify(`已添加 ${names.length} 个兴趣`); return; }
  if (action === 'enable-tiny' || action === 'disable-tiny') { const input = document.querySelector<HTMLInputElement>('#tiny-key'); const key = action === 'enable-tiny' ? input?.value.trim() || '' : ''; if (action === 'enable-tiny' && !key) { notify('请填写 TinyFish API Key'); return; } void call('DiscoveryService.SetSearchKey', key).then(() => { tinyfishEnabled = Boolean(key); render(); if (tinyfishEnabled) void refreshHotKeywords(); }).catch(() => notify('搜索配置失败')); return; }
  if (action === 'home' || action === 'saved') { showSaved = action === 'saved'; render(); }
  if (action === 'survey') { surveyOpen = true; render(); }
  if (action === 'close-survey') { storeSurveyFields(); surveyOpen = false; render(); }
  if (action === 'settings') { settingsOpen = true; render(); }
  if (action === 'close-settings') { if ((event.target as HTMLElement).closest('[data-stop]') && target === event.target && target.classList.contains('overlay')) return; settingsOpen = false; render(); }
  if (action === 'finish-survey') { storeSurveyFields(); if (!profile.topics.length) { notify('请至少选择一个细分兴趣方向'); return; } if (profile.custom.split(/\r?\n/).filter(line => line.trim()).length < 5 || profile.excluded.split(/\r?\n/).filter(line => line.trim()).length < 5) { notify('“更细一点”的两个输入框都需要至少五个非空行'); return; } profile.completed = true; save('manyou-profile-v1', profile); surveyOpen = false; void discover(); }
  if (action === 'discover') { autoLoadStopped = false; emptyBatches = 0; void discover(); }
  if (action === 'more') { autoLoadStopped = false; emptyBatches = 0; void discover(true); }
  if (action === 'seed-paste') { const input = document.querySelector<HTMLTextAreaElement>('#seed-json'); try { inferSeeds(JSON.parse(input?.value || '')); } catch { notify('请输入有效的 bilibili JSON'); } }
  if (action === 'seed-clipboard') void navigator.clipboard.readText().then(t => inferSeeds(JSON.parse(t))).catch(() => notify('无法读取剪贴板，请手动粘贴 JSON'));
  const id = target.closest<HTMLElement>('[data-id]')?.dataset.id;
  const video = videos.find(v => v.id === id) ?? read<Video[]>('manyou-saved-videos-v1', []).find(v => v.id === id);
  if (!video) return;
  if (action === 'open-video') {
    event.preventDefault();
    const selection = window.getSelection();
    if (target.classList.contains('video-title') && selection && !selection.isCollapsed && selection.anchorNode && target.contains(selection.anchorNode)) return;
    if (!/^BV[0-9A-Za-z]{10}$/.test(video.bvid)) { notify('视频地址无效'); return; }
    void call('DiscoveryService.OpenVideo', `https://www.bilibili.com/video/${video.bvid}`).catch(() => notify('无法打开系统浏览器'));
  }
  if (action === 'open-video' && !showSaved && !seenClicks.has(video.id)) {
    // A click before the one-second timer is itself evidence of visibility.
    trackImpression(video);
    const snapshot = impressionSnapshots.get(video.id)!;
    if (video.reason.startsWith('随机探索') && matchedInterests(video, selectedTerms()).length === 0 && 'Segmenter' in Intl) {
      const stop = new Set(['视频','一个','这个','我们','你们','他们','什么','怎么','真的','今天','为什么','可以','不要','如何']);
      const segmenter = new Intl.Segmenter('zh-CN', { granularity: 'word' });
      const discovered = [...new Set(Array.from(segmenter.segment(video.title), part => part.isWordLike ? part.segment.trim() : '').filter(word => word.length >= 2 && word.length <= 12 && !stop.has(word) && !/^\d+$/.test(word)))].slice(0, 2);
      const added = discovered.filter(term => !profile.seed.includes(term)).slice(0, Math.max(0, 40 - profile.seed.length));
      profile.seed = [...profile.seed, ...added];
      snapshot.terms.push(...added);
      if (added.length) { recordBehavior(behavior, added, 'impression'); save('manyou-profile-v1', profile); }
    }
    seenClicks.add(video.id);
    recordBehavior(behavior, snapshot.terms, 'click');
    model = trainNeural(snapshot.video, 1, feedback, model);
    setTimeout(() => { if (!surveyOpen && !settingsOpen && !isLoading) render(); }, 300);
  }
  if (action === 'block-creator') { blockCreator(creatorPreferences, video); if (feedback.hidden.includes(video.id)) render(); else feedbackFor(video, 'hide'); notify(`已屏蔽 UP 主并标记不感兴趣：${video.creator}`); return; }
  if (action === 'like' || action === 'hide') feedbackFor(video, action);
  if (action === 'save') { const ids = read<string[]>('manyou-saved-v3', []); const savedVideos = read<Video[]>('manyou-saved-videos-v1', []); const removing = ids.includes(video.id); save('manyou-saved-v3', removing ? ids.filter(x => x !== video.id) : [...ids,video.id]); save('manyou-saved-videos-v1', removing ? savedVideos.filter(v => v.id !== video.id) : [...savedVideos.filter(v => v.id !== video.id), video]); render(); }
});
void (async () => { try { const response = await fetch('/feed-ranker.wasm'); if (!response.ok) throw new Error('WASM 不可用'); const result = await WebAssembly.instantiate(await response.arrayBuffer()); wasm = result.instance.exports.score as Ranker; render(); } catch { notify('WASM 加载失败，目前按兴趣匹配排序'); } })();
void scoreWideDeep(videos).then(() => render()).catch(() => notify('本地历史模型不可用'));
render();
