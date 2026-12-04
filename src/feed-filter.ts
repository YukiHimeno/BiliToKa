import type { Video } from './recommender';

export function matchesFeedPreferences(video: Video, excluded: string[], hidden: readonly string[], blocked: boolean, length: string, query: string): boolean {
  if (hidden.includes(video.id) || blocked) return false;
  const text = `${video.title} ${video.creator}`.toLowerCase();
  if (excluded.some(term => text.includes(term))) return false;
  if (!video.reason.startsWith('随机探索') && length !== 'any' && video.durationSeconds) {
    const seconds = video.durationSeconds;
    if (!(length === 'short' ? seconds <= 600 : length === 'medium' ? seconds > 600 && seconds <= 1800 : seconds > 1800)) return false;
  }
  return !query || `${text} ${video.reason.toLowerCase()}`.includes(query.toLowerCase());
}
