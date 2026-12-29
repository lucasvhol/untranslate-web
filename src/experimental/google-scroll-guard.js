/* EXPERIMENTAL: stop Google Search from jumping when "See original" is clicked for you.
   Idea from lnoss/no-google-search-translation (GPL-3.0, its issue #44): switching
   a card to the original changes its height and can scroll the page. This is an
   independent implementation; no code was copied.
   Only programmatic clicks (isTrusted === false) on Google's toggle start the
   guard, so your own clicks and the browser's back-button scroll restore are
   never touched. Any wheel, touch or key from you ends the guard at once. */
(() => {
  'use strict';
  if (window.__agExperimentalScrollGuardInstalled) return;
  window.__agExperimentalScrollGuardInstalled = true;
  /* @include lib/debug.js */

  const toggle = 'span[jsaction][role="button"]';
  const settleMs = 250; // No layout change for this long means the page settled.
  const maxMs = 2000;
  const intentKeys = new Set(['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', 'Home', 'End', ' ']);
  let guard = null;

  const stop = restore => {
    if (!guard) return;
    const { y, observer, settle, limit } = guard;
    guard = null;
    observer.disconnect();
    clearTimeout(settle);
    clearTimeout(limit);
    removeEventListener('scroll', onScroll);
    if (restore && scrollY !== y) scrollTo(scrollX, y);
  };
  const onScroll = () => { if (guard && scrollY !== guard.y) scrollTo(scrollX, guard.y); };
  const userIntent = event => {
    if (event.type === 'keydown' && !intentKeys.has(event.key)) return;
    if (event.isTrusted) stop(false);
  };
  for (const type of ['wheel', 'touchstart', 'mousedown', 'keydown']) {
    addEventListener(type, userIntent, { capture: true, passive: true });
  }

  const start = () => {
    if (guard) { // Several cards are switched in a row: keep the first position.
      clearTimeout(guard.settle);
      guard.settle = setTimeout(() => stop(true), settleMs);
      return;
    }
    const observer = new MutationObserver(() => {
      if (!guard) return;
      clearTimeout(guard.settle);
      guard.settle = setTimeout(() => stop(true), settleMs);
    });
    guard = { y: scrollY, observer, settle: setTimeout(() => stop(true), settleMs), limit: setTimeout(() => stop(true), maxMs) };
    observer.observe(document.body || document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style', 'hidden'] });
    addEventListener('scroll', onScroll, { passive: true });
    agDebug('scroll-guard: holding', guard.y);
  };

  addEventListener('click', event => {
    if (event.isTrusted) return;
    const target = event.target?.closest?.(toggle);
    if (target && target.closest('#search, #rso')) start();
  }, true);
})();
