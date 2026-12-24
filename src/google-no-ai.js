/* Collapse the whole Google AI Overview block, not only the part a selector reaches.
   Userscript only; the AdGuard and uBlock lists keep their cosmetic rules.

   Hiding just the AI content ([data-async-type="folsrch"]) leaves its wrappers in
   place: their reserved height, the "Show more" button and the divider stay as an
   empty gap above the results. Google's wrapper classes change often, so instead of
   naming them, each AI node is followed up to the highest ancestor that holds nothing
   else worth keeping (no organic result, no "People also ask", no outbound link) and
   that ancestor is hidden.

   Runs from document-start in a MutationObserver: callbacks run as microtasks, before
   the browser paints, so the block is collapsed as the parser inserts it. The HTML is
   streamed, so an ancestor can look empty when the AI node arrives and only later
   receive results; every batch that adds content under a collapsed block checks it
   again, also before paint. */
(() => {
  'use strict';
  if (window.__agGoogleNoAiInstalled) return;
  window.__agGoogleNoAiInstalled = true;
  /* @include lib/debug.js */

  const attr = 'data-untranslate-hidden';
  // Keep the first two in step with GOOGLE_AI_SELECTORS in build.py: the wrapper that
  // is in the first HTML chunk, before the folsrch markers arrive.
  const ai = 'div.M8OgIe[jsname="Ya7sxe"], div.M8OgIe:has(> * > #oFNiHe), ' +
    '[data-async-type="folsrch"], [id^="folsrch"], #m-x-content';
  // The walk never goes past these: they hold every result on the page.
  // A "People also ask" question loads an AI answer inside itself when clicked; the
  // walk must hide that answer, never the question or the list around it.
  const stop = 'html, body, main, [role="main"], #main, #rcnt, #center_col, #search, #rso, #botstuff, ' +
    '.related-question-pair, [data-initq]';
  // Content that is not part of the AI Overview: organic titles, "People also ask"
  // questions, other result blocks and links that leave Google.
  const keep = 'h3, [data-initq], .related-question-pair, .MjjYud, [data-dsrp], a[href]';
  const googleHost = /(^|\.)google\.[a-z.]+$/;
  const leavesGoogle = link => {
    try {
      const url = new URL(link.getAttribute('href'), location.href);
      // /url?q= redirects lead to another site; other Google links (Learn more,
      // feedback, AI Mode) belong to the AI block.
      return !googleHost.test(url.hostname) || url.pathname === '/url';
    } catch (_) { return false; }
  };
  const keeps = el => el.nodeName !== 'A' || leavesGoogle(el);
  // True if `parent` holds content worth keeping outside every AI node in it.
  const holdsOther = parent => {
    for (const el of parent.querySelectorAll(keep)) {
      if (!keeps(el) || el.closest(ai)) continue;
      return true;
    }
    return false;
  };
  const target = node => {
    let block = node;
    for (let parent = node.parentElement; parent && !parent.matches(stop); parent = parent.parentElement) {
      if (holdsOther(parent)) break;
      block = parent;
    }
    return block;
  };

  const style = document.createElement('style');
  style.textContent = `[${attr}]{display:none!important}`;
  const attachStyle = () => {
    if (!style.isConnected) (document.head || document.documentElement)?.append(style);
  };

  const marked = new Set();
  const collapse = () => {
    if (!document.documentElement) return;
    const wanted = new Set();
    for (const node of document.querySelectorAll(ai)) {
      // A nested AI node is covered by its outer one.
      if (node.parentElement?.closest(ai)) continue;
      wanted.add(target(node));
    }
    for (const el of marked) if (!wanted.has(el)) { el.removeAttribute(attr); marked.delete(el); }
    for (const el of wanted) {
      if (!marked.has(el)) { el.setAttribute(attr, ''); marked.add(el); agDebug('google-no-ai: collapsed', el); }
    }
  };
  // Only an added AI node, or content added inside a collapsed block (which may then
  // hold a result and must shrink), can change the answer. Removals can let a block
  // grow again, so any removal while something is collapsed checks again.
  const matters = node => {
    if (node.nodeType !== 1) return false;
    if (node.matches(ai) || node.querySelector(ai)) return true;
    for (const el of marked) if (el.contains(node)) return true;
    return false;
  };
  const onMutations = mutations => {
    attachStyle();
    for (const mutation of mutations) {
      if ((mutation.removedNodes.length && marked.size) || [...mutation.addedNodes].some(matters)) { collapse(); return; }
    }
  };
  attachStyle();
  collapse();
  if (document.documentElement) {
    new MutationObserver(onMutations).observe(document.documentElement, { childList: true, subtree: true });
  }
  document.addEventListener('DOMContentLoaded', collapse, { once: true });
})();
