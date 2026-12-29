// Userscript diagnostics: the "Copy diagnostics" report and the debug-mode selector health check.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const { read } = require('./helpers.js');

const VERSION = require('../package.json').version;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const SERP = 'https://www.google.com.br/search?q=secret+query&hl=pt-BR&sei=abc#frag';

// A translated result card in the Dec 2026 layout: both titles, and the
// "Traduzido pelo Google · Ver original" toggle pair.
const translatedCard = (id, text = 'Título traduzido') =>
  `<div class="MjjYud" id="${id}" data-hveid="x"><div class="uIV6Ge">` +
  `<a href="https://example.com/post?utm=1" ping="/url?sa=t"><h3>${text}</h3></a>` +
  '<img src="data:image/png;base64,AAAA" style="width:16px">' +
  '<div><span>Traduzido pelo Google</span><span jsaction="click:abc" role="button">Ver original</span>' +
  '<span>Traduzido pelo Google</span><span jsaction="click:def" role="button" style="display:none">Ver tradução</span></div>' +
  '</div></div>';
const account = '<header><a id="account" aria-label="Conta do Google: Jane Doe (jane@example.com)" ' +
  'href="https://accounts.google.com/SignOutOptions"><img src="https://lh3.googleusercontent.com/a/avatar"></a></header>';

// Runs the userscript on a jsdom page. Long timers (the health check's delay) fire at once.
function run(html, url, { settings = null, debug = false, clipboard = true } = {}) {
  const dom = new JSDOM(`<!doctype html><html lang="pt-BR"><body>${html}</body></html>`,
    { url, runScripts: 'outside-only', pretendToBeVisual: true });
  const { window } = dom;
  const warnings = [];
  const copied = [];
  let openSettings = null;
  const realTimeout = window.setTimeout.bind(window);
  window.setTimeout = (callback, ms, ...args) => realTimeout(callback, ms >= 3000 ? 0 : ms, ...args);
  window.console.warn = (...args) => warnings.push(args.map(String).join(' '));
  window.console.debug = () => {};
  if (debug) window.localStorage.setItem('agOriginalLanguageDebug', '1');
  // The panel uses a closed shadow root; open it here so the test can look inside.
  const attach = window.Element.prototype.attachShadow;
  window.Element.prototype.attachShadow = function () { return attach.call(this, { mode: 'open' }); };
  Object.assign(window, {
    GM_getValue: (key, fallback) => (key === 'settings' && settings ? settings : fallback),
    GM_setValue() {},
    GM_registerMenuCommand: (name, callback) => { if (name === 'Settings') openSettings = callback; },
  });
  if (clipboard) window.GM_setClipboard = text => copied.push(text);
  window.eval(read('untranslate-web.user.js'));
  return { dom, window, warnings, copied, openSettings: () => openSettings() };
}

async function copyDiagnostics(page) {
  page.openSettings();
  const root = page.window.document.querySelector('#untranslate-web-settings').shadowRoot;
  [...root.querySelectorAll('button')].find(button => button.textContent === 'Copy diagnostics').click();
  await sleep(10);
  return root;
}

