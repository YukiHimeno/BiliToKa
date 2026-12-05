import assert from 'node:assert/strict';
import { backupKeys, createBackup, parseBackup, replaceBackup } from '../src/data-backup.ts';

class MemoryStorage {
  values = new Map();
  failKey = null;
  failOperation = null;
  getItem(key) { return this.values.get(key) ?? null; }
  setItem(key, value) { this.maybeFail('set', key); this.values.set(key, String(value)); }
  removeItem(key) { this.maybeFail('remove', key); this.values.delete(key); }
  maybeFail(operation, key) {
    if (this.failOperation === operation && this.failKey === key) {
      this.failOperation = null;
      throw new Error('storage failure');
    }
  }
}
const vector = n => Array(n).fill(0.5);
const matrix = (rows, columns) => Array.from({ length: rows }, () => vector(columns));
const video = {
  id: 'BV123', aid: 1, bvid: 'BV123', cid: 2, title: 'title', creator: 'creator', creatorId: 3,
  avatar: '', cover: '', duration: '1:00', durationSeconds: 60, views: 10, danmaku: 1, likes: 2,
  coins: 3, favorites: 4, publishedAt: 5, published: 'today', reason: '', followed: false, trackId: '',
  freshness: 0.5, popularity: 0.5, engagement: 0.5, novelty: 0.5, tags: ['tag'], category: 'category',
};
const data = {
  'manyou-profile-v1': { topics: ['动画'], custom: '', excluded: '', depth: 'any', length: 'any', seed: [], completed: true, rotation: 1, round: 2, topicFeedback: { 动画: 1 } },
  'manyou-behavior-v1': { topics: { 动画: { impressions: 2, clicks: 1, likes: 0, dislikes: 0 } } },
  'manyou-feedback-v2': { liked: ['BV123'], hidden: [], likedCreators: { 3: 1 }, dislikedCreators: {} },
  'manyou-mlp-v2': { input: matrix(6, 7), hiddenBias: vector(6), output: vector(6), outputBias: 0 },
  'manyou-saved-v3': ['BV123'], 'manyou-saved-videos-v1': [video],
  'manyou-discovery-v1': { fetchedAt: '2026-01-01', terms: ['动画'], videos: [{ bvid: 'BV123', owner: { name: 'creator' } }] },
  'manyou-layout': 'one', 'manyou-appearance': 'system', 'manyou-style': 'tonalSpot', 'manyou-spec': '2025', 'manyou-hue-v3': 80,
  'manyou-weights-v3': { novelty: 0.14, freshness: 0.12, diversity: 0.2 },
  'bilitoka-blocked-creators-v1': { blocked: [{ id: 3, name: 'creator', features: ['tag:动画'] }] },
  'bilitoka-selected-blacklist-v1': ['广告'],
  'bilitoka-wide-deep-v1': { version: 1, samples: 5, positives: 2, wide: { 'a:3': 0.2 }, input: matrix(8, 32), hiddenBias: vector(8), output: vector(8), bias: 0 },
  'bilitoka-hot-search-at': 100,
};
assert.deepEqual(Object.keys(data).sort(), [...backupKeys].sort());
const storage = new MemoryStorage();
for (const [key, value] of Object.entries(data)) storage.setItem(key, JSON.stringify(value));
storage.setItem('unrelated', 'keep');
const exported = createBackup(storage);
assert.deepEqual(parseBackup(JSON.stringify(exported)), exported, 'own export must round-trip');
const nullableDiscovery = structuredClone(exported);
nullableDiscovery.data['manyou-discovery-v1'] = { fetchedAt: '', terms: null, videos: null };
assert.deepEqual(parseBackup(JSON.stringify(nullableDiscovery)), nullableDiscovery);
assert.doesNotThrow(() => parseBackup(JSON.stringify({ ...exported, data: { 'manyou-profile-v1': {}, 'manyou-feedback-v2': {} } })));

const badValues = [
  ['manyou-profile-v1', { topics: [null] }],
  ['manyou-profile-v1', { topicFeedback: { x: {} } }],
  ['manyou-behavior-v1', { topics: { x: null } }],
  ['manyou-behavior-v1', { topics: { x: { impressions: 1, clicks: 0, likes: [], dislikes: 0 } } }],
  ['manyou-feedback-v2', { likedCreators: { x: '1' } }],
  ['manyou-mlp-v2', { ...data['manyou-mlp-v2'], input: matrix(6, 6) }],
  ['manyou-mlp-v2', { ...data['manyou-mlp-v2'], hiddenBias: [null] }],
  ['manyou-saved-v3', [1]], ['manyou-saved-videos-v1', [{ ...video, tags: [null] }]],
  ['manyou-saved-videos-v1', [null]], ['manyou-discovery-v1', { fetchedAt: '', terms: [], videos: [null] }],
  ['manyou-weights-v3', { novelty: 1, freshness: {}, diversity: 1 }],
  ['bilitoka-blocked-creators-v1', { blocked: [{ id: 1, name: 'x', features: [1] }] }],
  ['bilitoka-selected-blacklist-v1', [{}]],
  ['bilitoka-wide-deep-v1', { ...data['bilitoka-wide-deep-v1'], wide: { x: [] } }],
  ['bilitoka-wide-deep-v1', { ...data['bilitoka-wide-deep-v1'], input: matrix(8, 31) }],
];
for (const [key, value] of badValues) {
  assert.throws(() => parseBackup(JSON.stringify({ ...exported, data: { [key]: value } })), /备份数据格式无效/, key);
}
assert.throws(() => parseBackup(JSON.stringify({ ...exported, data: { other: {} } })), /不支持/);
assert.throws(() => parseBackup(JSON.stringify({ ...exported, version: 2 })), /版本/);
assert.throws(() => parseBackup(' '.repeat(16 * 1024 * 1024 + 1)), /过大/);
assert.throws(() => parseBackup('{'));

const before = [...storage.values];
const replacement = structuredClone(exported);
replacement.data['manyou-profile-v1'].topics = ['游戏'];
delete replacement.data['manyou-behavior-v1'];
for (const [operation, key, backup] of [
  ['set', 'manyou-weights-v3', replacement],
  ['remove', 'manyou-weights-v3', null],
]) {
  storage.failOperation = operation;
  storage.failKey = key;
  assert.throws(() => replaceBackup(storage, backup), /storage failure/);
  assert.deepEqual(Object.fromEntries(storage.values), Object.fromEntries(before), `${operation} failure restores all keys`);
}
replaceBackup(storage, null);
assert.equal(storage.getItem('unrelated'), 'keep');
for (const key of backupKeys) assert.equal(storage.getItem(key), null);
replaceBackup(storage, exported);
assert.deepEqual(createBackup(storage), exported);
console.log('Backup validation, round-trip and rollback checks passed.');
