import assert from 'node:assert/strict';
import { matchesFeedPreferences } from '../src/feed-filter.ts';

const random = { id: '1', title: '陌生领域，视频', creator: '创作者名称', reason: '随机探索 · av1', durationSeconds: 3600 };
const allowed = (video, excluded = [], hidden = [], blocked = false, length = 'short', query = '') => matchesFeedPreferences(video, excluded, hidden, blocked, length, query);
assert.equal(allowed(random), true);
assert.equal(allowed({ ...random, reason: '搜索' }), false);
assert.equal(allowed(random, ['领域，视频']), false);
assert.equal(allowed(random, ['作者']), false);
assert.equal(allowed(random, [], ['1']), false);
assert.equal(allowed(random, [], [], true), false);
assert.equal(allowed(random, [], [], false, 'short', '不匹配'), false);
assert.equal(allowed(random, ['随机探索']), true);
console.log('Random exploration and blacklist filtering passed.');