async function testReport() {
  const longText = 'palavra '.repeat(1000);
  const page = run(`${account}<div id="search"><div id="rso">${translatedCard('a')}${translatedCard('b', longText)}</div></div>`, SERP);
  await sleep(20);
  const root = await copyDiagnostics(page);
  assert.equal(page.copied.length, 1, 'Copied with GM_setClipboard');
  const report = page.copied[0];
  assert.equal(root.querySelector('textarea').value, report, 'The report is shown for review too');
  assert.match(root.querySelector('.diagnostics p').textContent, /^Copied/);

  assert.ok(report.startsWith(`Untranslate Web ${VERSION} diagnostics\n`));
  assert.ok(report.includes('Page: https://www.google.com.br/search?q=…&hl=pt-BR&sei=…#…'), 'Query values blanked, hl kept');
  assert.match(report, /Document: lang=pt-BR/);
  assert.match(report, /google-search \[main\]: started/);
  assert.match(report, /google-no-ai \[extra\]: off/);
  assert.match(report, /Other modules: reddit-links=on, .*youtube-original-thumbnails=on, .*youtube-captions=off/);
  assert.match(report, /Installed: __agOriginalGoogleSearchInstalled/);
  assert.match(report, /google-search \/ Result cards: 2 match\(es\), ok/);
  assert.match(report, /google-search \/ Cards with a translate toggle: 2 match\(es\), info/);
  assert.ok(!/YouTube|youtube-titles \//.test(report.split('Snippets')[0].split('Selector checks:')[1]), 'Only probes for this page');

  // Snippets: structure and the toggle are there, personal data and bulk are not.
  assert.match(report, /--- google-search \/ Result cards \(1 of 2\) ---\n<div class="MjjYud" id="a" data-hveid="x">/);
  assert.ok(report.includes('--- google-search / Cards with a translate toggle (1 of 2) ---\n(same element as google-search / Result cards (1 of 2))'),
    'An element already in the report is referenced, not copied again');
  assert.ok(!report.includes('Result list ('), 'The result list itself is counted, not copied');
  assert.ok(report.includes('<span jsaction="click:abc" role="button">Ver original</span>'));
  assert.ok(report.includes('href="https://example.com/post?utm=…"'), 'Link query values blanked');
  assert.ok(!report.includes('secret'), 'No search query');
  assert.ok(!/jane|Jane|googleusercontent|accounts\.google/.test(report), 'No account name, e-mail or avatar');
  assert.ok(!/base64|ping=|width:16px/.test(report), 'No image data, tracking or inline styles');
  assert.ok(report.includes('role="button" style="display:none">Ver tradução'), 'Only the display declaration is kept');
  assert.ok(report.includes('palavra palavra') && !report.includes(longText.trim()), 'Long text is shortened');
  assert.ok(report.length < 60000 + 500);
  page.window.close();
}

async function testClipboardFallback() {
  const page = run(`<div id="search"><div id="rso">${translatedCard('a')}</div></div>`, SERP, { clipboard: false });
  const root = await copyDiagnostics(page);
  assert.match(root.querySelector('.diagnostics p').textContent, /^Could not copy/, 'jsdom has no clipboard: the text is offered to copy by hand');
  assert.match(root.querySelector('textarea').value, /diagnostics/);
  page.window.close();
}

async function testSnippetCaps() {
  // A huge card is cut, and many matches stay within the per-probe limit.
  const huge = '<div class="MjjYud" id="huge">' + '<div>'.repeat(60) + 'texto longo '.repeat(12) + '</div>'.repeat(60) +
    Array.from({ length: 80 }, () => `<p>${'texto '.repeat(20)}</p>`).join('') + '</div>';
  const cards = Array.from({ length: 40 }, (_, i) => translatedCard(`c${i}`)).join('');
  const page = run(`<div id="search"><div id="rso">${huge}${cards}</div></div>`, SERP);
  await sleep(20);
  await copyDiagnostics(page);
  const report = page.copied[0];
  assert.equal((report.match(/--- google-search \/ Cards with a translate toggle/g) || []).length, 3, 'Three snippets per probe at most');
  const first = report.split('--- google-search / Result cards (1 of 41) ---\n')[1].split('\n---')[0];
  assert.ok(first.startsWith('<div class="MjjYud" id="huge">'));
  assert.ok(first.length <= 4000 + ' …[cut]'.length && first.endsWith('…[cut]'), 'One snippet is capped');
  assert.ok(first.includes('<div>…</div>'), 'Nesting is capped');
  page.window.close();
}

async function testHealthCheck() {
  // Debug on, the results have titles but no card wrapper Google is known to use: one warning.
  let page = run('<div id="search"><div id="rso"><div><a href="https://example.com/"><h3>t</h3></a></div></div></div>', SERP, { debug: true });
  await sleep(50);
  page.window.document.dispatchEvent(new page.window.Event('yt-navigate-finish'));
  await sleep(50);
  const cardWarnings = page.warnings.filter(text => text.includes('"Result cards" matched nothing'));
  assert.equal(cardWarnings.length, 1, 'Warns once');
  assert.match(cardWarnings[0], new RegExp(`^\\[Untranslate Web ${VERSION.replace(/\./g, '\\.')}\\] google-search:`));
  assert.match(cardWarnings[0], /Selector: \.MjjYud, \[data-dsrp\]/);
  assert.ok(!page.warnings.some(text => text.includes('Cards with a translate toggle')), 'Informational probes never warn');
  assert.ok(!page.warnings.some(text => text.includes('AI Overview')), 'Modules that are off are not checked');
  page.window.close();

  // Debug off: silent.
  page = run('<div id="search"><div id="rso"><div><a href="https://example.com/"><h3>t</h3></a></div></div></div>', SERP);
  await sleep(50);
  assert.deepEqual(page.warnings, []);
  page.window.close();

  // Nothing to check (no results on the page): silent. Healthy page: silent.
  page = run('<div id="search"><div id="rso"></div></div>', SERP, { debug: true });
  await sleep(50);
  assert.deepEqual(page.warnings, [], '"when" content missing: no warning');
  page.window.close();
  page = run(`<div id="search"><div id="rso">${translatedCard('a')}</div></div>`, SERP, { debug: true });
  await sleep(50);
  assert.deepEqual(page.warnings, []);
  page.window.close();

  // Other Google tabs (Images, AI Mode) have no result cards: not checked.
  page = run('<div id="search"><div id="rso"><div><a href="https://example.com/"><h3>t</h3></a></div></div></div>',
    'https://www.google.com/search?q=x&udm=2', { debug: true });
  await sleep(50);
  assert.deepEqual(page.warnings, []);
  page.window.close();

  // Hide AI on: the AI Overview content is there but its known wrapper is not, so the
  // CSS no longer hides it before paint.
  page = run(`<div id="search"><div id="rso"><div><div data-async-type="folsrch">AI</div></div>${translatedCard('a')}</div></div>`,
    SERP, { debug: true, settings: { 'google-no-ai': true } });
  await sleep(50);
  assert.equal(page.warnings.filter(text => text.includes('google-no-ai: "AI Overview wrapper" matched nothing')).length, 1);
  page.window.close();
  page = run('<div class="SLPe5b M8OgIe" jsname="Ya7sxe"><div class="NmCNL"><div id="oFNiHe"><div data-async-type="folsrch">AI</div></div></div></div>' +
    `<div id="search"><div id="rso">${translatedCard('a')}</div></div>`, SERP, { debug: true, settings: { 'google-no-ai': true } });
  await sleep(50);
  assert.deepEqual(page.warnings, []);
  page.window.close();
}

// YouTube: video cards on Home whose title link no known selector reaches.
async function testHealthCheckYouTube() {
  const unknownCard = '<ytd-browse><div class="new-card"><a href="/watch?v=abcdefghijk"><span>Título</span></a></div></ytd-browse>';
  let page = run(unknownCard, 'https://www.youtube.com/', { debug: true });
  await sleep(50);
  assert.equal(page.warnings.filter(text => text.includes('youtube-titles: "Home video titles" matched nothing')).length, 1);
  assert.ok(!page.warnings.some(text => text.includes('Watch page title')), 'Watch page probes do not apply on Home');
  page.window.close();
  const knownCard = '<ytd-browse><yt-lockup-view-model><a class="yt-lockup-metadata-view-model__title" href="/watch?v=abcdefghijk">' +
    '<span>Título</span></a></yt-lockup-view-model></ytd-browse>';
  page = run(knownCard, 'https://www.youtube.com/', { debug: true });
  await sleep(50);
  assert.ok(!page.warnings.some(text => text.includes('Home video titles')));
  page.window.close();
}

// build.py refuses to build when a checked probe names a selector its module does not use.
function testStaleProbeGuard() {
  const python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
  const script = [
    'import dataclasses, build',
    'assert build.stale_probes() == [], build.stale_probes()',
    "m = build.MODULE['google-search']",
    "probe = build.Probe('Old cards', 'div.tF2Cxc, .MjjYud')",
    'build.MODULES[build.MODULES.index(m)] = dataclasses.replace(m, probes=(probe,))',
    "assert build.stale_probes() == ['google-search: div.tF2Cxc'], build.stale_probes()",
    "assert build.selector_parts('a:has(b, c), d') == ['a:has(b, c)', 'd']",
  ].join('\n');
  execFileSync(python, ['-B', '-c', script], { cwd: path.join(__dirname, '..', 'scripts'), stdio: 'inherit' });
}

async function main() {
  await testReport();
  await testClipboardFallback();
  await testSnippetCaps();
  await testHealthCheck();
  await testHealthCheckYouTube();
  testStaleProbeGuard();
  console.log('PASS: diagnostics report, privacy trimming, size caps, clipboard fallback, selector health check, stale probe guard');
}
main().catch(err => { console.error(err); process.exitCode = 1; });
