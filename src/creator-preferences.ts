import { contentTerms } from './behavior.ts';
import type { Video } from './recommender';

export type BlockedCreator = { id: number; name: string; features: string[] };
export type CreatorPreferences = { blocked: BlockedCreator[] };
const storageKey = 'bilitoka-blocked-creators-v1';

export function loadCreatorPreferences(): CreatorPreferences {
  try {
    const raw = JSON.parse(localStorage.getItem(storageKey) || 'null') as Partial<CreatorPreferences> | null;
    return { blocked: Array.isArray(raw?.blocked) ? raw.blocked.filter(item => Number.isSafeInteger(item.id) && item.id > 0 && typeof item.name === 'string' && Array.isArray(item.features)).map(item => ({ id: item.id, name: item.name, features: item.features.filter(x => typeof x === 'string').slice(0, 60) })) : [] };
  } catch { return { blocked: [] }; }
}
function persist(state: CreatorPreferences): void { try { localStorage.setItem(storageKey, JSON.stringify(state)); } catch { /* session state still applies */ } }
export function blockCreator(state: CreatorPreferences, video: Video): void {
  if (!Number.isSafeInteger(video.creatorId) || video.creatorId < 1 || isBlockedCreator(state, video.creatorId)) return;
  state.blocked.push({ id: video.creatorId, name: video.creator, features: contentTerms(video).slice(0, 60) });
  persist(state);
}
export function unblockCreator(state: CreatorPreferences, id: number): void {
  state.blocked = state.blocked.filter(item => item.id !== id); persist(state);
}
export function isBlockedCreator(state: CreatorPreferences, id: number): boolean { return id > 0 && state.blocked.some(item => item.id === id); }

// A bounded Jaccard similarity over the blocked video's title tokens, tags and
// category. This is content similarity, not a claim about the creator's identity.
export function creatorPenalty(state: CreatorPreferences, video: Video, followedIDs: ReadonlySet<number>): number {
  if (followedIDs.has(video.creatorId)) return 0;
  const features = new Set(contentTerms(video));
  if (!features.size) return 0;
  let maxSimilarity = 0;
  for (const blocked of state.blocked) {
    const other = new Set(blocked.features);
    let overlap = 0;
    for (const feature of features) if (other.has(feature)) overlap++;
    const union = features.size + other.size - overlap;
    if (union) maxSimilarity = Math.max(maxSimilarity, overlap / union);
  }
  return .4 * maxSimilarity;
}
