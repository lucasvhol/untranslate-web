/* YouTube original thumbnails.
   YouTube serves localized ("translated") thumbnails from
   i.ytimg.com/vi_lc/<id>/<size>_<lang>.jpg (verified on www.youtube.com, Dec 2026:
   vi_lc/<id>/hq720_pt.jpg on search results), while the uploader's original stays at
   i.ytimg.com/vi/<id>/<size>.jpg. Idea from YouG-o/YouTube-No-Translation (AGPL-3.0);
   this is an independent implementation, no code was copied. */
(() => {
  'use strict';
  if (window.__agOriginalThumbnailsInstalled) return;
  window.__agOriginalThumbnailsInstalled = true;
  /* @include lib/debug.js */

  const idPattern = /^[\w-]{11}$/;
  // <host>/vi_lc/<id>/<size>_<lang>.<ext> (also the webp variant vi_webp_lc).
  const localized = /\/vi(_webp)?_lc\/([^/?#]+)\/([a-z0-9]+?)_[a-z]{2,3}(?:[-_][a-z0-9]{2,4})?\.(jpg|webp)\b/i;
  const idFromCard = img => {
    const card = img.closest('a[href*="/watch?v="], a[href*="/shorts/"]') ||
      img.closest('ytd-rich-item-renderer, ytd-video-renderer, ytd-compact-video-renderer, ytd-grid-video-renderer, ' +
        'yt-lockup-view-model, ytm-shorts-lockup-view-model, ytm-video-with-context-renderer')
        ?.querySelector('a[href*="/watch?v="], a[href*="/shorts/"]');
    if (!card) return null;
    try {
      const url = new URL(card.getAttribute('href'), location.href);
      const id = url.pathname.startsWith('/shorts/') ? url.pathname.split('/')[2] : url.searchParams.get('v');
      return idPattern.test(id || '') ? id : null;
    } catch (_) { return null; }
  };

  // Originals to try, best first: the same size as the localized image (hq720 keeps
  // the 16:9 frame), then hqdefault, which every video has. If all fail, the
  // translated image comes back and that element is not touched again.
  const failed = new WeakSet();
  const restore = img => {
    if (failed.has(img)) return;
    const src = img.getAttribute('src');
    const match = typeof src === 'string' && localized.exec(src);
    if (!match) return;
    const id = idPattern.test(match[2]) ? match[2] : idFromCard(img);
    if (!id) return;
    const [, webp, , size, ext] = match;
    const candidates = [...new Set([
      webp ? `https://i.ytimg.com/vi_webp/${id}/${size}.${ext}` : `https://i.ytimg.com/vi/${id}/${size}.jpg`,
      `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
    ])];
    let attempt = 0;
    const stop = () => { img.removeEventListener('error', next); img.removeEventListener('load', check); };
    const next = () => {
      if (img.getAttribute('src') !== candidates[attempt]) return stop();
      attempt += 1;
      if (attempt < candidates.length) { img.setAttribute('src', candidates[attempt]); return; }
      stop();
      failed.add(img);
      img.setAttribute('src', src);
    };
    // A missing size answers 404 with a 120x90 grey placeholder, which Chrome shows
    // as a loaded image instead of firing error.
    const check = () => {
      if (img.getAttribute('src') !== candidates[attempt]) return stop();
      if (img.naturalWidth === 120 && img.naturalHeight === 90) next();
      else stop();
    };
    img.addEventListener('error', next);
    img.addEventListener('load', check);
    img.removeAttribute('srcset');
    img.setAttribute('src', candidates[0]);
    agDebug('thumbnails: original restored', id);
  };

  const scan = root => {
    if (root.nodeType !== 1) return;
    if (root.tagName === 'IMG') restore(root);
    for (const img of root.querySelectorAll('img[src*="_lc/"]')) restore(img);
  };
  // Runs from document-start, so images are swapped before they are painted.
  new MutationObserver(mutations => {
    for (const mutation of mutations) {
      if (mutation.type === 'attributes') restore(mutation.target);
      else for (const node of mutation.addedNodes) scan(node);
    }
  }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });
  scan(document.documentElement);
})();
