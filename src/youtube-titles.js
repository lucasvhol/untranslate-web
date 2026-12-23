/*
 * YouTube original-title restoration for an AdGuard JavaScript rule.
 * Requests YouTube's own oEmbed metadata (the approach used by
 * zpix1/yt-anti-translate). No third-party servers or API keys.
 * Desktop www.youtube.com only: mobile/embedded contexts have CORS limits.
 */
(() => {
  'use strict';
  if (location.hostname !== 'www.youtube.com' || window.__agOriginalTitlesInstalled) return;
  window.__agOriginalTitlesInstalled = true;
  /* @include lib/debug.js */

  // Links whose own text is the title.
  const linkSelector = [
    'ytd-rich-grid-media a#video-title-link',
    'ytd-rich-grid-media a#video-title',
    'ytd-video-renderer a#video-title',
    'ytd-grid-video-renderer a#video-title',
    'ytd-compact-video-renderer a#video-title',
    'ytd-playlist-video-renderer a#video-title',
    'ytd-playlist-panel-video-renderer a#video-title',
    'yt-lockup-view-model a.yt-lockup-metadata-view-model__title',
    'yt-lockup-view-model a.ytLockupMetadataViewModelTitle',
    'yt-lockup-view-model a.yt-lockup-metadata-view-model-wiz__title',
    // Shorts shelves on Home, Search and channel pages.
    'a.shortsLockupViewModelHostOutsideMetadataEndpoint',
    'a.ytp-title-link',
  ].join(',');
  // Containers that hold the title in a child element, with the video link being
  // the container itself or a link inside it.
  const cardSelector = [
    'a.ytp-videowall-still', 'a.ytp-modern-videowall-still', 'a.ytp-ce-covering-overlay',
    'a.ytp-suggestion-link', 'a.ytp-autonav-endscreen-link-container',
    'a.autonav-endscreen-cued-video-container',
    // Videos linked from a description, and Shorts whose title sits outside the link.
    'ytd-structured-description-video-lockup-renderer', 'ytm-shorts-lockup-view-model',
  ].join(',');
  const cardTitleSelector = [
    'span.ytp-videowall-still-info-title', 'span.ytp-modern-videowall-still-info-title',
    'div.ytp-ce-video-title', 'div.ytp-suggestion-title', 'div.ytp-autonav-endscreen-upnext-title',
    'div.autonav-endscreen-video-title', '#title.ytd-structured-description-video-lockup-renderer',
    '.shortsLockupViewModelHostMetadataTitle',
  ].join(',');
  const videoLinkSelector = 'a[href*="/watch?v="], a[href*="/shorts/"]';
  // Titles of the video on the current page.
  const pageTitleSelector = [
    '#title h1 yt-formatted-string',
    'yt-shorts-video-title-view-model > h1.ytShortsVideoTitleViewModelShortsVideoTitle',
    'yt-shorts-video-title-view-model > h2 > span',
    // The description panel header and the player's own title overlay.
    'ytd-video-description-header-renderer #title yt-formatted-string',
    'h2.ytPlayerOverlayVideoDetailsRendererTitle',
  ].join(',');
  const miniplayerSelector = 'ytd-miniplayer-info-bar .ytdMiniplayerInfoBarTitle';

  const maxRetries = 3;
  const cache = new Map(); // id -> original title, or null when there is none to restore.
  const failures = new Map();
  const queued = new Set();
  const queue = [];
  const parsedLinks = new WeakMap();
  const lastWritten = new WeakMap();
  const maxCachedTitles = 2000;
  let inFlight = 0;
  let timer;
  let sweepTimer = null;
  let pumpTimer;
  const recentRequests = [];
  // oEmbed is a small cached JSON response. These bounds keep a fast scroll
  // through a long feed polite without leaving visible titles waiting in line.
  const requestWindowMs = 60000;
  const requestsPerWindow = 180;
  const maxInFlight = 6;
  const maxQueued = 150;

  // Titles persist in localStorage (this origin only), so reloads, new tabs and
  // repeat visits render the original before the first paint instead of waiting
  // one oEmbed round-trip per video. Temporary failures are never stored.
  const storageKey = 'agOriginalTitles';
  const titleTtlMs = 7 * 86400000;
  const missingTtlMs = 86400000;
  const stored = new Map(); // id -> [title or null, savedAt]
  const validEntry = (id, entry, now) => /^[a-zA-Z0-9_-]{11}$/.test(id) && Array.isArray(entry) &&
    (entry[0] === null || typeof entry[0] === 'string') && typeof entry[1] === 'number' &&
    entry[1] <= now && now - entry[1] < (entry[0] === null ? missingTtlMs : titleTtlMs);
  const readStore = () => {
    try {
      const data = JSON.parse(localStorage.getItem(storageKey) || '{}');
      return data && typeof data === 'object' ? data : {};
    } catch (_) { return {}; } // Storage can be blocked or hold foreign data.
  };
  const load = () => {
    const now = Date.now();
    const entries = Object.entries(readStore()).filter(([id, entry]) => validEntry(id, entry, now))
      .sort((a, b) => a[1][1] - b[1][1]).slice(-maxCachedTitles);
    for (const [id, entry] of entries) { stored.set(id, entry); cache.set(id, entry[0]); }
  };
  let saveTimer = null;
  const save = () => {
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
    if (!stored.size) return;
    // Merge with what other tabs saved meanwhile, newest entries win.
    const now = Date.now();
    const merged = new Map(Object.entries(readStore()).filter(([id, entry]) => validEntry(id, entry, now)));
    for (const [id, entry] of stored) if (!merged.has(id) || merged.get(id)[1] <= entry[1]) merged.set(id, entry);
    const kept = [...merged].sort((a, b) => a[1][1] - b[1][1]).slice(-maxCachedTitles);
    try { localStorage.setItem(storageKey, JSON.stringify(Object.fromEntries(kept))); } catch (_) { /* Quota or blocked storage. */ }
  };
  const remember = (id, title, persist = true) => {
    // Bound memory on long browsing sessions.
    cache.delete(id);
    cache.set(id, title);
    if (cache.size > maxCachedTitles) cache.delete(cache.keys().next().value);
    if (!persist) return;
    stored.delete(id);
    stored.set(id, [title, Date.now()]);
    if (stored.size > maxCachedTitles) stored.delete(stored.keys().next().value);
    if (!saveTimer) saveTimer = setTimeout(save, 2000);
  };
  load();

  // Until a title is known, keep its text invisible (layout is kept), so the
  // translation is not painted first and then swapped. The wait is counted from
  // when the title comes near the viewport in a visible tab, not from when it was
  // rendered: rows rendered below the fold, and pages opened in background tabs,
  // stay hidden until they are about to be seen and their request has had time.
  // Titles that have no original, fail, or take too long are revealed unchanged.
  const pendingAttr = 'data-ag-original-pending';
  const maxPendingMs = 1200;
  const pending = new Map(); // element -> time it came near the viewport, 0 = not yet
  const pendingFor = new WeakMap(); // element -> id it was hidden for, hidden at most once per id
  let revealTimer = null;
  const reveal = el => {
    if (!pending.delete(el)) return;
    el.removeAttribute(pendingAttr);
  };
  const revealExpired = () => {
    revealTimer = null;
    const now = Date.now();
    for (const [el, nearSince] of pending) {
      // Detached rows are revealed too, so a row YouTube moves back is never left hidden.
      if (!el.isConnected || (!document.hidden && nearSince && now - nearSince >= maxPendingMs)) reveal(el);
    }
    armReveal();
  };
  // Polls only while a title near the viewport is waiting. Removed rows are swept by scans.
  const armReveal = () => {
    if (!revealTimer && [...pending.values()].some(Boolean)) revealTimer = setTimeout(revealExpired, 100);
  };
  const sweepDetached = () => { for (const el of pending.keys()) if (!el.isConnected) reveal(el); };
  const markNear = el => {
    if (pending.get(el) === 0) { pending.set(el, Date.now()); armReveal(); }
  };
  if (typeof document.createElement === 'function') {
    const style = document.createElement('style');
    style.textContent = `[${pendingAttr}]{visibility:hidden!important}`;
    (document.head || document.documentElement)?.append?.(style);
  }

  const validId = id => (/^[a-zA-Z0-9_-]{11}$/.test(id || '') ? id : null);
  const getId = (href) => {
    try {
      const url = new URL(href, location.href);
      if (!/(^|\.)youtube\.com$/.test(url.hostname)) return null;
      if (url.pathname === '/watch') return validId(url.searchParams.get('v'));
      const match = url.pathname.match(/^\/shorts\/([a-zA-Z0-9_-]{11})/);
      return match ? match[1] : null;
    } catch (_) { return null; }
  };
  // YouTube reuses row elements, so a remembered id is only valid for the same href.
  const idOfLink = (el) => {
    if (!el) return null;
    const known = parsedLinks.get(el);
    if (known && known.href === el.href) return known.id;
    const id = getId(el.href);
    parsedLinks.set(el, { href: el.href, id });
    return id;
  };
  const cardId = card => idOfLink(card.matches('a[href]') ? card : card.querySelector(videoLinkSelector));

  // The video of the page. During an in-app navigation YouTube renders the next
  // page before the address bar changes, so the target announced by
  // yt-navigate-start wins until the navigation finishes. Without it a title
  // rendered in that gap would get the previous video's title, or none.
  let navigatingTo = null;
  const pageId = () => navigatingTo || getId(location.href);
  // Shorts pre-render the next and previous reels. Each reel's own data says which
  // video it holds; when that can't be read, only the active reel is the page's.
  const reelId = reel => {
    for (const data of [reel.data, reel.polymerController?.data, reel.__data?.data]) {
      const id = validId(data?.command?.reelWatchEndpoint?.videoId) || validId(data?.videoId);
      if (id) return id;
    }
    return null;
  };
  const pageTitleId = (el, rendered) => {
    const reel = el.closest?.('ytd-reel-video-renderer');
    if (reel) {
      const own = reelId(reel);
      if (own) return own;
      if (!reel.hasAttribute('is-active') && document.querySelector('ytd-reel-video-renderer[is-active]')) return null;
    }
    // Mid-navigation the title still on screen belongs to the previous page,
    // unless YouTube has just rendered it.
    return navigatingTo && !rendered ? null : pageId();
  };

  // YouTube owns its title components. Never flatten their child DOM structure.
  // Restore a title only when one existing text node contains the whole title.
  const putTitle = (el, title) => {
    if (!el.isConnected || typeof title !== 'string' || !title.trim()) return;
    const node = el.matches('a')
      ? (el.querySelector('yt-formatted-string, .yt-core-attributed-string, .ytAttributedStringHost') || el)
      : el;
    const current = node.textContent?.trim();
    if (!current || current === title) return;
    const walker = node.ownerDocument?.createTreeWalker?.(node, 4); // SHOW_TEXT
    if (!walker) return;
    let leaf = null;
    for (let text = walker.nextNode(); text; text = walker.nextNode()) {
      if (!text.nodeValue?.trim()) continue;
      if (leaf) return; // Multiple title runs: leave complex markup untouched.
      leaf = text;
    }
    if (!leaf || leaf.nodeValue.trim() !== current) return;
    leaf.nodeValue = title;
    lastWritten.set(leaf, title);
    if (el.matches('a')) el.title = title;
    agDebug('youtube-titles: restored', title);
  };

  const fail = (id) => {
    const count = (failures.get(id)?.count || 0) + 1;
    if (count >= maxRetries) { remember(id, null, false); failures.delete(id); settle(id); return; }
    const delay = 5000 * 2 ** count;
    failures.delete(id);
    failures.set(id, { count, retryAt: Date.now() + delay });
    if (failures.size > maxCachedTitles) failures.delete(failures.keys().next().value);
    setTimeout(schedule, delay);
  };

  // Requests also run in background tabs, so a video opened in a new tab already
  // has its title when the tab is shown.
  const pump = () => {
    while (recentRequests.length && Date.now() - recentRequests[0] >= requestWindowMs) recentRequests.shift();
    while (inFlight < maxInFlight && queue.length) {
      if (recentRequests.length >= requestsPerWindow) {
        if (!pumpTimer) pumpTimer = setTimeout(() => { pumpTimer = null; pump(); }, Math.max(1, requestWindowMs - (Date.now() - recentRequests[0])));
        return;
      }
      const id = queue.shift();
      recentRequests.push(Date.now());
      inFlight++;
      const url = '/oembed?url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + id) + '&format=json';
      const controller = new AbortController();
      const deadline = setTimeout(() => controller.abort(), 10000);
      fetch(url, { credentials: 'same-origin', signal: controller.signal })
        .then(response => {
          if (response.ok) return response.json();
          // 401/403/404 are final for this video; rate limits and 5xx are temporary.
          if ([401, 403, 404].includes(response.status)) { remember(id, null); failures.delete(id); settle(id); return null; }
          fail(id);
          return null;
        })
        .then(data => {
          if (data === null) return;
          if (typeof data?.title === 'string' && data.title.trim()) remember(id, data.title.trim()); else remember(id, null);
          failures.delete(id);
          settle(id);
        })
        .catch(() => fail(id))
        .finally(() => { clearTimeout(deadline); queued.delete(id); inFlight--; pump(); });
    }
  };
  // Titles that just came into view go first, so a fast scroll does not leave the
  // rows on screen waiting behind the ones already scrolled past.
  const request = (id, urgent = false) => {
    if (!id || cache.has(id)) return;
    if (queued.has(id)) {
      const at = queue.indexOf(id);
      if (urgent && at > 0) { queue.splice(at, 1); queue.unshift(id); }
      return;
    }
    if (Date.now() < (failures.get(id)?.retryAt || 0)) return;
    if (queued.size >= maxQueued) {
      if (!urgent || !queue.length) return;
      queued.delete(queue.pop()); // Drop the stalest request.
    }
    queued.add(id);
    if (urgent) queue.unshift(id); else queue.push(id);
    pump();
  };

  // Which titles are near the viewport: an IntersectionObserver where available,
  // which costs no layout reads on scroll, otherwise measured during scans.
  const nearMargin = 600;
  const near = new WeakSet();
  const targetIds = new WeakMap(); // title element -> video id it shows
  const watched = new Set();
  const io = typeof IntersectionObserver === 'function' ? new IntersectionObserver(entries => {
    for (const entry of entries) {
      const el = entry.target;
      if (!entry.isIntersecting) {
        near.delete(el);
        if (!el.isConnected) { io.unobserve(el); watched.delete(el); }
        continue;
      }
      near.add(el);
      markNear(el);
      const id = targetIds.get(el);
      if (id && !cache.has(id)) request(id, true);
    }
  }, { rootMargin: `${nearMargin}px 0px` }) : null;
  const watch = el => {
    if (!io || watched.has(el)) return;
    watched.add(el);
    io.observe(el);
  };
  const forgetDetached = () => {
    for (const [id, targets] of waiting) {
      for (const el of targets) if (!el.isConnected) targets.delete(el);
      if (!targets.size) waiting.delete(id);
    }
    for (const el of watched) if (!el.isConnected) { io.unobserve(el); watched.delete(el); }
  };
  const isNear = el => {
    if (io) return near.has(el);
    const rect = el.getBoundingClientRect();
    return rect.bottom >= -nearMargin && rect.top <= innerHeight + nearMargin;
  };

  // Applies what is already known, without layout reads, so it can run inside the
  // MutationObserver callback, before the browser paints the translated text.
  const waiting = new Map(); // id -> title elements to update once its title is known
  const applyKnown = (id, target, inView = false) => {
    if (!id) return false;
    targetIds.set(target, id);
    if (!cache.has(id)) {
      if (!waiting.has(id)) waiting.set(id, new Set());
      waiting.get(id).add(target);
      if (pending.has(target)) pendingFor.set(target, id);
      else if (pendingFor.get(target) !== id && typeof target.setAttribute === 'function') {
        pendingFor.set(target, id);
        pending.set(target, inView || near.has(target) ? Date.now() : 0);
        target.setAttribute(pendingAttr, '');
        if (pending.get(target)) armReveal();
      }
      if (!inView) {
        watch(target);
        // A reused row already near the viewport gets no new observer entry for its new video.
        if (near.has(target)) request(id, true);
      }
      return false;
    }
    const title = cache.get(id);
    if (typeof title === 'string') putTitle(target, title);
    reveal(target);
    return true;
  };
  // A title became known (or is known to have no original): update just what waited for it.
  const settle = id => {
    const targets = waiting.get(id);
    waiting.delete(id);
    for (const el of targets || []) if (el.isConnected && targetIds.get(el) === id) applyKnown(id, el);
    if (id === pageId()) applyDocumentTitle(false);
  };
  // Known titles apply anywhere on the page; only unknown ones near the viewport are fetched.
  const apply = (id, target) => {
    if (!id || applyKnown(id, target)) return;
    if (isNear(target)) { markNear(target); request(id, Boolean(io)); }
  };
  // The page's own video is always fetched, and its title counts as seen.
  const applyPage = (id, target) => {
    if (!id) return;
    request(id, true);
    applyKnown(id, target, true);
  };

  const applyDocumentTitle = rendered => {
    if (navigatingTo && !rendered) return;
    const title = cache.get(pageId());
    if (typeof title !== 'string') return;
    // The document title is browser tab text, not part of the video metadata.
    const suffix = ' - YouTube';
    const unread = /^\(\d+\+?\) /.exec(document.title)?.[0] || '';
    // document.title reads back with whitespace runs collapsed. Compare the same form: a title
    // with a double space would otherwise never match, and each write triggers this again.
    const wanted = (unread + title + suffix).replace(/[\t\n\f\r ]+/g, ' ');
    if (document.title && document.title.endsWith(suffix) && document.title !== wanted) document.title = wanted;
  };

  const scan = () => {
    sweepDetached();
    if (!navigatingTo) request(pageId(), true);
    for (const el of document.querySelectorAll(pageTitleSelector)) applyPage(pageTitleId(el, false), el);
    applyDocumentTitle(false);
    for (const el of document.querySelectorAll(linkSelector)) apply(idOfLink(el), el);
    for (const card of document.querySelectorAll(cardSelector)) {
      const target = card.querySelector(cardTitleSelector);
      if (target) apply(cardId(card), target);
    }
    const mini = document.querySelector(miniplayerSelector);
    if (mini) applyPage(document.querySelector('#movie_player')?.getVideoData?.()?.video_id, mini);
  };
  // Page-wide scan, for what no single changed element explains: navigation, a tab shown
  // again, retries. Page changes are handled where they happen, so they only ask for an
  // occasional one, which picks up elements whose class or id was set after insertion.
  const schedule = () => {
    if (timer) return;
    clearTimeout(sweepTimer);
    sweepTimer = null;
    timer = setTimeout(() => { timer = null; scan(); }, 100);
  };
  const sweepMs = 1000;
  const scheduleSweep = () => {
    if (!io) { schedule(); return; } // Without an observer, only a scan knows what is in view.
    if (timer || sweepTimer) return;
    sweepTimer = setTimeout(() => { sweepTimer = null; scan(); }, sweepMs);
  };
  document.addEventListener('yt-navigate-start', event => {
    const detail = event.detail || {};
    const endpoint = detail.endpoint || {};
    navigatingTo = getId(detail.url || '') || validId(endpoint.watchEndpoint?.videoId) ||
      validId(endpoint.reelWatchEndpoint?.videoId);
    request(navigatingTo, true); // Fetched while YouTube loads the page.
  });
  document.addEventListener('yt-navigate-finish', () => {
    navigatingTo = null;
    for (const id of queue.splice(0)) queued.delete(id);
    forgetDetached();
    schedule();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { save(); return; }
    // Titles seen only in a background tab get their full wait once shown.
    const now = Date.now();
    for (const [el, since] of pending) if (since) pending.set(el, now);
    armReveal();
    pump();
    schedule();
  });
  addEventListener('pagehide', save);
  // Only title-related changes schedule scans. Ignore our own text edits.
  const observedTitles = [linkSelector, cardSelector, pageTitleSelector, miniplayerSelector].join(',');
  const titleHosts = [
    'ytd-rich-grid-media', 'ytd-video-renderer', 'ytd-grid-video-renderer',
    'ytd-compact-video-renderer', 'ytd-playlist-video-renderer',
    'ytd-playlist-panel-video-renderer', 'yt-lockup-view-model',
    'ytd-watch-metadata', 'yt-shorts-video-title-view-model',
    'ytd-miniplayer-info-bar', '.ytp-title', 'ytm-shorts-lockup-view-model',
    'ytd-reel-video-renderer', 'ytd-video-description-header-renderer',
  ].join(',');
  const isDocumentTitle = node => node.nodeName === 'TITLE' || node.parentNode?.nodeName === 'TITLE';
  const titleMutation = mutation => {
    if (mutation.type === 'characterData') {
      const text = mutation.target;
      return lastWritten.get(text) !== text.nodeValue &&
        Boolean(text.parentElement?.closest?.(observedTitles));
    }
    if (mutation.type === 'attributes') {
      // A Shorts reel became the active one.
      if (mutation.attributeName === 'is-active') return mutation.target.nodeName === 'YTD-REEL-VIDEO-RENDERER';
      return Boolean(mutation.target.matches?.(linkSelector + ',' + cardSelector));
    }
    if (mutation.type !== 'childList' || !mutation.addedNodes.length) return false;
    if (mutation.target.nodeType === 1 &&
        mutation.target.closest?.(observedTitles)) return true;
    return Array.from(mutation.addedNodes).some(node =>
      node.nodeType === 1 &&
      (node.matches?.(observedTitles) || node.matches?.(titleHosts) ||
        Boolean(node.querySelector?.(observedTitles))));
  };
  // Synchronous pass over only the changed title subtrees.
  const within = (root, selector) => {
    const found = root.matches?.(selector) ? [root] : [];
    return root.querySelectorAll ? found.concat(Array.from(root.querySelectorAll(selector))) : found;
  };
  const applyKnownIn = root => {
    for (const el of within(root, linkSelector)) applyKnown(idOfLink(el), el);
    const card = root.closest?.(cardSelector);
    for (const el of card ? [card] : within(root, cardSelector)) {
      const target = el.querySelector(cardTitleSelector);
      if (target) applyKnown(cardId(el), target);
    }
    for (const el of within(root, pageTitleSelector)) applyPage(pageTitleId(el, true), el);
  };
  const changedRoots = mutations => {
    const roots = new Set();
    let documentTitle = false;
    let activated = false;
    for (const mutation of mutations) {
      if (isDocumentTitle(mutation.target)) { documentTitle = true; continue; }
      if (!titleMutation(mutation)) continue;
      // A reel that just became active is left to the next scan: the address bar,
      // which names its video when the reel's data can't be read, may lag behind.
      if (mutation.type === 'attributes' && mutation.attributeName === 'is-active') { activated = true; continue; }
      const target = mutation.type === 'characterData' ? mutation.target.parentElement : mutation.target;
      const owner = target?.closest?.(observedTitles);
      if (owner) roots.add(owner);
      else if (mutation.type === 'childList') {
        for (const node of mutation.addedNodes) if (node.nodeType === 1) roots.add(node);
      } else if (target) roots.add(target);
    }
    return { roots, documentTitle, activated };
  };
  if (document.documentElement) {
    new MutationObserver(mutations => {
      const { roots, documentTitle, activated } = changedRoots(mutations);
      if (documentTitle) applyDocumentTitle(true);
      if (activated) schedule();
      if (!roots.size) return;
      let miniplayer = false;
      for (const root of roots) {
        applyKnownIn(root);
        miniplayer = miniplayer || within(root, miniplayerSelector).length > 0;
      }
      if (miniplayer) schedule(); else scheduleSweep(); // Its video id comes from the player, not a link.
    }).observe(document.documentElement, {
      childList: true, characterData: true, subtree: true,
      attributes: true, attributeFilter: ['href', 'is-active'],
    });
  }
  if (!io) addEventListener('scroll', schedule, { passive: true });
  agDebug('youtube-titles: active');
  schedule();
})();
