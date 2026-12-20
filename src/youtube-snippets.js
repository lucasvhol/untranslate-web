/*
 * YouTube original description snippets in search results and channel video lists.
 * YouTube translates the "from the video description" snippet under each result and
 * the result data holds no original. The InnerTube player endpoint still returns the
 * uploader's own videoDetails.shortDescription (verified on www.youtube.com with a
 * pt-BR account, Dec 2026), so the snippet is rebuilt from it.
 * Requests are anonymous (credentials: 'omit'), same-origin, cached and rate-limited.
 */
(() => {
  'use strict';
  if (location.hostname !== 'www.youtube.com' || window.__agOriginalSnippetsInstalled) return;
  window.__agOriginalSnippetsInstalled = true;
  /* @include lib/debug.js */

  const snippetSelector = [
    'ytd-video-renderer yt-formatted-string.metadata-snippet-text',
    'ytd-video-renderer yt-formatted-string.metadata-snippet-text-navigation',
    'ytd-video-renderer yt-formatted-string#description-text',
  ].join(',');
  const idPattern = /^[\w-]{11}$/;
  // A client version is required; any recent one works. The page's own is used when visible.
  const fallbackClientVersion = '2.20261201.00.00';
  const maxInFlight = 4;
  const maxCached = 500;

  const cache = new Map(); // id -> original description ('' = nothing to restore)
  const pending = new Map(); // id -> waiting snippet elements
  const queue = [];
  const written = new WeakMap(); // element -> text this module wrote
  let inFlight = 0;

  // Only letters and digits, so spacing, punctuation and ellipses do not count as differences.
  const fingerprint = text => text.replace(/[^\p{L}\p{N}]/gu, '').toLocaleLowerCase();
  const stripEllipsis = text => text.replace(/\s*(?:\.\.\.|…)\s*$/u, '').replace(/^\s*(?:\.\.\.|…)\s*/u, '');

  const videoId = el => {
    const card = el.closest('ytd-video-renderer');
    const link = card?.querySelector('a#thumbnail[href], a#video-title[href]');
    if (!link) return null;
    try {
      const id = new URL(link.getAttribute('href'), location.href).searchParams.get('v');
      return idPattern.test(id || '') ? id : null;
    } catch (_) { return null; }
  };

  // The original text, cut at a word boundary near the length YouTube used for its snippet.
  const excerpt = (original, length) => {
    const flat = original.replace(/\s+/g, ' ').trim();
    if (flat.length <= length + 10) return flat;
    const cut = flat.slice(0, length + 1);
    const space = cut.lastIndexOf(' ');
    return `${(space > length * 0.6 ? cut.slice(0, space) : cut.slice(0, length)).trimEnd()} ...`;
  };

  const apply = (el, original) => {
    if (!original || !el.isConnected) return;
    const shown = el.textContent || '';
    if (shown === written.get(el)) return;
    const visible = fingerprint(stripEllipsis(shown));
    // Untranslated, or a snippet YouTube took from the middle of the original: leave it.
    if (!visible || fingerprint(original).includes(visible.slice(0, 30))) return;
    const text = excerpt(original, stripEllipsis(shown).length);
    el.textContent = text;
    el.title = shown; // The translation stays available as a tooltip.
    written.set(el, text);
    agDebug('youtube-snippets: original description restored', videoId(el));
  };

  const clientVersion = () => {
    try { return window.ytcfg?.get?.('INNERTUBE_CLIENT_VERSION') || fallbackClientVersion; } catch (_) { return fallbackClientVersion; }
  };

  const pump = () => {
    while (inFlight < maxInFlight && queue.length) {
      const id = queue.shift();
      inFlight += 1;
      fetch('/youtubei/v1/player?prettyPrint=false', {
        method: 'POST',
        credentials: 'omit',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ context: { client: { clientName: 'WEB', clientVersion: clientVersion() } }, videoId: id }),
      })
        .then(response => (response.ok ? response.json() : null))
        .then(data => {
          const details = data?.videoDetails;
          if (details?.videoId !== id) return;
          const description = typeof details.shortDescription === 'string' ? details.shortDescription : '';
          if (cache.size >= maxCached) cache.delete(cache.keys().next().value);
          cache.set(id, description);
          for (const el of pending.get(id) || []) apply(el, description);
        })
        .catch(() => { /* Left translated; tried again when the card renders again. */ })
        .finally(() => {
          pending.delete(id);
          inFlight -= 1;
          pump();
        });
    }
  };

  const handle = el => {
    const shown = el.textContent || '';
    if (!shown.trim() || shown === written.get(el)) return;
    const id = videoId(el);
    if (!id) return;
    if (cache.has(id)) { apply(el, cache.get(id)); return; }
    if (!pending.has(id)) { pending.set(id, new Set()); queue.push(id); }
    pending.get(id).add(el);
    pump();
  };

  let timer;
  const dirty = new Set();
  const flush = () => {
    timer = null;
    for (const el of dirty) handle(el);
    dirty.clear();
  };
  const mark = el => { dirty.add(el); if (!timer) timer = setTimeout(flush, 50); };
  // A changed node inside a snippet marks that snippet; an added subtree marks the snippets in it.
  const inside = node => {
    const el = node.nodeType === 1 ? node : node.parentElement;
    const own = el?.closest(snippetSelector);
    if (own) mark(own);
    return Boolean(own);
  };
  const added = node => {
    if (inside(node) || node.nodeType !== 1) return;
    for (const el of node.querySelectorAll(snippetSelector)) mark(el);
  };
  // YouTube recycles result renderers, so text and link changes both count.
  new MutationObserver(mutations => {
    for (const mutation of mutations) {
      if (mutation.type === 'attributes') {
        const card = mutation.target.closest?.('ytd-video-renderer');
        if (card) for (const el of card.querySelectorAll(snippetSelector)) mark(el);
      } else {
        if (!inside(mutation.target)) for (const node of mutation.addedNodes) added(node);
      }
    }
  }).observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['href'] });
  for (const el of document.querySelectorAll(snippetSelector)) mark(el);
  agDebug('youtube-snippets: active');
})();
