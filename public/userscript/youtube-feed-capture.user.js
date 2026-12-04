// ==UserScript==
// @name         YouTube 首页推荐采集
// @namespace    manyou.youtube.recommender
// @version      1.0.0
// @description  复制当前 YouTube 首页推荐的视频公开元数据
// @match        https://www.youtube.com/*
// @grant        GM_setClipboard
// @grant        unsafeWindow
// @run-at       document-idle
// ==/UserScript==

(() => {
  'use strict';
  if (window.top !== window.self || document.querySelector('[data-youtube-feed-capture]')) return;

  const page = typeof unsafeWindow === 'undefined' ? window : unsafeWindow;
  const button = document.createElement('button');
  button.type = 'button';
  button.dataset.youtubeFeedCapture = 'true';
  button.textContent = '复制 YouTube 推荐';
  const style = document.createElement('style');
  style.textContent = '[data-youtube-feed-capture]{position:fixed;z-index:2147483647;right:24px;bottom:24px;padding:11px 16px;border:1px solid #888;border-radius:8px;background:#222;color:#fff;font:600 13px/1.4 system-ui,sans-serif;cursor:pointer}[data-youtube-feed-capture]:focus-visible{outline:3px solid #3ea6ff;outline-offset:2px}[data-youtube-feed-capture]:disabled{opacity:.8}';
  document.documentElement.append(style);
  document.body.append(button);

  const text = value => {
    if (typeof value === 'string') return value.trim() || null;
    if (!value || typeof value !== 'object') return null;
    if (typeof value.simpleText === 'string') return value.simpleText.trim() || null;
    if (Array.isArray(value.runs)) return value.runs.map(run => run.text || '').join('').trim() || null;
    return null;
  };
  const validId = id => typeof id === 'string' && /^[\w-]{11}$/.test(id);
  function idFromUrl(value) {
    try {
      const url = new URL(value, 'https://www.youtube.com');
      if (!['www.youtube.com', 'youtube.com', 'm.youtube.com'].includes(url.hostname)) return null;
      const id = url.pathname === '/watch' ? url.searchParams.get('v') : url.pathname.match(/^\/(?:shorts|live)\/([\w-]{11})(?:\/|$)/)?.[1];
      return validId(id) ? id : null;
    } catch (_) { return null; }
  }
  function thumbnail(value) {
    try {
      const url = new URL(value, 'https://www.youtube.com');
      if (url.protocol !== 'https:' || !['i.ytimg.com', 'img.youtube.com'].includes(url.hostname)) return null;
      return `${url.origin}${url.pathname}`;
    } catch (_) { return null; }
  }
  function fromRenderer(item) {
    const id = item?.videoId;
    if (!validId(id)) return null;
    const thumbs = item.thumbnail?.thumbnails;
    const overlays = item.thumbnailOverlays || [];
    const duration = text(item.lengthText) || overlays.map(overlay => text(overlay.thumbnailOverlayTimeStatusRenderer?.text)).find(Boolean) || null;
    return {
      videoId: id,
      title: text(item.title) || text(item.headline),
      channel: text(item.ownerText) || text(item.longBylineText) || text(item.shortBylineText),
      duration,
      publishedTime: text(item.publishedTimeText),
      url: `https://www.youtube.com/watch?v=${id}`,
      thumbnail: Array.isArray(thumbs) ? thumbs.map(entry => thumbnail(entry.url)).filter(Boolean).pop() || null : null,
    };
  }
  function collectRenderers(root, add) {
    if (!root || typeof root !== 'object') return;
    const seen = new WeakSet();
    const stack = [root];
    while (stack.length) {
      const value = stack.pop();
      if (!value || typeof value !== 'object' || seen.has(value)) continue;
      seen.add(value);
      if (Array.isArray(value)) {
        for (let i = value.length - 1; i >= 0; i--) stack.push(value[i]);
        continue;
      }
      for (const [key, child] of Object.entries(value)) {
        if (/^(?:adSlotRenderer|promoted|adPlacements|playerAds|displayAd)/i.test(key)) continue;
        if (/^(?:videoRenderer|gridVideoRenderer|compactVideoRenderer|reelItemRenderer)$/.test(key)) {
          const video = fromRenderer(child);
          if (video) add(video);
        } else if (child && typeof child === 'object') stack.push(child);
      }
    }
  }
  function fromCard(card) {
    const link = card.querySelector('a#video-title-link, a#video-title, a[href*="/watch?v="], a[href^="/shorts/"]');
    const id = link && idFromUrl(link.href);
    if (!id) return null;
    const titleNode = card.querySelector('#video-title, .yt-lockup-metadata-view-model__title');
    const channelNode = card.querySelector('ytd-channel-name #text, #channel-name #text, .yt-content-metadata-view-model__metadata-row a');
    const image = card.querySelector('img');
    return {
      videoId: id,
      title: text(titleNode?.textContent) || text(link.title) || text(link.getAttribute('aria-label')),
      channel: text(channelNode?.textContent),
      duration: text(card.querySelector('ytd-thumbnail-overlay-time-status-renderer #text, .ytThumbnailOverlayBadgeViewModelHost')?.textContent),
      publishedTime: null,
      url: `https://www.youtube.com/watch?v=${id}`,
      thumbnail: thumbnail(image?.currentSrc || image?.src),
    };
  }
  function capture() {
    if (location.pathname !== '/') throw new Error('请先打开 YouTube 首页，再点击复制。');
    const videos = new Map();
    const add = video => {
      if (!video?.title) return;
      const existing = videos.get(video.videoId);
      if (!existing) videos.set(video.videoId, video);
      else for (const key of ['title', 'channel', 'duration', 'publishedTime', 'thumbnail']) {
        if (!existing[key] && video[key]) existing[key] = video[key];
      }
    };
    const home = document.querySelector('ytd-browse[page-subtype="home"]');
    if (home) {
      const cards = home.querySelectorAll('ytd-rich-item-renderer, ytd-video-renderer, ytd-grid-video-renderer, ytd-reel-item-renderer, yt-lockup-view-model');
      for (const card of cards) {
        if (card.closest('ytd-ad-slot-renderer, ytd-promoted-sparkles-web-renderer, ytd-display-ad-renderer')) continue;
        collectRenderers(card.data, add);
        // DOM fallback also fills missing fields when renderer data is available.
        const rendered = fromCard(card);
        if (rendered) add(rendered);
      }
      // Home browse data may include loaded cards that are not currently mounted.
      collectRenderers(home.data, add);
    }
    // Initial data belongs to the document's original navigation, not necessarily
    // the current SPA route. Only use it when that navigation was to the homepage.
    if (!videos.size && home) {
      const navigation = performance.getEntriesByType('navigation')[0];
      const initial = page.ytInitialData;
      let startedAtHome = false;
      try { startedAtHome = new URL(navigation?.name).pathname === '/'; } catch (_) { /* unavailable */ }
      if (startedAtHome && (initial?.contents?.twoColumnBrowseResultsRenderer || initial?.contents?.singleColumnBrowseResultsRenderer)) {
        collectRenderers(initial.contents, add);
      }
    }
    if (!videos.size) throw new Error('未找到首页推荐视频。请等待首页加载完成后重试；页面结构可能已变化。');
    return { source: 'youtube-home-feed', capturedAt: new Date().toISOString(), videos: [...videos.values()] };
  }
  let resetTimer;
  button.addEventListener('click', async () => {
    clearTimeout(resetTimer);
    button.disabled = true;
    try {
      const payload = capture();
      if (typeof GM_setClipboard !== 'function') throw new Error('无法访问剪贴板，请检查 userscript 管理器的权限。');
      await GM_setClipboard(JSON.stringify(payload, null, 2), 'text');
      button.textContent = `已复制 ${payload.videos.length} 条推荐`;
    } catch (error) {
      const message = error instanceof Error ? error.message : '采集或复制失败，请重试。';
      button.textContent = message;
      console.error('[YouTube 推荐采集]', message);
    } finally {
      button.disabled = false;
      resetTimer = setTimeout(() => { button.textContent = '复制 YouTube 推荐'; }, 6000);
    }
  });
})();
