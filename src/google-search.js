/* Conservative Google Search original-language restoration.
   Based on MIT-licensed research by EstebanAlpha:
   https://greasyfork.org/en/scripts/570066-google-search-no-auto-translate */
(() => {
  'use strict';
  if (window.__agOriginalGoogleSearchInstalled) return;
  const isSearch = () => {
    const url = new URL(location.href);
    return (url.pathname === '/search' || (url.pathname === '/' && url.searchParams.has('q'))) &&
      !url.searchParams.getAll('udm').includes('50') && !url.searchParams.has('tbm');
  };
  if (!isSearch()) return;
  window.__agOriginalGoogleSearchInstalled = true;
  /* @include lib/debug.js */
  /* @include lib/translated-url.js */

  const roots = '#search, #rso';
  const cards = '.MjjYud, [data-dsrp]';
  // AI Overview containers. folsrch is the async AI Overview block that AdGuard's
  // Other annoyances filter also targets.
  const protectedSelectors = '#m-x-content, [data-attrid*="ai_overview"], [data-attrid*="ai-overview"], ' +
    '[id^="folsrch"], [data-async-type="folsrch"], ' +
    '[role="dialog"], [role="complementary"], #rhs, #kp-wp-tab-overview';
  const protectedNode = el => {
    if (!el || el.closest(protectedSelectors)) return true;
    return Boolean(el.closest('[data-hveid]')?.querySelector('#m-x-content'));
  };
  const eligible = card => Boolean(card?.closest(roots)) &&
    !protectedNode(card) && !card.querySelector(protectedSelectors);
  const titleLink = block => {
    const links = Array.from(block.querySelectorAll('a[href]')).filter(a =>
      a.querySelector('h3') || a.closest('h3'));
    return links.length === 1 ? links[0] : null;
  };
  const directUrl = href => {
    try {
      const url = new URL(href);
      return isSafeOriginal(url) ? url.href : null;
    } catch (_) { return null; }
  };

  // Current layout (verified Dec 2026): both versions are rendered in the card,
  // both title links already point at the original page, and Google shows a
  // "Translated by Google · See original" toggle pair. Clicking Google's own
  // toggle switches title and snippet together and keeps "Show translation" usable.
  const shown = el => {
    if (typeof el.checkVisibility === 'function') return el.checkVisibility();
    for (let node = el; node && node.nodeType === 1; node = node.parentElement) {
      if (node.hidden || getComputedStyle(node).display === 'none') return false;
    }
    return true;
  };
  // Google binds its toggle handlers asynchronously, so a click sent at
  // DOMContentLoaded can land before they exist and do nothing. A card counts as
  // done only once it has really switched; a click that went nowhere is retried a
  // few times. After that the card is left alone, so the user can switch back.
  const toggleState = new WeakMap(); // card -> { tries, at, done }
  const maxToggleTries = 4;
  const toggleRetryMs = 400;
  let toggleTimer = null;
  const retryToggleLater = () => {
    if (!toggleTimer) toggleTimer = setTimeout(() => { toggleTimer = null; schedule(); }, toggleRetryMs);
  };
  const switched = toggles => !shown(toggles[0]) && shown(toggles[1]);
  // Any real click inside a card ends our attempts there: it is the user's choice now.
  document.addEventListener('click', event => {
    if (!event.isTrusted) return;
    const state = toggleState.get(event.target?.closest?.(cards));
    if (state) state.done = true;
  }, true);
  const clickToggle = (state, toggles) => {
    state.tries++;
    state.at = Date.now();
    toggles[0].click();
    if (switched(toggles)) state.done = true; // Handler already bound and synchronous.
    else retryToggleLater();
  };
  const showOriginal = card => {
    const state = toggleState.get(card);
    if (state?.done) return true;
    const toggles = Array.from(card.querySelectorAll('span[jsaction][role="button"]')).filter(el =>
      el.closest(cards) === card && !protectedNode(el) &&
      (el.previousElementSibling?.textContent || '').includes('Google'));
    if (toggles.length !== 2) return Boolean(state);
    if (state) {
      if (switched(toggles)) { state.done = true; return true; }
      if (state.tries >= maxToggleTries) { state.done = true; agDebug('google-search: toggle never switched'); return true; }
      if (Date.now() - state.at < toggleRetryMs) { retryToggleLater(); return true; }
      clickToggle(state, toggles);
      return true;
    }
    if (!shown(toggles[0]) || shown(toggles[1])) return false;
    const titles = Array.from(card.querySelectorAll('a[href]')).filter(a => a.querySelector('h3'));
    if (titles.length !== 2 || titles[0].href !== titles[1].href || !directUrl(titles[0].href)) return false;
    const fresh = { tries: 0, at: 0, done: false };
    toggleState.set(card, fresh);
    clickToggle(fresh, toggles);
    agDebug('google-search: clicked see original');
    return true;
  };

  // Reddit machine-translates threads itself and serves them at ?tl=<lang> URLs
  // with hreflang alternates, so Google shows the translated title and snippet
  // to users in that language, sometimes linking the plain thread URL. There is
  // no "See original" toggle and the original text is not in the page. Google's
  // -inurl: operator can't exclude them either: it treats "tl=" as a search term
  // and the results change completely. What the page does hold is Reddit's URL
  // slug, which is built from the original title. So:
  //  1. Strip tl from organic Reddit result links (hover, copy and click).
  //  2. When the title shares few words with its slug, show the slug as the
  //     title. It is lowercase and unpunctuated, and the translated title stays
  //     available as a tooltip. The snippet can't be recovered and is left as is.
  const isReddit = host => host === 'reddit.com' || host.endsWith('.reddit.com');
  // Google sometimes wraps result links in /url?q=<target>.
  const target = href => {
    const url = new URL(href, location.href);
    if (!/^www\.google\./.test(url.hostname) || url.pathname !== '/url') return url;
    return new URL(url.searchParams.get('q') || url.searchParams.get('url') || '');
  };
  const translatedReddit = href => {
    try {
      const url = target(href);
      if (!['http:', 'https:'].includes(url.protocol) || !isReddit(url.hostname) || !url.searchParams.has('tl')) return null;
      url.searchParams.delete('tl');
      return url.href;
    } catch (_) { return null; }
  };
  const words = text => text.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/['’]/g, '').split(/[^a-z0-9]+/).filter(word => word.length >= 3);
  // Returns the slug as a title when the shown title is a translation of it.
  // Short slugs (e.g. non-Latin titles) give no signal.
  const subredditSuffix = /\s+[:|\-–]\s+r(?:\/[\w-]*)?\s*(?:\.\.\.|…)?$/i;
  // Sitelinks under a result ("Impossível alterar ... : r/whatsapp") are plain
  // links with no h3. Only a text-only link counts: the site-name line (favicon,
  // cite, "Reddit · r/x · 9 comments") and other decorated links are left alone.
  const sitelink = link => !link.querySelector('h3, img, svg, cite, [role="img"]') &&
    !/[·›]/.test(link.textContent);
  const slugTitle = (link, heading) => {
    try {
      const url = target(link.href);
      const match = isReddit(url.hostname) && url.pathname.match(/^\/r\/[^/]+\/comments\/[a-z0-9]+\/([^/]+)/i);
      if (!match) return null;
      const slug = decodeURIComponent(match[1]).replace(/_/g, ' ').trim();
      const slugWords = new Set(words(slug));
      // Sitelinks end in " : r/subreddit", often cut short ("Title : r ...").
      const title = heading.textContent.trim().replace(subredditSuffix, '');
      const cut = /(?:\.\.\.|…)$/.test(title);
      const titleWords = words(title.replace(/(?:\.\.\.|…)$/, ''));
      if (cut) titleWords.pop(); // The last word may be cut off.
      const unique = new Set(titleWords);
      if (slugWords.size < 3 || unique.size < 3) return null;
      const shared = [...unique].filter(word => slugWords.has(word)).length;
      if (shared / Math.min(slugWords.size, unique.size) >= 0.6) return null;
      return slug.charAt(0).toUpperCase() + slug.slice(1);
    } catch (_) { return null; }
  };
  // While the page is still loading, the parser may not have finished the title
  // text yet. Once anything in the card follows the heading (the snippet does),
  // the heading is complete.
  const parsed = (heading, card) => {
    if (document.readyState !== 'loading') return true;
    for (let node = heading; node && node !== card; node = node.parentNode) {
      if (node.nextSibling) return true;
    }
    return false;
  };
  const fixRedditLink = link => {
    if (link.nodeType !== 1 || !link.matches('a[href*="reddit.com"]') || protectedNode(link)) return;
    const card = link.closest(cards);
    if (!card || !eligible(card)) return;
    const original = translatedReddit(link.href);
    if (original) link.href = original;
    const heading = link.querySelector('h3') || link.closest('h3') || (sitelink(link) ? link : null);
    if (!heading || !parsed(heading, card)) return;
    const title = slugTitle(link, heading);
    if (!title) return;
    heading.title = heading.textContent.trim();
    heading.textContent = title; // Matches its slug now, so this runs once.
    agDebug('google-search: Reddit title from URL', title);
  };
  const fixReddit = card => {
    for (const link of card.querySelectorAll('a[href*="reddit.com"]')) fixRedditLink(link);
  };
  // No-flash path: MutationObserver callbacks run as microtasks, before the
  // browser paints, so titles are swapped as the parser inserts them. The slug
  // is in the page, so no waiting or hiding is needed. Only the changed nodes
  // and their surroundings are looked at, with no layout reads.
  const redditSelector = 'a[href*="reddit.com"]';
  const fixRedditIn = node => {
    const el = node.nodeType === 1 ? node : node.parentElement;
    if (!el) return;
    const link = el.closest(redditSelector);
    if (link) { fixRedditLink(link); return; }
    // A later sibling arrived: the heading before it in the same card is complete.
    const card = el.closest(cards);
    if (card) { fixReddit(card); return; }
    if (node.nodeType === 1) for (const inner of el.querySelectorAll(redditSelector)) fixRedditLink(inner);
  };
  const watchReddit = () => {
    const root = document.documentElement;
    if (!root) return;
    for (const link of root.querySelectorAll(redditSelector)) fixRedditLink(link);
    new MutationObserver(mutations => {
      if (!isSearch()) return;
      for (const mutation of mutations) {
        if (mutation.type === 'characterData' || mutation.type === 'attributes') { fixRedditIn(mutation.target); continue; }
        for (const node of mutation.addedNodes) fixRedditIn(node);
      }
    }).observe(root, { childList: true, subtree: true, characterData: true,
      attributes: true, attributeFilter: ['href'] });
  };

  // Restore only our own changes when a result disappears or is reused.
  const applied = new Map();
  const snapshot = el => ({ display: el.style.getPropertyValue('display'),
    priority: el.style.getPropertyPriority('display'), hidden: el.hidden });
  const same = (a, b) => a.display === b.display && a.priority === b.priority && a.hidden === b.hidden;
  const originalState = el => {
    const entry = applied.get(el);
    const now = snapshot(el);
    return entry && same(now, entry.after) ? entry.before : now;
  };
  const wasHidden = el => {
    const state = originalState(el);
    return state.hidden || state.display === 'none';
  };
  const setState = (el, state) => {
    if (state.display) el.style.setProperty('display', state.display, state.priority);
    else el.style.removeProperty('display');
    if (el.hidden !== state.hidden) el.hidden = state.hidden;
  };
  const reconcile = desired => {
    for (const [el, entry] of applied) {
      if (desired.has(el)) continue;
      if (same(snapshot(el), entry.after)) setState(el, entry.before);
      applied.delete(el);
    }
    for (const [el, hide] of desired) {
      const before = originalState(el);
      const after = hide ? { ...before, display: 'none', priority: 'important' }
        : { ...before, hidden: false, display: before.display === 'none' ? '' : before.display,
            priority: before.display === 'none' ? '' : before.priority };
      if (!same(snapshot(el), after)) setState(el, after);
      if (!same(before, after)) applied.set(el, { before, after });
      else applied.delete(el);
    }
  };

  const restore = () => {
    const desired = new Map();
    if (!isSearch()) { reconcile(desired); return; }
    let count = 0;
    for (const card of document.querySelectorAll('#search .MjjYud, #search [data-dsrp], #rso .MjjYud, #rso [data-dsrp]')) {
      if (!eligible(card)) continue;
      fixReddit(card);
      if (showOriginal(card)) { count++; continue; }
      const parents = new Set(Array.from(card.querySelectorAll('.uIV6Ge'))
        .filter(block => block.closest(cards) === card && !protectedNode(block))
        .map(block => block.parentElement));
      const verified = [];
      for (const parent of parents) {
        const blocks = Array.from(parent.children).filter(el => el.classList.contains('uIV6Ge'));
        if (blocks.length !== 2) continue;
        const entries = blocks.map(block => ({ block, link: titleLink(block) }));
        if (entries.some(e => !e.link || protectedNode(e.link))) continue;
        const translated = entries.filter(e => getOriginalUrl(e.link.href));
        if (translated.length !== 1) continue;
        const original = entries.find(e => e !== translated[0]);
        if (directUrl(original.link.href) !== getOriginalUrl(translated[0].link.href)) continue;
        if (!wasHidden(original.block) || wasHidden(translated[0].block)) continue;
        verified.push({ translated: translated[0].block, original: original.block });
      }
      if (verified.length !== 1) continue;
      const pair = verified[0];
      desired.set(pair.translated, true);
      desired.set(pair.original, false);
      const wrappers = Array.from(card.querySelectorAll('.VwiC3b'))
        .filter(el => el.closest(cards) === card && !protectedNode(el));
      if (wrappers.length === 1) {
        const snippets = Array.from(wrappers[0].querySelectorAll('.Pa9Ggf'));
        if (snippets.length === 2 && snippets.every(el => !protectedNode(el)) &&
          !wasHidden(snippets[0]) && wasHidden(snippets[1])) {
          desired.set(snippets[0], true);
          desired.set(snippets[1], false);
        }
      }
      // Keep explicit translation controls usable.
      count++;
    }
    reconcile(desired);
    if (count) agDebug('google-search: verified organic results', count);
  };

  // Only rewrite an identified organic title on activation, never citation links.
  const fixLink = event => {
    if (!isSearch()) return;
    const link = event.target?.closest?.('a[href]');
    const card = link?.closest(cards);
    if (link && card && eligible(card) && !protectedNode(link)) {
      const reddit = translatedReddit(link.href);
      if (reddit) { link.href = reddit; return; }
    }
    const block = link?.closest('.uIV6Ge');
    if (!block || titleLink(block) !== link || !eligible(block.closest(cards)) || protectedNode(link)) return;
    const original = getOriginalUrl(link.href);
    if (original) link.href = original;
  };
  document.addEventListener('click', fixLink, true);
  document.addEventListener('auxclick', fixLink, true);

  // Coalesced to one pass per frame, run before that frame is painted. Hidden
  // tabs don't render frames, so they fall back to a timer.
  let pending = false;
  const schedule = () => {
    if (pending) return;
    pending = true;
    const run = () => { if (pending) { pending = false; restore(); } };
    if (typeof requestAnimationFrame === 'function' && !document.hidden) requestAnimationFrame(run);
    setTimeout(run, 150);
  };
  // Our own style/hidden writes (reconcile) would otherwise trigger a second,
  // redundant pass over every result after each pass.
  const ownWrite = mutation => mutation.type === 'attributes' &&
    (mutation.attributeName === 'style' || mutation.attributeName === 'hidden') &&
    applied.has(mutation.target) && same(snapshot(mutation.target), applied.get(mutation.target).after);
  const relevant = mutation => {
    if (ownWrite(mutation)) return false;
    const el = mutation.target.nodeType === 1 ? mutation.target : mutation.target.parentElement;
    if (el?.closest(roots) && !protectedNode(el)) return true;
    return mutation.type === 'childList' &&
      [...mutation.addedNodes, ...mutation.removedNodes].some(node => node.nodeType === 1 &&
        (node.matches(roots) || node.querySelector(roots) || node.matches('#m-x-content') || node.querySelector('#m-x-content')));
  };
  const start = () => {
    restore();
    const root = document.body || document.documentElement;
    if (!root) return;
    new MutationObserver(mutations => {
      if (!isSearch() ? applied.size > 0 : mutations.some(relevant)) schedule();
    }).observe(root, { childList: true, subtree: true, attributes: true,
      attributeFilter: ['style', 'hidden', 'href', 'class', 'id', 'data-attrid'] });
  };
  watchReddit();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
  window.addEventListener('pageshow', schedule);
  window.addEventListener('popstate', schedule);
})();
