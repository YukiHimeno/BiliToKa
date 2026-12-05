// Only app-owned persistent data is included; account sessions and API keys
// live in the Go process and are intentionally never part of a backup.
export const backupKeys = [
  'manyou-profile-v1', 'manyou-behavior-v1', 'manyou-feedback-v2', 'manyou-mlp-v2',
  'manyou-saved-v3', 'manyou-saved-videos-v1', 'manyou-discovery-v1',
  'manyou-layout', 'manyou-appearance', 'manyou-style', 'manyou-spec', 'manyou-hue-v3', 'manyou-weights-v3',
  'bilitoka-blocked-creators-v1', 'bilitoka-selected-blacklist-v1', 'bilitoka-wide-deep-v1', 'bilitoka-hot-search-at',
] as const;
export type Backup = { format: 'bilitoka-backup'; version: 1; data: Record<string, unknown> };
const keys = new Set<string>(backupKeys);
type Check = (value: unknown) => boolean;
const object = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
const string: Check = value => typeof value === 'string';
const number: Check = value => typeof value === 'number' && Number.isFinite(value);
const boolean: Check = value => typeof value === 'boolean';
const array = (check: Check): Check => value => Array.isArray(value) && value.every(check);
const record = (check: Check): Check => value => object(value) && Object.values(value).every(check);
const shape = (required: Record<string, Check>, optional: Record<string, Check> = {}): Check => value =>
  object(value) && Object.entries(required).every(([key, check]) => Object.hasOwn(value, key) && check(value[key])) &&
  Object.entries(optional).every(([key, check]) => !Object.hasOwn(value, key) || check(value[key]));
const strings = array(string);
const matrix = (rows: number, columns: number): Check => value =>
  Array.isArray(value) && value.length === rows && value.every(row => Array.isArray(row) && row.length === columns && row.every(number));
const vector = (length: number): Check => value => Array.isArray(value) && value.length === length && value.every(number);
const video = shape({
  id: string, aid: number, bvid: string, cid: number, title: string, creator: string, creatorId: number,
  avatar: string, cover: string, duration: string, durationSeconds: number, views: number, danmaku: number,
  likes: number, coins: number, favorites: number, publishedAt: number, published: string, reason: string,
  followed: boolean, trackId: string, freshness: number, popularity: number, engagement: number, novelty: number,
}, { interestMatch: number, wideDeepScore: number, creatorPenalty: number, tagPenalty: number, category: string, tags: strings });
const validators: Record<string, Check> = {
  'manyou-profile-v1': shape({}, { topics: strings, custom: string, excluded: string, depth: string, length: string, seed: strings, completed: boolean, rotation: number, round: number, topicFeedback: record(number) }),
  'manyou-behavior-v1': shape({ topics: record(shape({ impressions: number, clicks: number, likes: number, dislikes: number })) }),
  'manyou-feedback-v2': shape({}, { liked: strings, hidden: strings, likedCreators: record(number), dislikedCreators: record(number) }),
  'manyou-mlp-v2': shape({ input: matrix(6, 7), hiddenBias: vector(6), output: vector(6), outputBias: number }),
  'manyou-saved-v3': strings,
  'manyou-saved-videos-v1': array(video),
  // Go can encode an empty slice as null; the discovery normalizer accepts it.
  'manyou-discovery-v1': shape({ fetchedAt: string, terms: value => value === null || strings(value), videos: value => value === null || array(object)(value) }, { warnings: strings }),
  'manyou-layout': string, 'manyou-appearance': string, 'manyou-style': string, 'manyou-spec': string,
  'manyou-hue-v3': number,
  'manyou-weights-v3': shape({ novelty: number, freshness: number, diversity: number }),
  'bilitoka-blocked-creators-v1': shape({ blocked: array(shape({ id: number, name: string, features: strings })) }),
  'bilitoka-selected-blacklist-v1': strings,
  'bilitoka-wide-deep-v1': shape({ version: number, samples: number, positives: number, wide: record(number), input: matrix(8, 32), hiddenBias: vector(8), output: vector(8), bias: number }),
  'bilitoka-hot-search-at': number,
};

export function createBackup(storage: Storage): Backup {
  const data: Record<string, unknown> = {};
  for (const key of backupKeys) {
    const value = storage.getItem(key);
    if (value !== null) data[key] = JSON.parse(value);
  }
  return { format: 'bilitoka-backup', version: 1, data };
}

export function parseBackup(text: string): Backup {
  if (text.length > 16 * 1024 * 1024) throw new Error('备份文件过大');
  const backup: unknown = JSON.parse(text);
  if (!backup || typeof backup !== 'object' || Array.isArray(backup)) throw new Error('备份格式无效');
  const candidate = backup as Record<string, unknown>;
  if (candidate.format !== 'bilitoka-backup' || candidate.version !== 1 || !candidate.data || typeof candidate.data !== 'object' || Array.isArray(candidate.data)) throw new Error('备份格式或版本不受支持');
  const data = candidate.data as Record<string, unknown>;
  for (const [key, value] of Object.entries(data)) {
    if (!keys.has(key)) throw new Error('备份包含不支持的数据项');
    if (!validators[key](value)) throw new Error('备份数据格式无效');
  }
  return { format: 'bilitoka-backup', version: 1, data };
}

// Replace only this app's keys. Roll back if the browser rejects a write.
export function replaceBackup(storage: Storage, backup: Backup | null): void {
  const previous = new Map(backupKeys.map(key => [key, storage.getItem(key)]));
  try {
    for (const key of backupKeys) {
      if (backup && Object.hasOwn(backup.data, key)) storage.setItem(key, JSON.stringify(backup.data[key]));
      else storage.removeItem(key);
    }
  } catch (error) {
    for (const [key, value] of previous) {
      try { if (value === null) storage.removeItem(key); else storage.setItem(key, value); } catch { /* storage itself is unavailable */ }
    }
    throw error;
  }
}
