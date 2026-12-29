/* EXPERIMENTAL: show the original title of YouTube videos listed in Google Search.
   Idea from lnoss/no-google-search-translation (GPL-3.0), which looks up the
   title with YouTube's public oEmbed endpoint. This is an independent
   implementation; no code was copied.
   Caveat: lnoss makes the request from its extension background with a host
   permission. A filter runs inside google.com, so it only works if YouTube
   answers cross-origin requests. The first blocked request switches the module
   off for the tab, so a failing setup costs one request, not one per result.
   In the userscript, agUserscriptFetchJson (GM_xmlhttpRequest, defined by
   src/userscript/runtime.js) is used instead, which has no CORS limit.
   The Google title is kept as a tooltip. */
(() => {
  'use strict';
  if (window.__agExperimentalGoogleYouTubeInstalled) return;
  window.__agExperimentalGoogleYouTubeInstalled = true;
  /* @include lib/debug.js */

  const offKey = 'agExperimentalOembedBlocked';
  const storage = (() => { try { return sessionStorage; } catch (_) { return null; } })();
  // Only defined inside the userscript; undefined (never a ReferenceError) in AdGuard.
  const viaUserscript = typeof agUserscriptFetchJson === 'function' ? agUserscriptFetchJson : null;
  if (!viaUserscript && storage?.getItem(offKey) === '1') return;

  const concurrency = 2;
  const timeoutMs = 5000;
  const titles = new Map(); // id -> Promise<string|null>
  const queue = [];
  let active = 0;
  let blocked = false;
  const done = new WeakSet();

  const videoId = href => {
    try {
      const url = new URL(href, location.href);
      if (!['www.youtube.com', 'youtube.com', 'm.youtube.com', 'youtu.be'].includes(url.hostname)) return null;
      const id = url.hostname === 'youtu.be' ? url.pathname.slice(1)
        : url.pathname.startsWith('/shorts/') ? url.pathname.split('/')[2] : url.searchParams.get('v');
      return /^[\w-]{11}$/.test(id || '') ? id : null;
    } catch (_) { return null; }
  };
  const normalize = text => (text || '').normalize('NFKC').replace(/\s+/g, ' ').trim().toLocaleLowerCase();
  // Google truncates long titles with an ellipsis; a truncated original is not a translation.
  const isSameTitle = (shown, original) => {
    const a = normalize(shown).replace(/\s*(?:\.\.\.|…)$/, '');
    const b = normalize(original);
    return a === b || (a.length >= 10 && b.startsWith(a));
  };

  const oembed = id => 'https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + id);
  const titleIn = data => (typeof data?.title === 'string' ? data.title : null);
  const pump = () => {
    while (!blocked && active < concurrency && queue.length) {
      const { id, resolve } = queue.shift();
      active += 1;
      if (viaUserscript) {
        // Resolves to null on any failure, so one bad video never switches the module off.
        viaUserscript(oembed(id), timeoutMs).then(data => resolve(titleIn(data)))
          .finally(() => { active -= 1; pump(); });
        continue;
      }
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      fetch(oembed(id), { credentials: 'omit', mode: 'cors', signal: controller.signal })
        .then(response => (response.ok ? response.json() : null))
        .then(data => resolve(titleIn(data)))
        .catch(error => {
          resolve(null);
          if (error?.name === 'AbortError') return;
          // A TypeError here is the browser refusing the cross-origin answer.
          blocked = true;
          storage?.setItem(offKey, '1');
          agDebug('google-youtube: oEmbed blocked, module off for this tab', error);
        })
        .finally(() => { clearTimeout(timer); active -= 1; pump(); });
    }
  };
  const lookup = id => {
    if (!titles.has(id)) titles.set(id, new Promise(resolve => { queue.push({ id, resolve }); pump(); }));
    return titles.get(id);
  };

  const titleOf = link => link.querySelector('h3, [role="heading"]') || link.closest('h3');
  const apply = link => {
    if (blocked || done.has(link)) return;
    const id = videoId(link.href);
    const target = id && titleOf(link);
    if (!target) return;
    done.add(link);
    lookup(id).then(original => {
      if (!original || !target.isConnected || isSameTitle(target.textContent, original)) return;
      target.title = target.textContent.trim();
      target.textContent = original;
      agDebug('google-youtube: original title', id);
    });
  };

  const links = ['a[href*="youtube.com/watch"]', 'a[href*="youtube.com/shorts/"]', 'a[href*="youtu.be/"]'];
  const selector = ['#search', '#botstuff'].flatMap(root => links.map(link => `${root} ${link}`)).join(', ');
  // Leave AI Overview text alone, as the main Google module does.
  const skipped = '[data-async-type="folsrch"], #m-x-content, [role="dialog"]';
  let frame = 0;
  const scan = () => {
    frame = 0;
    for (const link of document.querySelectorAll(selector)) if (!link.closest(skipped)) apply(link);
  };
  const later = () => { if (!frame) frame = requestAnimationFrame(scan); };
  const start = () => {
    scan();
    new MutationObserver(later).observe(document.body, { childList: true, subtree: true });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
