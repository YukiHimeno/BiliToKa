// ==UserScript==
// @name         BiliToKa bilibili API Bridge
// @namespace    manyou.bilibili.recommender
// @version      0.2.0
// @description  从登录态 bilibili 首页 WBI 推荐接口获取真实推荐并复制给 BiliToKa WebApp
// @match        https://www.bilibili.com/*
// @grant        GM_setClipboard
// @grant        unsafeWindow
// @run-at       document-idle
// ==/UserScript==

(() => {
  'use strict';
  if (window.top !== window.self || document.querySelector('[data-manyou-api-bridge]')) return;

  const permutation = [46,47,18,2,53,8,23,32,15,50,10,31,58,3,45,35,27,43,5,49,33,9,42,19,29,28,14,39,12,38,41,13,37,48,7,16,24,55,40,61,26,17,0,1,60,51,30,4,22,25,54,21,56,59,6,63,57,62,11,36,20,34,44,52];
  const shifts = [7,12,17,22,7,12,17,22,7,12,17,22,7,12,17,22,5,9,14,20,5,9,14,20,5,9,14,20,5,9,14,20,4,11,16,23,4,11,16,23,4,11,16,23,4,11,16,23,6,10,15,21,6,10,15,21,6,10,15,21,6,10,15,21];
  const constants = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) >>> 0);

  function md5(input) {
    const source = new TextEncoder().encode(input);
    const bitLength = source.length * 8;
    const paddedLength = Math.ceil((source.length + 9) / 64) * 64;
    const bytes = new Uint8Array(paddedLength);
    bytes.set(source);
    bytes[source.length] = 0x80;
    const view = new DataView(bytes.buffer);
    view.setUint32(paddedLength - 8, bitLength >>> 0, true);
    view.setUint32(paddedLength - 4, Math.floor(bitLength / 0x100000000), true);
    let a0 = 0x67452301; let b0 = 0xefcdab89; let c0 = 0x98badcfe; let d0 = 0x10325476;
    const left = (x, n) => (x << n) | (x >>> (32 - n));
    for (let offset = 0; offset < paddedLength; offset += 64) {
      let a = a0; let b = b0; let c = c0; let d = d0;
      for (let i = 0; i < 64; i++) {
        let f; let g;
        if (i < 16) { f = (b & c) | (~b & d); g = i; }
        else if (i < 32) { f = (d & b) | (~d & c); g = (5 * i + 1) % 16; }
        else if (i < 48) { f = b ^ c ^ d; g = (3 * i + 5) % 16; }
        else { f = c ^ (b | ~d); g = (7 * i) % 16; }
        const word = view.getUint32(offset + g * 4, true);
        const sum = (a + f + constants[i] + word) >>> 0;
        const next = (b + left(sum, shifts[i])) >>> 0;
        a = d; d = c; c = b; b = next;
      }
      a0 = (a0 + a) >>> 0; b0 = (b0 + b) >>> 0; c0 = (c0 + c) >>> 0; d0 = (d0 + d) >>> 0;
    }
    const output = new Uint8Array(16);
    const out = new DataView(output.buffer);
    [a0,b0,c0,d0].forEach((value,index) => out.setUint32(index * 4, value, true));
    return [...output].map(value => value.toString(16).padStart(2, '0')).join('');
  }

  function keyFromUrl(value) { return value.slice(value.lastIndexOf('/') + 1, value.lastIndexOf('.')); }
  function getMixinKey(imgUrl, subUrl) {
    const raw = keyFromUrl(imgUrl) + keyFromUrl(subUrl);
    return permutation.map(index => raw[index] || '').join('').slice(0, 32);
  }
  function sign(params, mixinKey) {
    const entries = [...params.entries()].filter(([key]) => key !== 'w_rid').map(([key,value]) => [key, value.replace(/[!'()*]/g, '')]);
    entries.push(['wts', String(Math.floor(Date.now() / 1000))]);
    entries.sort(([a],[b]) => a < b ? -1 : a > b ? 1 : 0);
    const query = entries.map(([key,value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`).join('&');
    return `${query}&w_rid=${md5(query + mixinKey)}`;
  }

  const button = document.createElement('button');
  button.dataset.manyouApiBridge = 'true';
  button.type = 'button';
  button.innerHTML = '<span class="manyou-bridge-dot"></span><span class="manyou-bridge-label">同步 B 站推荐</span>';
  const style = document.createElement('style');
  style.textContent = '[data-manyou-api-bridge]{position:fixed;z-index:2147483647;right:24px;bottom:24px;display:flex;align-items:center;gap:9px;padding:12px 17px;border:1px solid #ffffff55;border-radius:999px;color:#fff;background:linear-gradient(135deg,#18a3e2,#1684c1);box-shadow:0 10px 34px #0a315b55;font:600 13px/1 system-ui,-apple-system,sans-serif;cursor:pointer;transition:transform .2s,filter .2s}[data-manyou-api-bridge]:hover{transform:translateY(-2px);filter:brightness(1.06)}[data-manyou-api-bridge]:disabled{opacity:.8;cursor:wait}.manyou-bridge-dot{width:7px;height:7px;border-radius:50%;background:#b9f4d4;box-shadow:0 0 0 3px #b9f4d42a}';
  document.documentElement.append(style);
  document.body.append(button);

  button.addEventListener('click', async () => {
    const label = button.querySelector('.manyou-bridge-label');
    button.disabled = true;
    label.textContent = '请求 bilibili 推荐接口…';
    try {
      const page = Number(sessionStorage.getItem('manyou-feed-page') || 1);
      const navResponse = await unsafeWindow.fetch('https://api.bilibili.com/x/web-interface/nav', { credentials: 'include', cache: 'no-store' });
      const nav = await navResponse.json();
      const wbi = nav?.data?.wbi_img;
      if (nav?.code !== 0 || !wbi?.img_url || !wbi?.sub_url) throw new Error('无法读取 B 站 WBI 密钥；请确认已登录并刷新首页。');
      const mixinKey = getMixinKey(wbi.img_url, wbi.sub_url);
      const params = new URLSearchParams({ fresh_type: '4', feed_version: 'V8', homepage_ver: '1', ps: '30', fresh_idx: String(page), fresh_idx_1h: String(page), web_location: '1430650' });
      const query = sign(params, mixinKey);
      const response = await unsafeWindow.fetch(`https://api.bilibili.com/x/web-interface/wbi/index/top/feed/rcmd?${query}`, { credentials: 'include', cache: 'no-store' });
      const result = await response.json();
      if (result?.code !== 0 || !Array.isArray(result?.data?.item)) throw new Error(result?.message || `推荐接口返回异常 (${result?.code ?? 'unknown'})`);
      const videos = result.data.item.filter(item => item?.goto !== 'ad' && item?.goto !== 'live');
      if (!videos.length) throw new Error('B 站推荐接口返回了空列表。');
      const payload = JSON.stringify({ source: 'bilibili-wbi-home-feed', endpoint: '/x/web-interface/wbi/index/top/feed/rcmd', fetchedAt: new Date().toISOString(), page, response: result });
      GM_setClipboard(payload, 'text');
      sessionStorage.setItem('manyou-feed-page', String(page >= 20 ? 1 : page + 1));
      label.textContent = `已获取 ${videos.length} 条真实推荐 · 已复制`;
      button.querySelector('.manyou-bridge-dot').style.background = '#b9f4d4';
      setTimeout(() => { label.textContent = '同步下一页推荐'; button.disabled = false; }, 2000);
    } catch (error) {
      label.textContent = error instanceof Error ? error.message : '接口请求失败';
      button.querySelector('.manyou-bridge-dot').style.background = '#ffd1ce';
      setTimeout(() => { label.textContent = '重试 B 站推荐接口'; button.disabled = false; button.querySelector('.manyou-bridge-dot').style.background = '#b9f4d4'; }, 3500);
    }
  });
})();
