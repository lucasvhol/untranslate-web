// Behaviour tests for the compiled rules, using a real DOM from jsdom.
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');
const { read, code } = require('./helpers.cjs');

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const page = (html, url) => new JSDOM(`<!doctype html><html><body>${html}</body></html>`, { url, runScripts: 'outside-only', pretendToBeVisual: true });
const place = (el, top) => { el.getBoundingClientRect = () => ({ top, bottom: top + 20 }); };

// Runs the redirect rule against a URL and reports where it navigated.
function proxyRedirect(href, storage) {
  let redirected = null;
  const url = new URL(href);
  const location = { hostname: url.hostname, pathname: url.pathname, href, replace: value => { redirected = value; } };
  vm.runInNewContext(code.proxy(), { location, URL, ...(storage ? { sessionStorage: storage } : {}) });
  return redirected;
}

function testGooDecoding() {
  for (const [href, expected] of [
    // Hyphen rules from Google's published decoding steps.
    ['https://foo-example-com.translate.goog/', 'https://foo.example.com/'],
    ['https://foo--example-com.translate.goog/', 'https://foo-example.com/'],
    ['https://www-example-co-uk.translate.goog/a/b?x=1&_x_tr_sl=en&_x_tr_tl=pt&_x_tr_hl=pt-BR&_x_tr_pto=wapp#top', 'https://www.example.co.uk/a/b?x=1#top'],
    ['https://example-com.translate.goog/?q=a%20b&_x_tr_sl=en', 'https://example.com/?q=a%20b'],
    ['https://example-com.translate.goog/?_x_tr_sch=http&_x_tr_sl=en', 'http://example.com/'],
    ['https://0-mnchen--3ya-de.translate.goog/?_x_tr_enc=0', 'https://xn--mnchen-3ya.de/'],
    ['https://1-example-com.translate.goog/?_x_tr_enc=1', 'https://example.com/'],
    ['https://example-com.translate.goog/?_x_tr_hp=www-', 'https://www.example.com/'],
    // Cannot be decoded with confidence, so the page is left alone.
    ['https://nodots.translate.goog/', null],
    ['https://0-example-com.translate.goog/?_x_tr_enc=0', null], // Invalid punycode.
    ['https://translate-goog.translate.goog/', null],
  ]) assert.equal(proxyRedirect(href), expected, href);
}

function testKeepTranslation() {
  const translated = 'https://example-com.translate.goog/?_x_tr_sl=en';
  assert.equal(proxyRedirect(`${translated}#keep-translation`), null);
  assert.equal(proxyRedirect('https://translate.google.com/translate?u=https%3A%2F%2Fexample.com#keep-translation'), null);
  const values = new Map();
  const storage = { getItem: key => values.get(key) || null, setItem: (key, value) => values.set(key, value) };
  assert.equal(proxyRedirect(`${translated}#keep-translation`, storage), null);
  assert.equal(proxyRedirect('https://example-com.translate.goog/next?_x_tr_sl=en', storage), null, 'Choice lasts for the tab');
}

async function testSearchGoo() {
  const proxy = 'https://example-com.translate.goog/a?_x_tr_sl=en';
  const pair = (id, original = 'https://example.com/a') =>
    '<div class="MjjYud" id="' + id + '"><div>' +
    '<div class="uIV6Ge"><a href="' + proxy + '"><h3>traduzido</h3></a></div>' +
    '<div class="uIV6Ge" style="display:none"><a href="' + original + '"><h3>original</h3></a></div>' +
    '</div><div class="VwiC3b"><span class="Pa9Ggf">traduzido</span><span class="Pa9Ggf" hidden>original</span></div>' +
    '<button class="nlNnsd">Translate</button></div>';
  const dom = page('<div id="search"><div id="rso">' + pair('organic') +
    pair('mismatch', 'https://other.org/a') +
    '<div data-hveid="ai"><div id="m-x-content"></div>' + pair('ai') + '</div>' +
    '<div role="dialog">' + pair('dialog') + '</div>' +
    '<div data-async-type="folsrch">' + pair('folsrch') + '</div>' +
    '<div class="MjjYud"><div class="uIV6Ge"><a id="fallback" href="' + proxy + '"><h3>only translated</h3></a></div></div>' +
    '</div></div><a id="lone" href="' + proxy + '">citation</a>', 'https://www.google.de/search?q=demo');
  const { document } = dom.window;
  dom.window.eval(code.search());
  await sleep(300);
  const blocks = id => document.querySelectorAll('#' + id + ' .uIV6Ge');
  assert.equal(blocks('organic')[0].style.display, 'none');
  assert.equal(blocks('organic')[1].style.display, '');
  assert.equal(document.querySelector('#organic .Pa9Ggf').style.display, 'none');
  assert.equal(document.querySelectorAll('#organic .Pa9Ggf')[1].hidden, false);
  assert.equal(document.querySelector('#organic button').style.display, '');
  for (const id of ['mismatch', 'ai', 'dialog', 'folsrch']) {
    assert.equal(blocks(id)[0].style.display, '', id);
    assert.equal(blocks(id)[1].style.display, 'none', id);
    assert.equal(blocks(id)[0].querySelector('a').href, proxy, id);
  }
  const lone = document.querySelector('#lone');
  lone.addEventListener('click', e => e.preventDefault());
  lone.click();
  assert.equal(lone.href, proxy);
  const fallback = document.querySelector('#fallback');
  fallback.addEventListener('click', e => e.preventDefault());
  fallback.click();
  assert.equal(fallback.href, 'https://example.com/a');
  document.querySelector('#organic .uIV6Ge + .uIV6Ge a').href = 'https://different.org/';
  await sleep(300);
  assert.equal(blocks('organic')[0].style.display, '');
  assert.equal(blocks('organic')[1].style.display, 'none');
  document.querySelector('#rso').insertAdjacentHTML('beforeend', pair('late'));
  await sleep(300);
  assert.equal(blocks('late')[0].style.display, 'none');
  dom.window.history.pushState({}, '', '/search?q=demo&udm=50');
  dom.window.dispatchEvent(new dom.window.PopStateEvent('popstate'));
  await sleep(300);
  assert.equal(blocks('late')[0].style.display, '');
  dom.window.close();
  const ai = page('<div id="search">' + pair('ai-mode') + '</div>', 'https://www.google.com/search?q=x&udm=50');
  ai.window.eval(code.search());
  await sleep(200);
  assert.equal(ai.window.document.querySelector('.uIV6Ge').style.display, '');
  assert.equal(ai.window.__agOriginalGoogleSearchInstalled, undefined);
  ai.window.close();
}

// Layout seen live on google.com.br in Dec 2026: both versions in the card, both
// title links to the original page, and a "Translated by Google · See original" toggle pair.
async function testSearchToggle() {
  const card = (id, label = 'Traduzido pelo Google · ', href2 = 'https://example.com/a') =>
    `<div class="MjjYud" id="${id}"><span><a href="https://example.com/a"><h3>traduzido</h3></a></span>` +
    `<span style="display:none"><a href="${href2}"><h3>original</h3></a></span>` +
    `<div class="t"><div class="on"><span>${label}</span><span jsaction="x" role="button">Ver original (English)</span></div>` +
    `<div class="off" style="display:none"><span>${label}</span><span jsaction="x" role="button">Mostrar tradução</span></div></div></div>`;
  const dom = page('<div id="search"><div id="rso">' + card('ok') + card('nolabel', 'Patrocinado · ') +
    card('mismatch', 'Traduzido pelo Google · ', 'https://other.org/') +
    '<div data-async-type="folsrch">' + card('ai') + '</div></div></div>', 'https://www.google.com.br/search?q=demo');
  const { document } = dom.window;
  const clicks = {};
  for (const button of document.querySelectorAll('[role="button"]')) {
    button.addEventListener('click', () => {
      const id = button.closest('.MjjYud').id;
      clicks[id] = (clicks[id] || 0) + 1;
      const box = button.closest('.t');
      box.querySelector('.on').style.display = 'none';
      box.querySelector('.off').style.display = '';
    });
  }
  dom.window.eval(code.search());
  await sleep(300);
  assert.deepEqual(clicks, { ok: 1 }, 'Only a verified organic translated card is toggled');
  // The user switches back to the translation: do not undo their choice.
  const box = document.querySelector('#ok .t');
  box.querySelector('.on').style.display = '';
  box.querySelector('.off').style.display = 'none';
  document.querySelector('#rso').append(document.createElement('div'));
  await sleep(300);
  assert.deepEqual(clicks, { ok: 1 });
  dom.window.close();
}

// Google binds its toggle handlers late: a click before then does nothing and
// must be retried, a bounded number of times.
async function testSearchToggleRetry() {
  const html = '<div id="search"><div id="rso"><div class="MjjYud" id="late"><span><a href="https://example.com/a"><h3>traduzido</h3></a></span>' +
    '<span style="display:none"><a href="https://example.com/a"><h3>original</h3></a></span>' +
    '<div class="t"><div class="on"><span>Traduzido pelo Google · </span><span jsaction="x" role="button">Ver original</span></div>' +
    '<div class="off" style="display:none"><span>Traduzido pelo Google · </span><span jsaction="x" role="button">Mostrar tradução</span></div></div></div></div></div>';
  const dom = page(html, 'https://www.google.com.br/search?q=demo');
  const { document } = dom.window;
  const button = document.querySelector('.on [role="button"]');
  let clicks = 0;
  let bound = false;
  button.addEventListener('click', () => {
    clicks++;
    if (!bound) return; // Google's handler is not attached yet.
    document.querySelector('.on').style.display = 'none';
    document.querySelector('.off').style.display = '';
  });
  dom.window.eval(code.search());
  await sleep(100);
  assert.equal(clicks, 1, 'First attempt at start');
  bound = true;
  await sleep(700);
  assert.equal(clicks, 2, 'An early click that did nothing is retried');
  assert.equal(document.querySelector('.on').style.display, 'none');
  await sleep(900);
  assert.equal(clicks, 2, 'A switched card is not clicked again');
  dom.window.close();

  // Handlers that never attach: give up after a few tries.
  const dead = page(html, 'https://www.google.com.br/search?q=demo');
  let deadClicks = 0;
  dead.window.document.querySelector('.on [role="button"]').addEventListener('click', () => { deadClicks++; });
  dead.window.eval(code.search());
  await sleep(2800);
  assert.equal(deadClicks, 4, 'Retries are bounded');
  dead.window.close();
}

// Reddit serves its own machine translations at ?tl=<lang>, and Google shows them
// (seen on google.com.br, Dec 2026: r/pcgaming 1qavor1 with a pt-BR title, linked
// both with and without tl). The original title is only in the URL slug.
async function testSearchReddit() {
  const thread = 'https://www.reddit.com/r/pcgaming/comments/1qavor1/tim_sweeney_tries_to_clarify_grok_comments/';
  const pt = 'Tim Sweeney Tenta Esclarecer Comentários Sobre Grok ...';
  const card = (id, href, title = pt) => `<div class="MjjYud" id="${id}"><a href="${href}"><h3><span>${title}</span></h3></a></div>`;
  const dom = page('<div id="search"><div id="rso">' +
    card('tl', thread + '?tl=pt-br') +
    card('plain', thread) +
    card('wrapped', '/url?q=' + encodeURIComponent(thread + '?tl=pt-br&utm=x') + '&sa=U') +
    card('english', thread, 'Tim Sweeney tries to clarify Grok comments after ...') +
    card('short', 'https://www.reddit.com/r/brasil/comments/abc123/pergunta/', 'Pergunta rápida') +
    card('other', 'https://example.com/?tl=pt-br', 'Algo') +
    `<div data-async-type="folsrch"><div class="MjjYud" id="ai"><a href="${thread}?tl=pt-br"><h3>${pt}</h3></a></div></div>` +
    '</div></div>', 'https://www.google.com.br/search?q=tim+sweeney+csam');
  const { document } = dom.window;
  dom.window.eval(code.search());
  await sleep(300);
  const get = id => ({ href: document.querySelector('#' + id + ' a').href, h3: document.querySelector('#' + id + ' h3') });
  const fixed = 'Tim sweeney tries to clarify grok comments';
  for (const id of ['tl', 'plain', 'wrapped']) {
    assert.equal(get(id).h3.textContent, fixed, id);
    assert.equal(get(id).h3.title, pt, id + ': translation stays as a tooltip');
  }
  assert.equal(get('tl').href, thread);
  assert.equal(get('plain').href, thread);
  assert.equal(get('wrapped').href, thread + '?utm=x');
  assert.equal(get('english').h3.textContent, 'Tim Sweeney tries to clarify Grok comments after ...', 'Original titles are kept');
  assert.equal(get('short').h3.textContent, 'Pergunta rápida', 'Too few words: no signal');
  assert.equal(get('other').href, 'https://example.com/?tl=pt-br', 'Only Reddit links are touched');
  assert.equal(get('ai').href, thread + '?tl=pt-br', 'AI citations are left alone');
  assert.equal(get('ai').h3.textContent, pt);
  assert.equal(dom.window.location.href, 'https://www.google.com.br/search?q=tim+sweeney+csam', 'The search is never changed');
  dom.window.close();
  await testSearchRedditSitelinks();
  return testSearchRedditRerender(thread, pt, card, fixed);
}

// Sitelinks under a Reddit result (seen on google.com.br, Dec 20 2026) are plain
// links with Reddit's translated title and a " : r/sub" suffix, often cut short.
async function testSearchRedditSitelinks() {
  const a = 'https://www.reddit.com/r/whatsapp/comments/1abc23/unable_to_change_privacy_settings/';
  const b = 'https://www.reddit.com/r/whatsapp/comments/1def45/whatsapp_could_not_change_my_privacy_settings_error/';
  const main = 'https://www.reddit.com/r/whatsapp/comments/1ghi67/whatsapp_was_not_able_to_change_privacy_settings/';
  const dom = page('<div id="search"><div id="rso"><div class="MjjYud" id="c">' +
    `<a id="site" href="${main}"><img alt=""><span>Reddit · r/whatsapp</span><span>9 comments · 1 year ago</span></a>` +
    `<a id="title" href="${main}"><h3>Whatsapp was not able to change privacy settings</h3></a>` +
    `<div>Estou tentando mudar a última vez <a id="more" href="${main}#:~:text=x">Read more</a></div>` +
    `<div><a id="s1" href="${a}">Impossível alterar as <b>configurações de privacidade</b> : r ...</a><span>9 posts</span></div>` +
    `<div><a id="s2" href="${b}">O <b>Whatsapp não conseguiu</b> alterar as <b>configurações</b> ...</a><span>9 posts</span></div>` +
    `<div><a id="s3" href="${a}">Unable to change privacy settings : r/whatsapp</a></div>` +
    '<a id="all" href="/search?q=site:www.reddit.com">More results from www.reddit.com</a>' +
    '</div></div></div>', 'https://www.google.com.br/search?q=whatsapp+nao+conseguiu');
  const { document } = dom.window;
  dom.window.eval(code.search());
  await sleep(300);
  const text = id => document.querySelector('#' + id).textContent;
  assert.equal(text('s1'), 'Unable to change privacy settings');
  assert.equal(document.querySelector('#s1').title, 'Impossível alterar as configurações de privacidade : r ...');
  assert.equal(text('s2'), 'Whatsapp could not change my privacy settings error');
  assert.equal(text('s3'), 'Unable to change privacy settings : r/whatsapp', 'Original sitelinks are kept');
  assert.equal(text('title'), 'Whatsapp was not able to change privacy settings');
  assert.equal(text('site'), 'Reddit · r/whatsapp9 comments · 1 year ago', 'Site-name line is left alone');
  assert.equal(text('more'), 'Read more');
  assert.equal(text('all'), 'More results from www.reddit.com');
  dom.window.close();
}

async function testSearchRedditRerender(thread, pt, card, fixed) {
  const dom = page('<div id="search"><div id="rso">' + card('plain', thread) + '</div></div>',
    'https://www.google.com.br/search?q=tim+sweeney+csam');
  const { document } = dom.window;
  dom.window.eval(code.search());
  await sleep(300);
  const get = id => ({ href: document.querySelector('#' + id + ' a').href, h3: document.querySelector('#' + id + ' h3') });
  // Google re-renders the card with the translated title again: fixed before
  // the next paint (same microtask checkpoint), not after a timer.
  get('plain').h3.textContent = pt;
  await Promise.resolve();
  assert.equal(get('plain').h3.textContent, fixed, 'Re-render fixed before paint');
  // A result added later (more results, infinite scroll) is fixed the same way.
  document.querySelector('#rso').insertAdjacentHTML('beforeend', card('late', thread + '?tl=pt-br'));
  await Promise.resolve();
  assert.equal(get('late').h3.textContent, fixed, 'New result fixed before paint');
  assert.equal(get('late').href, thread);
  dom.window.close();
}

function titlesPage(count, url = 'https://www.youtube.com/') {
  const rows = Array.from({ length: count }, (_, i) => {
    const id = `vid${String(i).padStart(8, '0')}`;
    return `<ytd-video-renderer><a id="video-title" href="/watch?v=${id}">traduzido ${i}</a></ytd-video-renderer>`;
  });
  return page(rows.join(''), url);
}
const oembed = requests => async url => {
  const id = decodeURIComponent(url).match(/v=([\w-]{11})/)[1];
  requests.push(id);
  return { ok: true, status: 200, json: async () => ({ title: `Original ${id}` }) };
};

async function testLongFeed() {
  const dom = titlesPage(200);
  const requests = [];
  const links = [...dom.window.document.querySelectorAll('a#video-title')];
  links.forEach((link, i) => place(link, i < 190 ? -5000 : 100)); // Scrolled past 190 rows.
  dom.window.fetch = oembed(requests);
  dom.window.eval(code.titles());
  await sleep(500);
  assert.equal(links[195].textContent, 'Original vid00000195', 'Titles after row 160 must be restored');
  assert.equal(requests.length, 10, 'Only rows near the viewport are fetched');
  const before = requests.length;
  dom.window.document.body.append(dom.window.document.createElement('div'));
  await sleep(350);
  assert.equal(requests.length, before, 'Repeated scans must not refetch');
}

async function testFetchRetry() {
  const dom = titlesPage(1);
  const link = dom.window.document.querySelector('a#video-title');
  place(link, 100);
  let calls = 0;
  const realNow = dom.window.Date.now;
  let offset = 0;
  dom.window.Date.now = () => realNow() + offset;
  dom.window.fetch = async () => {
    calls++;
    if (calls === 1) return { ok: false, status: 429 };
    return { ok: true, status: 200, json: async () => ({ title: 'Recovered' }) };
  };
  dom.window.eval(code.titles());
  await sleep(300);
  assert.equal(calls, 1);
  dom.window.document.body.append(dom.window.document.createElement('div'));
  await sleep(300);
  assert.equal(calls, 1, 'Backoff must hold back the retry');
  offset = 60000;
  // A relevant title change must wake the observer, unlike unrelated DOM additions.
  link.firstChild.nodeValue = 'Título atualizado';
  await sleep(600);
  assert.equal(calls, 2);
  assert.equal(link.textContent, 'Recovered', 'A temporary failure must not be permanent');
}

async function testTitleStructurePreserved() {
  const dom = page(`<ytd-rich-grid-media>
    <a id="video-title-link" href="/watch?v=abcdefghijk">
      <yt-formatted-string><span class="yt-core-attributed-string">
        <span role="text" id="nested-title">Título traduzido</span>
      </span></yt-formatted-string><span id="badge">BADGE</span>
    </a>
  </ytd-rich-grid-media>
  <ytd-video-renderer><a id="video-title" href="/watch?v=zzzzzzzzzzz">
    <yt-formatted-string><span id="part1">Título</span><span id="part2"> traduzido</span></yt-formatted-string>
  </a></ytd-video-renderer>
  <div id="unrelated"></div>`, 'https://www.youtube.com/');
  const { document } = dom.window;
  const link = document.querySelector('#video-title-link');
  const nested = document.querySelector('#nested-title');
  const badge = document.querySelector('#badge');
  const complex = document.querySelector('ytd-video-renderer yt-formatted-string');
  const parts = Array.from(complex.children);
  place(link, 100);
  place(document.querySelector('ytd-video-renderer a'), 100);
  let clicks = 0;
  nested.addEventListener('click', () => clicks++);
  dom.window.fetch = oembed([]);
  dom.window.eval(code.titles());
  await sleep(450);
  assert.equal(nested.textContent, 'Original abcdefghijk');
  assert.equal(document.querySelector('#nested-title'), nested, 'Original element must survive');
  assert.equal(document.querySelector('#badge'), badge, 'Badge must survive');
  assert.equal(badge.textContent, 'BADGE');
  nested.click();
  assert.equal(clicks, 1, 'Existing event handlers must survive');
  assert.equal(complex.textContent.trim(), 'Título traduzido', 'Multi-span titles must be left intact');
  assert.equal(complex.children[0], parts[0]);
  assert.equal(complex.children[1], parts[1]);
}

async function testTitleRerenderAndReusedLink() {
  const dom = page(`<ytd-video-renderer>
    <a id="video-title" href="/watch?v=abcdefghijk">
      <yt-formatted-string><span id="leaf">Traduzido</span></yt-formatted-string>
    </a>
  </ytd-video-renderer>`, 'https://www.youtube.com/');
  const { document } = dom.window;
  const link = document.querySelector('a#video-title');
  const leaf = document.querySelector('#leaf');
  place(link, 100);
  const requests = [];
  dom.window.fetch = oembed(requests);
  dom.window.eval(code.titles());
  await sleep(450);
  assert.equal(leaf.textContent, 'Original abcdefghijk');
  link.href = '/watch?v=zzzzzzzzzzz'; // YouTube recycles feed components.
  leaf.firstChild.nodeValue = 'Outro título traduzido';
  await sleep(500);
  assert.equal(leaf.textContent, 'Original zzzzzzzzzzz');
  assert.deepEqual(requests, ['abcdefghijk', 'zzzzzzzzzzz']);
  assert.equal(document.querySelector('#leaf'), leaf);
}

async function testTitlesExtras() {
  const dom = page(`<div class="ytp-title"><a class="ytp-title-link" href="https://www.youtube.com/watch?v=abcdefghijk">traduzido</a></div>
    <a class="ytp-videowall-still" href="/watch?v=zzzzzzzzzzz"><span class="ytp-videowall-still-info-title">traduzido</span></a>`, 'https://www.youtube.com/watch?v=abcdefghijk');
  dom.window.document.title = '(3) traduzido - YouTube';
  dom.window.fetch = oembed([]);
  dom.window.eval(code.titles());
  await sleep(600);
  const { document } = dom.window;
  assert.equal(document.title, '(3) Original abcdefghijk - YouTube', 'Unread count prefix is kept');
  assert.equal(document.querySelector('.ytp-title-link').textContent, 'Original abcdefghijk');
  assert.equal(document.querySelector('.ytp-videowall-still-info-title').textContent, 'Original zzzzzzzzzzz');
}

// A tab title is read back with whitespace collapsed. Comparing it with the raw title
// never matched, so every write caused the next one and the tab froze.
async function testTabTitleWithDoubleSpaceSettles() {
  const dom = page('', 'https://www.youtube.com/watch?v=abcdefghijk');
  const { document, Document } = dom.window;
  document.title = 'traduzido - YouTube';
  const native = Object.getOwnPropertyDescriptor(Document.prototype, 'title');
  let writes = 0;
  Object.defineProperty(document, 'title', {
    configurable: true,
    get: () => native.get.call(document),
    // Past the limit writes are dropped, so a regression fails here instead of hanging the run.
    set: value => { if (++writes <= 20) native.set.call(document, value); },
  });
  dom.window.fetch = async () => ({ ok: true, status: 200, json: async () => ({ title: 'Vines  Vol.  7' }) });
  dom.window.eval(code.titles());
  await sleep(450);
  assert.equal(document.title, 'Vines Vol. 7 - YouTube');
  assert.equal(writes, 1, 'The tab title is written once');
}

// With an IntersectionObserver, a changed card is updated on its own: no page-wide scan
// per change or per fetched title. Covers new, reused and late-classed cards.
async function testCardsUpdateWithoutPageScans() {
  const dom = page('<div id="feed"></div>', 'https://www.youtube.com/');
  const { document } = dom.window;
  dom.window.IntersectionObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { setTimeout(() => this.callback([{ target, isIntersecting: true }]), 0); }
    unobserve() {}
  };
  const requests = [];
  dom.window.fetch = oembed(requests);
  dom.window.eval(code.titles());
  await sleep(300); // The initial scan.
  let scans = 0;
  const native = document.querySelectorAll.bind(document);
  document.querySelectorAll = selector => { if (selector.includes('ytd-rich-grid-media')) scans++; return native(selector); };
  const card = id => {
    const el = document.createElement('ytd-video-renderer');
    const link = document.createElement('a');
    link.id = 'video-title'; link.href = `/watch?v=${id}`; link.textContent = 'traduzido';
    el.append(link);
    document.querySelector('#feed').append(el);
    return link;
  };
  const links = [];
  for (let i = 0; i < 6; i++) { links.push(card(`abcdefghij${i}`)); await sleep(60); }
  await sleep(150);
  links.forEach((link, i) => assert.equal(link.textContent, `Original abcdefghij${i}`));
  links[0].href = '/watch?v=zzzzzzzzzzz'; // Reused while in view: the observer stays silent.
  links[0].firstChild.nodeValue = 'outro traduzido';
  await sleep(150);
  assert.equal(links[0].textContent, 'Original zzzzzzzzzzz');
  assert.equal(scans, 0, 'No page-wide scan for changed cards');
  const late = document.createElement('a');
  late.href = '/watch?v=lateclass00'; late.textContent = 'traduzido';
  const lockup = document.createElement('yt-lockup-view-model');
  lockup.append(late);
  document.querySelector('#feed').append(lockup);
  await sleep(50);
  late.className = 'ytLockupMetadataViewModelTitle';
  await sleep(1300);
  assert.equal(late.textContent, 'Original lateclass00', 'The sweep finds a class set after insertion');
  assert.ok(scans >= 1 && scans <= 3, `Sweeps are occasional (${scans})`);
  assert.equal(new Set(requests).size, requests.length, 'No video is requested twice');
}

async function testShortsShelfTitle() {
  const dom = page(`<ytm-shorts-lockup-view-model><h3><a class="shortsLockupViewModelHostOutsideMetadataEndpoint" href="/shorts/shortsid000"><span class="ytAttributedStringHost">traduzido</span></a></h3></ytm-shorts-lockup-view-model>`, 'https://www.youtube.com/');
  dom.window.fetch = oembed([]);
  dom.window.eval(code.titles());
  await sleep(500);
  const span = dom.window.document.querySelector('.ytAttributedStringHost');
  assert.equal(span.textContent, 'Original shortsid000', 'Shorts shelf titles are restored');
  assert.ok(span.isConnected, 'The attributed string element is kept');
  dom.window.close();
}

async function testTitlesPersistentCache() {
  const now = Date.now();
  const dom = titlesPage(0);
  const { window } = dom;
  window.localStorage.setItem('agOriginalTitles', JSON.stringify({
    abcdefghijk: ['Stored original', now - 1000],
    zzzzzzzzzzz: ['Expired original', now - 8 * 86400000],
  }));
  const requests = [];
  window.fetch = oembed(requests);
  window.eval(code.titles());
  const row = window.document.createElement('ytd-video-renderer');
  row.innerHTML = '<a id="video-title" href="/watch?v=abcdefghijk">Título traduzido</a>';
  window.document.body.append(row);
  await Promise.resolve(); // Observer callbacks run as microtasks, before the next paint.
  const link = row.querySelector('a');
  assert.equal(link.textContent, 'Stored original', 'Stored titles apply before paint');
  assert.equal(link.hasAttribute('data-ag-original-pending'), false);
  const expired = window.document.createElement('ytd-video-renderer');
  expired.innerHTML = '<a id="video-title" href="/watch?v=zzzzzzzzzzz">Outro traduzido</a>';
  window.document.body.append(expired);
  await Promise.resolve();
  const pendingLink = expired.querySelector('a');
  assert.equal(pendingLink.hasAttribute('data-ag-original-pending'), true, 'Unknown titles stay hidden until known');
  place(pendingLink, 100);
  await sleep(300);
  assert.deepEqual(requests, ['zzzzzzzzzzz'], 'Expired entries are fetched again, stored ones are not');
  assert.equal(pendingLink.textContent, 'Original zzzzzzzzzzz');
  assert.equal(pendingLink.hasAttribute('data-ag-original-pending'), false, 'Revealed once restored');
  window.dispatchEvent(new window.Event('pagehide'));
  const saved = JSON.parse(window.localStorage.getItem('agOriginalTitles'));
  assert.equal(saved.zzzzzzzzzzz[0], 'Original zzzzzzzzzzz');
  assert.equal(saved.abcdefghijk[0], 'Stored original');
  dom.window.close();
}

async function testTitlesPendingTimeout() {
  const dom = titlesPage(1);
  const link = dom.window.document.querySelector('a#video-title');
  place(link, 100);
  let calls = 0;
  dom.window.fetch = async () => { calls++; return { ok: false, status: 503 }; };
  dom.window.eval(code.titles());
  link.firstChild.nodeValue = 'traduzido de novo';
  await Promise.resolve();
  assert.equal(link.hasAttribute('data-ag-original-pending'), true);
  await sleep(1700);
  assert.equal(link.hasAttribute('data-ag-original-pending'), false, 'Never hidden for long');
  assert.equal(link.textContent, 'traduzido de novo');
  assert.ok(calls >= 1);
  dom.window.dispatchEvent(new dom.window.Event('pagehide'));
  assert.equal(dom.window.localStorage.getItem('agOriginalTitles'), null, 'Temporary failures are not stored');
  dom.window.close();
}

async function testTitlesOffscreenWait() {
  const dom = titlesPage(1);
  const link = dom.window.document.querySelector('a#video-title');
  place(link, 5000); // Rendered far below the fold.
  const requests = [];
  dom.window.fetch = oembed(requests);
  dom.window.eval(code.titles());
  link.firstChild.nodeValue = 'traduzido de novo';
  await Promise.resolve();
  assert.equal(link.hasAttribute('data-ag-original-pending'), true);
  await sleep(1500);
  assert.equal(link.hasAttribute('data-ag-original-pending'), true, 'Offscreen titles keep waiting');
  assert.deepEqual(requests, [], 'Offscreen titles are not fetched');
  place(link, 100); // Scrolled into view.
  dom.window.dispatchEvent(new dom.window.Event('scroll'));
  await sleep(400);
  assert.equal(link.textContent, 'Original vid00000000', 'Shown restored, never translated');
  assert.equal(link.hasAttribute('data-ag-original-pending'), false);
  dom.window.close();
}

async function testTitlesNavigation() {
  const now = Date.now();
  const dom = page(`<div id="title"><h1><yt-formatted-string>Original old</yt-formatted-string></h1></div>
    <a class="ytp-modern-videowall-still" href="/watch?v=wallwallwal"><span class="ytp-modern-videowall-still-info-title">traduzido</span></a>
    <ytd-structured-description-video-lockup-renderer><a href="/watch?v=descdescdes"><span id="title" class="ytd-structured-description-video-lockup-renderer">traduzido</span></a></ytd-structured-description-video-lockup-renderer>
    <ytd-reel-video-renderer is-active><yt-shorts-video-title-view-model><h2><span id="active-reel">traduzido</span></h2></yt-shorts-video-title-view-model></ytd-reel-video-renderer>
    <ytd-reel-video-renderer><yt-shorts-video-title-view-model><h2><span id="next-reel">traduzido proximo</span></h2></yt-shorts-video-title-view-model></ytd-reel-video-renderer>`,
  'https://www.youtube.com/watch?v=oldoldoldol');
  const { window } = dom;
  const { document } = window;
  window.localStorage.setItem('agOriginalTitles', JSON.stringify({
    oldoldoldol: ['Original old', now - 1000], newnewnewne: ['Original new', now - 1000],
  }));
  window.fetch = oembed([]);
  document.title = 'Original old - YouTube';
  window.eval(code.titles());
  await sleep(400);
  assert.equal(document.querySelector('.ytp-modern-videowall-still-info-title').textContent, 'Original wallwallwal', 'Modern end screen');
  assert.equal(document.querySelector('#title.ytd-structured-description-video-lockup-renderer').textContent, 'Original descdescdes', 'Videos in descriptions');
  assert.equal(document.querySelector('#active-reel').textContent, 'Original old');
  assert.equal(document.querySelector('#next-reel').textContent, 'traduzido proximo', 'Pre-rendered reels never get the page title');
  // In-app navigation: YouTube renders the next video before the URL changes.
  document.dispatchEvent(new window.CustomEvent('yt-navigate-start', { detail: { url: '/watch?v=newnewnewne' } }));
  const h1 = document.querySelector('#title h1 yt-formatted-string');
  h1.firstChild.nodeValue = 'Título novo traduzido';
  document.title = 'Título novo traduzido - YouTube';
  await Promise.resolve();
  assert.equal(h1.textContent, 'Original new', 'Next video title applied before paint, not the previous one');
  assert.equal(document.title, 'Original new - YouTube', 'Tab title applied before paint');
  dom.window.close();
}

async function audioRun({ tracks, selector = '#movie_player', pathname = '/watch', advance = 0 }) {
  let interval;
  let cleared = 0;
  let time = 1000;
  let reads = 0;
  const player = {
    getPlayerResponse: () => ({ videoDetails: { videoId: 'abcdefghijk' } }),
    getAvailableAudioTracks: () => { reads++; return tracks; },
    getAudioTrack: () => tracks[0],
    setAudioTrack: track => { player.chosen = track; },
  };
  const context = { window: {}, atob, location: { hostname: 'www.youtube.com', pathname },
    document: { querySelector: s => s === selector ? player : null, addEventListener() {}, documentElement: {} },
    Date: { now: () => time }, MutationObserver: class { observe() {} }, setTimeout: () => 1,
    setInterval: fn => { interval = fn; return 1; }, clearInterval: () => { cleared++; } };
  vm.runInNewContext(code.audio(), context);
  await interval();
  time += advance;
  await interval();
  return { player, cleared, reads, tick: interval };
}

async function testAudioShorts() {
  const dubbed = { id: 'd', display: { name: 'Português' } };
  const original = { id: 'o', display: { name: 'English (Original)' } };
  const { player, cleared } = await audioRun({ tracks: [dubbed, original], selector: '#shorts-player', pathname: '/shorts/abcdefghijk' });
  assert.equal(player.chosen, original, 'Shorts player must be handled');
  assert.equal(cleared, 1, 'Polling stops once resolved');
}

async function testAudioGivesUp() {
  const run = await audioRun({ tracks: [{ id: 'x', display: { name: 'English' } }], advance: 20000 });
  assert.equal(run.cleared, 1, 'Polling stops for a video with no original track');
  const reads = run.reads;
  await run.tick();
  assert.equal(run.reads, reads, 'No more work after giving up');
  const early = await audioRun({ tracks: [{ id: 'x', display: { name: 'English' } }], advance: 1000 });
  assert.equal(early.cleared, 0, 'Tracks that load late still get a chance');
}

async function testAudioNoPlayer() {
  let tick, cleared = 0, now = 0;
  const ctx = { window: {}, location: { hostname: 'www.youtube.com', pathname: '/' },
    document: { querySelector: () => null, addEventListener() {}, documentElement: {} },
    Date: { now: () => now }, MutationObserver: class { observe() {} }, setTimeout: () => 1,
    setInterval: fn => { tick = fn; return 1; }, clearInterval: () => { cleared++; } };
  vm.runInNewContext(code.audio(), ctx);
  await tick();
  now = 16000;
  await tick();
  assert.equal(cleared, 1, 'Polling must end even when a player never appears');
}

async function testAudioNavigationRace() {
  let tick, navigate, resolveTracks, switched = 0;
  let video = 'abcdefghijk';
  const original = { id: 'o', display: { name: 'Original' } };
  const dubbed = { id: 'd', display: { name: 'Português' } };
  const player = { getPlayerResponse: () => ({ videoDetails: { videoId: video } }),
    getAvailableAudioTracks: () => new Promise(resolve => { resolveTracks = resolve; }),
    getAudioTrack: () => dubbed, setAudioTrack: () => { switched++; } };
  const ctx = { window: {}, location: { hostname: 'www.youtube.com', pathname: '/watch' },
    document: { querySelector: () => player, documentElement: {},
      addEventListener: (event, fn) => { if (event === 'yt-navigate-finish') navigate = fn; } },
    MutationObserver: class { observe() {} }, setTimeout: () => 1, clearTimeout() {},
    setInterval: fn => { tick = fn; return 1; }, clearInterval() {}, atob };
  vm.runInNewContext(code.audio(), ctx);
  const pending = tick();
  await sleep(0);
  video = 'zzzzzzzzzzz';
  navigate();
  resolveTracks([dubbed, original]);
  await pending;
  assert.equal(switched, 0, 'Stale audio response must not change the next video');
}

function testAudioSkipsStudio() {
  const window = {};
  vm.runInNewContext(code.audio(), { window, location: { hostname: 'studio.youtube.com' } });
  assert.equal(window.__agOriginalAudioInstalled, undefined);
}

async function testDetails() {
  const dom = page(`<div id="movie_player"></div>
    <ytd-watch-metadata><ytd-video-owner-renderer><ytd-channel-name><a href="/@x">Canal traduzido</a></ytd-channel-name></ytd-video-owner-renderer></ytd-watch-metadata>
    <div id="description-inline-expander"><yt-attributed-string>Descrição traduzida</yt-attributed-string></div>`, 'https://www.youtube.com/watch?v=abcdefghijk');
  const { document } = dom.window;
  const player = document.querySelector('#movie_player');
  const seeks = [];
  player.seekTo = seconds => seeks.push(seconds);
  player.getPlayerResponse = () => ({ videoDetails: { videoId: 'abcdefghijk', author: 'Real Channel',
    shortDescription: 'Original text <b>bold</b>\nSee https://example.com/a at 1:05 now' } });
  dom.window.eval(code.details());
  await sleep(600);
  const description = document.querySelector('yt-attributed-string');
  assert.ok(description.textContent.startsWith('Original text <b>bold</b>'));
  assert.equal(description.querySelector('b'), null, 'Description text is never parsed as HTML');
  const [url, stamp] = description.querySelectorAll('a');
  assert.equal(url.href, 'https://example.com/a');
  assert.equal(url.rel, 'noopener noreferrer');
  stamp.click();
  assert.deepEqual(seeks, [65], 'Timestamps stay clickable');
  assert.equal(document.querySelector('ytd-channel-name a').textContent, 'Real Channel');

  // Player DOM churn (the time display) must not re-run the restore.
  await sleep(600); // Let the follow-up pass caused by our own edits settle.
  let reads = 0;
  const response = player.getPlayerResponse();
  player.getPlayerResponse = () => { reads++; return response; };
  for (let i = 0; i < 5; i++) { player.append(document.createElement('span')); await sleep(150); }
  assert.equal(reads, 0, 'Player mutations alone do not trigger a restore');

  // An untranslated description keeps YouTube's own links.
  const same = page(`<div id="movie_player"></div><div id="description-inline-expander"><yt-attributed-string><a href="/hashtag/x">Same text here</a></yt-attributed-string></div>`, 'https://www.youtube.com/watch?v=abcdefghijk');
  same.window.document.querySelector('#movie_player').getPlayerResponse = () => ({ videoDetails: { videoId: 'abcdefghijk', shortDescription: 'Same text here' } });
  same.window.eval(code.details());
  await sleep(600);
  assert.equal(same.window.document.querySelector('yt-attributed-string a').getAttribute('href'), '/hashtag/x');
}

async function testSocialLongFeed() {
  const posts = Array.from({ length: 1500 }, (_, i) => `<div class="feed-shared-update-v2"><button>Curtir ${i}</button><button class="o">${i === 1499 ? 'Ver original' : 'Comentar'}</button></div>`);
  const dom = page(`<main>${posts.join('')}</main>`, 'https://www.linkedin.com/feed/');
  const { document } = dom.window;
  const all = [...document.querySelectorAll('.feed-shared-update-v2')];
  all.forEach((post, i) => { place(post, i < 1490 ? -9000 : 100); post.querySelectorAll('button').forEach(b => place(b, i < 1490 ? -9000 : 100)); });
  let clicks = 0;
  all[1499].querySelector('.o').addEventListener('click', () => clicks++);
  dom.window.eval(code.social());
  await sleep(400);
  assert.equal(clicks, 1, 'Posts deep in a long feed must be reached');
}

async function testSocialNoNavigation() {
  const dom = page(`<article data-testid="tweet">
    <a id="link" role="button" href="/somewhere">Show original</a>
    <button id="ok">Mostrar O  Original</button>
    <button id="label" aria-label="Voir l’original">x</button>
    <button id="other">Show originality</button>
  </article>`, 'https://mobile.x.com/home');
  const { document } = dom.window;
  const clicks = [];
  for (const el of document.querySelectorAll('a,button')) el.addEventListener('click', event => { event.preventDefault(); clicks.push(el.id); });
  dom.window.eval(code.social());
  await sleep(400);
  assert.deepEqual(clicks.sort(), ['label', 'ok']);
}

async function testSocialUnrelatedControls() {
  const dom = page('<main><button id="unrelated">Show original</button></main>', 'https://x.com/home');
  let clicks = 0;
  dom.window.document.querySelector('button').addEventListener('click', () => clicks++);
  dom.window.eval(code.social());
  await sleep(400);
  assert.equal(clicks, 0, 'Unrecognized page regions must not be clicked');
  dom.window.close();
}

function testRedditLanding() {
  let redirected = null;
  const location = { href: 'https://www.reddit.com/r/a/?tl=pt-br&x=1', replace: value => { redirected = value; } };
  vm.runInNewContext(code.reddit(), { window: {}, location, URL });
  assert.equal(redirected, 'https://www.reddit.com/r/a/?x=1');
}

function testRedditInSite() {
  const dom = page('<a id="l" href="/r/a/?tl=pt-br"><span id="inner">post</span></a>', 'https://www.reddit.com/');
  const { window } = dom;
  window.eval(code.reddit());
  const link = window.document.querySelector('#l');
  link.addEventListener('click', event => event.preventDefault());
  window.document.querySelector('#inner').click();
  assert.equal(link.href, 'https://www.reddit.com/r/a/');
  window.history.pushState({}, '', '/r/b/?tl=de&keep=1');
  assert.equal(window.location.href, 'https://www.reddit.com/r/b/?keep=1');
  const external = window.document.createElement('a');
  external.href = 'https://example.com/?tl=en';
  external.addEventListener('click', e => e.preventDefault());
  window.document.body.append(external);
  external.click();
  assert.equal(external.href, 'https://example.com/?tl=en');
  window.history.pushState({}, '', '/r/c/');
  assert.equal(window.location.href, 'https://www.reddit.com/r/c/');
}

function testRedditLoopGuard() {
  const store = new Map();
  const sessionStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  let redirects = 0;
  const run = () => vm.runInNewContext(code.reddit(), { window: {}, URL, JSON, Date, sessionStorage,
    location: { href: 'https://www.reddit.com/r/a/?tl=pt-br', replace: () => { redirects++; } },
    document: { addEventListener() {} }, history: { pushState() {}, replaceState() {} } });
  run();
  run(); // Reddit sent tl back right after our redirect.
  assert.equal(redirects, 1, 'A tl that comes back immediately must not cause a reload loop');
}

function testMicrosoftLearn() {
  const run = (url, type, store = new Map()) => {
    let redirected = null;
    const u = new URL(url);
    const meta = type === null ? null : { content: type };
    vm.runInNewContext(code.learn(), { window: {}, URL,
      location: { hostname: u.hostname, pathname: u.pathname, search: u.search, hash: u.hash, origin: u.origin, replace: v => { redirected = v; } },
      document: { readyState: 'complete', querySelector: s => s === 'meta[name="ms.translationtype"]' ? meta : null, addEventListener() {} },
      sessionStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) } });
    return redirected;
  };
  assert.equal(run('https://learn.microsoft.com/pt-br/azure/storage/blobs/intro?tabs=a#x', 'MT'),
    'https://learn.microsoft.com/en-us/azure/storage/blobs/intro?tabs=a#x');
  assert.equal(run('https://learn.microsoft.com/zh-hant/dotnet/', 'MT'), 'https://learn.microsoft.com/en-us/dotnet/');
  assert.equal(run('https://learn.microsoft.com/pt-br/azure/', 'HT'), null, 'Human translations stay');
  assert.equal(run('https://learn.microsoft.com/pt-br/azure/', null), null, 'Unmarked pages stay');
  assert.equal(run('https://learn.microsoft.com/en-us/azure/', 'MT'), null);
  const store = new Map();
  assert.equal(run('https://learn.microsoft.com/pt-br/azure/#keep-translation', 'MT', store), null);
  assert.equal(run('https://learn.microsoft.com/pt-br/other/', 'MT', store), null, 'The choice is kept in the tab');
  // While <head> is still being parsed, the page is left as soon as the marker is there.
  let redirected = null;
  vm.runInNewContext(code.learn(), { window: {}, URL, MutationObserver: class { observe() {} disconnect() {} },
    location: { hostname: 'learn.microsoft.com', pathname: '/pt-br/azure/', search: '', hash: '', origin: 'https://learn.microsoft.com', replace: v => { redirected = v; } },
    document: { readyState: 'loading', body: null, documentElement: {}, addEventListener() {},
      querySelector: s => s === 'meta[name="ms.translationtype"]' ? { content: 'MT' } : null },
    sessionStorage: { getItem: () => null, setItem() {} } });
  assert.equal(redirected, 'https://learn.microsoft.com/en-us/azure/', 'Redirects before the body loads');
}

function testDebugIsOptIn() {
  const logs = [];
  const run = storage => {
    const window = {};
    vm.runInNewContext(code.proxy(), { console: { debug: (...args) => logs.push(args) }, URL, localStorage: storage, window,
      location: { hostname: 'translate.google.com', pathname: '/translate', href: 'https://translate.google.com/translate?u=https%3A%2F%2Fexample.com', replace() {} } });
  };
  run({ getItem: () => null });
  assert.equal(logs.length, 0, 'Silent by default');
  run({ getItem: () => '1' });
  assert.equal(logs.length, 1);
  assert.match(logs[0][0], /Untranslate Web \d+\.\d+\.\d+/);
}

// Runs the userscript with stubbed browser globals. `gm` is the saved settings object
// (undefined = manager without GM_* APIs); `local` holds legacy localStorage keys.
function userscriptRun(hostname, { local = {}, gm } = {}) {
  const source = read('original-language.user.js');
  const window = { addEventListener() {} };
  const url = `https://${hostname}/search?q=x`;
  const context = { window, URL, localStorage: { getItem: key => local[key] ?? null }, location: { hostname, pathname: '/search', href: url, replace() {} },
    document: { readyState: 'complete', documentElement: { nodeType: 9, querySelectorAll: () => [] }, addEventListener() {}, querySelectorAll: () => [], querySelector: () => null },
    history: {}, addEventListener() {}, setTimeout() {}, setInterval() {}, clearInterval() {}, MutationObserver: class { observe() {} } };
  if (gm !== undefined) Object.assign(context, { GM_getValue: (key, fallback) => (key === 'settings' && gm !== null ? gm : fallback), GM_setValue() {} });
  vm.runInNewContext(source, context);
  return Object.keys(window).filter(key => key.startsWith('__ag')).sort();
}

function testUserscript() {
  const source = read('original-language.user.js');
  const header = source.slice(0, source.indexOf('// ==/UserScript=='));
  for (const grant of ['GM_getValue', 'GM_setValue', 'GM_registerMenuCommand', 'GM_xmlhttpRequest', 'GM_setClipboard']) {
    assert.match(header, new RegExp(`@grant\\s+${grant}\\n`));
  }
  assert.doesNotMatch(header, /@grant\s+none/, '@grant none would hide the GM_* APIs');
  assert.match(header, /@connect\s+www\.youtube\.com\n/);
  assert.match(header, /@inject-into\s+auto\n/, 'Violentmonkey must prefer the page world but fall back when CSP blocks it');
  assert.match(header, /@sandbox\s+raw\n/, 'Tampermonkey must run in the page world (MAIN_WORLD)');
  assert.match(header, /@run-at\s+document-start\n/);
  assert.match(header, /@updateURL\s+https:\/\/raw\.githubusercontent\.com\/lucasvhol\/untranslate-web\/main\/filters\/original-language\.user\.js\n/);
  assert.match(source, /@match\s+\*:\/\/www\.google\.com\.br\/\*/);
  assert.match(source, /@match\s+\*:\/\/\*\.translate\.goog\/\*/);
  assert.match(source, /@match\s+\*:\/\/m\.youtube\.com\/\*|@match\s+\*:\/\/\*\.youtube\.com\/\*/);
  assert.ok(source.includes(`@version      ${read('original-language-adguard.txt').match(/! Version: (.+)/)[1]}`));

  // Defaults, without saved settings: main modules on, everything else off.
  assert.deepEqual(userscriptRun('www.google.de', { gm: null }), ['__agOriginalGoogleSearchInstalled']);
  assert.deepEqual(userscriptRun('www.reddit.com', { gm: null }), ['__agOriginalRedditInstalled']);
  assert.deepEqual(userscriptRun('www.youtube.com', { gm: null }), ['__agOriginalAudioInstalled', '__agOriginalSnippetsInstalled', '__agOriginalThumbnailsInstalled', '__agOriginalTitlesInstalled']);
  assert.deepEqual(userscriptRun('x.com', { gm: null }), [], 'Optional modules are off by default');
  assert.deepEqual(userscriptRun('example.com', { gm: null }), []);

  // Saved settings apply on every site; unknown ids are ignored, new modules get their default.
  assert.deepEqual(userscriptRun('www.youtube.com', { gm: { 'youtube-audio': false, 'youtube-original-thumbnails': false, 'youtube-captions': true, bogus: true } }),
    ['__agExperimentalCaptionsInstalled', '__agOriginalSnippetsInstalled', '__agOriginalTitlesInstalled']);
  assert.ok(userscriptRun('www.youtube.com', { gm: { 'youtube-thumbnails': false } }).includes('__agOriginalThumbnailsInstalled'),
    'Settings saved while thumbnails were experimental do not keep them off');
  assert.deepEqual(userscriptRun('www.google.de', { gm: { 'google-search': false } }), []);
  assert.deepEqual(userscriptRun('www.google.de', { gm: { 'google-scroll-guard': true, 'google-youtube-titles': true } }),
    ['__agExperimentalGoogleYouTubeInstalled', '__agExperimentalScrollGuardInstalled', '__agOriginalGoogleSearchInstalled']);
  assert.deepEqual(userscriptRun('x.com', { gm: { 'social-originals': 'yes' } }), [], 'Only booleans are accepted');

  // v0.6 per-site localStorage switches still work until settings are saved once.
  assert.deepEqual(userscriptRun('x.com', { local: { 'agOriginalLanguage:optional': '1' } }), ['__agSocialOriginalsInstalled']);
  assert.deepEqual(userscriptRun('www.google.de', { local: { 'agOriginalLanguageDisabled:google-search': '1' } }), []);
  assert.deepEqual(userscriptRun('x.com', { local: { 'agOriginalLanguage:optional': '1' }, gm: {} }), [],
    'Saved settings take precedence over the legacy keys');
}

async function testUserscriptSettingsPanel() {
  const dom = page('', 'https://example.com/');
  const { window } = dom;
  const saved = [];
  let openSettings = null;
  // The panel uses a closed shadow root; open it here so the test can look inside.
  const attach = window.Element.prototype.attachShadow;
  window.Element.prototype.attachShadow = function () { return attach.call(this, { mode: 'open' }); };
  Object.assign(window, {
    GM_getValue: (key, fallback) => fallback,
    GM_setValue: (key, value) => saved.push([key, value]),
    GM_registerMenuCommand: (name, callback) => { assert.equal(name, 'Settings'); openSettings = callback; },
  });
  window.eval(read('original-language.user.js'));
  assert.equal(typeof openSettings, 'function', 'Settings are registered in the manager menu');
  openSettings();
  openSettings(); // A second click does not open a second panel.
  const hosts = window.document.querySelectorAll('#untranslate-web-settings');
  assert.equal(hosts.length, 1);
  const root = hosts[0].shadowRoot;
  const sites = [...root.querySelectorAll('h2')].map(h2 => h2.textContent);
  assert.deepEqual(sites, ['Reddit', 'Google Search', 'Google Translate', 'Microsoft Learn', 'YouTube', 'Social sites']);
  const boxes = [...root.querySelectorAll('label')].map(label => [label.textContent, label.querySelector('input').checked]);
  assert.equal(boxes.length, 14);
  for (const [text, checked] of boxes) {
    if (/Experimental|Optional|Extra/.test(text)) assert.equal(checked, false, `${text} is off by default`);
    else assert.equal(checked, true, `${text} is on by default`);
  }
  // Defaults restores the boxes; Save stores one object for every site.
  const first = root.querySelector('input');
  first.checked = false;
  [...root.querySelectorAll('button')].find(button => button.textContent === 'Defaults').click();
  assert.equal(first.checked, true);
  first.checked = false;
  window.location.reload = () => {};
  try { [...root.querySelectorAll('button')].find(button => button.textContent === 'Save and reload').click(); } catch (_) { /* jsdom has no navigation. */ }
  assert.equal(saved.length, 1);
  assert.equal(saved[0][0], 'settings');
  assert.equal(saved[0][1]['reddit-links'], false);
  assert.equal(saved[0][1]['youtube-original-thumbnails'], true);
  assert.equal(saved[0][1]['youtube-captions'], false);
  assert.equal(Object.keys(saved[0][1]).length, 14);
  // Escape closes it.
  window.document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape' }));
  window.document.querySelector('#untranslate-web-settings')?.remove();
  window.close();
}

// The userscript must collapse the whole AI Overview block (heading, reserved height,
// "Show more"), not only the AI content, and never anything organic.
async function testUserscriptNoAiCollapse() {
  const aiBlock = id => `<div id="${id}" data-hveid="ai"><div role="heading">AI Overview</div>` +
    '<div style="min-height:400px"><div data-async-type="folsrch">AI text ' +
    '<a href="https://source.example/">source</a></div></div>' +
    '<div><a href="https://support.google.com/websearch">Learn more</a><div role="button">Show more</div></div></div>';
  const organic = '<div class="MjjYud" id="organic"><a href="https://example.com/"><h3>organic</h3></a></div>';
  const paa = '<div id="paa"><div data-initq="q">People also ask</div></div>';
  const run = (html, settings) => {
    const dom = page(html, 'https://www.google.com/search?q=x');
    Object.assign(dom.window, { GM_getValue: (key, fallback) => (key === 'settings' ? settings : fallback), GM_setValue() {} });
    dom.window.eval(read('original-language.user.js'));
    return dom;
  };
  const hiddenIn = window => id => window.getComputedStyle(window.document.getElementById(id)).display === 'none';

  // Present at load: the outer AI block goes, its siblings stay.
  let dom = run(`<div id="search"><div id="rso"><div id="top">${aiBlock('ai')}${paa}</div>${organic}</div></div>`, { 'google-no-ai': true });
  let hidden = hiddenIn(dom.window);
  assert.ok(hidden('ai'), 'The whole AI block is collapsed, with its heading and Show more');
  assert.ok(!hidden('top') && !hidden('paa') && !hidden('organic'));
  dom.window.close();

  // Streamed: the container looks empty when the AI block arrives, then a result
  // is parsed into it. The collapse moves down before the next paint.
  dom = run('<div id="search"><div id="rso"></div></div>', { 'google-no-ai': true });
  const { document } = dom.window;
  hidden = hiddenIn(dom.window);
  const box = document.createElement('div');
  box.id = 'box';
  document.getElementById('rso').append(box);
  box.insertAdjacentHTML('beforeend', aiBlock('streamed'));
  await sleep(0);
  assert.ok(hidden('box'), 'Collapses as far up as nothing else is kept');
  box.insertAdjacentHTML('beforeend', organic);
  await sleep(0);
  assert.ok(!hidden('box') && !hidden('organic'), 'A result parsed later is never hidden');
  assert.ok(hidden('streamed'));
  dom.window.close();

  // A "People also ask" answer is an AI node loaded into the question on click: only
  // the answer may go, never the question (it used to vanish when clicked).
  dom = run('<div id="search"><div id="rso"><div class="MjjYud" id="card"><div data-initq="q" id="list">' +
    '<div class="related-question-pair" id="pair"><div role="button">Q?</div><div id="answer"></div></div></div></div></div></div>', { 'google-no-ai': true });
  dom.window.document.getElementById('answer').innerHTML = '<div id="m-x-content">AI answer</div>';
  await sleep(0);
  const marked = [...dom.window.document.querySelectorAll('[data-untranslate-hidden]')].map(el => el.id);
  assert.ok(!marked.some(id => ['pair', 'list', 'card'].includes(id)), `Collapse stays inside the question: ${marked}`);
  dom.window.close();

  // Off by default: nothing is hidden.
  dom = run(`<div id="search"><div id="rso">${aiBlock('ai')}</div></div>`, null);
  assert.ok(!hiddenIn(dom.window)('ai'));
  dom.window.close();
}

// Cosmetic rules run before any script module, one CSS rule per selector, and a
// module that throws does not stop the ones after it.
function testUserscriptIsolation() {
  const source = read('original-language.user.js');
  const firstJs = source.indexOf(', js)');
  const css = source.indexOf('// google-no-ai (extra, css)');
  assert.ok(css > 0 && css < firstJs, 'Cosmetic rules come before every script module');
  const style = JSON.parse(source.slice(source.indexOf('style.textContent = ', css) + 20).match(/^"(?:[^"\\]|\\.)*"/)[0]);
  assert.equal(style.split('\n').length, (style.match(/display: none !important/g) || []).length, 'One rule per selector');
  assert.equal((source.match(/catch \(error\) \{ agFailed\(/g) || []).length,
    (source.match(/^ {2}\/\/ [a-z-]+ \([a-z]+, (css|js)\)$/gm) || []).length, 'Every module part is isolated');
  // The cosmetic part fails here (this stub document has no createElement); the
  // modules after it still install, and the failure is reported.
  const warnings = [];
  const window = { addEventListener() {} };
  vm.runInNewContext(source, { window, URL, console: { warn: (...args) => warnings.push(args), debug() {} },
    localStorage: { getItem: () => null }, location: { hostname: 'www.google.de', pathname: '/search', href: 'https://www.google.de/search?q=x', replace() {} },
    document: { readyState: 'complete', documentElement: { nodeType: 9, querySelectorAll: () => [] }, addEventListener() {}, querySelectorAll: () => [], querySelector: () => null },
    GM_getValue: (key, fallback) => (key === 'settings' ? { 'google-no-ai': true } : fallback), GM_setValue() {},
    history: {}, addEventListener() {}, setTimeout() {}, MutationObserver: class { observe() {} } });
  assert.ok(window.__agOriginalGoogleSearchInstalled, 'Later modules still run');
  assert.ok(warnings.some(args => String(args[0]).includes('google-no-ai failed')));
}

function testUblockList() {
  for (const file of ['ublock-origin.txt', 'ublock-origin-no-ai.txt']) {
    const rules = read(file).split('\n').filter(line => line && !line.startsWith('!'));
    assert.ok(rules.includes('||reddit.com^$removeparam=tl'), file);
    assert.ok(rules.every(rule => !rule.includes('#%#') && !rule.includes('#$#')), `${file} has no AdGuard-only syntax`);
  }
  const plain = read('ublock-origin.txt');
  assert.ok(!plain.includes('folsrch'), 'Standard uBO list leaves Google AI alone');
  const noAi = read('ublock-origin-no-ai.txt').split('\n').filter(line => line.includes('##'));
  const aiOnly = read('google-no-ai.txt').split('\n').filter(line => line.includes('##'));
  assert.deepEqual(noAi, aiOnly);
}

function testNoAiVariant() {
  const rules = file => read(file).split('\n').filter(line => line && !line.startsWith('!'));
  const withAi = rules('original-language-adguard.txt');
  const noAi = rules('original-language-no-ai-adguard.txt');
  const aiOnly = rules('google-no-ai.txt');
  assert.ok(aiOnly.length > 0 && aiOnly.every(rule => rule.includes('##') && !rule.includes('#%#')), 'AI rules are cosmetic only');
  assert.deepEqual(noAi, [...withAi, ...aiOnly], 'No-AI variant is the main filter plus the AI rules');
  assert.ok(!withAi.some(rule => rule.includes('folsrch') && rule.includes('##')), 'Main filter keeps Google AI visible');
  // The selectors must hide the AI Overview wrapper and AI Mode links, and nothing organic.
  const dom = page('<div id="wrap" jscontroller="a"><div jscontroller="b"><div><div data-async-type="folsrch">AI</div></div></div></div>' +
    '<div id="early" class="SLPe5b M8OgIe" jsname="Ya7sxe"><div class="NmCNL"><div id="oFNiHe"></div></div>AI Overview text</div>' +
    '<div id="early2" class="M8OgIe"><div><div id="oFNiHe"></div></div></div><div id="other" class="M8OgIe">not AI</div>' +
    '<div id="rso2"><div class="MjjYud" id="paacard"><div class="A6K0A"><div data-initq="q" id="paalist"><div class="related-question-pair">Q?</div></div></div></div></div>' +
    '<div role="listitem" id="aimode"><a href="/search?q=x&udm=50">AI Mode</a></div>' +
    '<div role="listitem" id="images"><a href="/search?q=x&udm=2">Images</a></div>' +
    '<div id="rso"><div class="MjjYud" data-hveid="x"><a href="https://example.com/"><h3>organic</h3></a></div></div>', 'https://www.google.com/search?q=x');
  const selectors = aiOnly.map(rule => rule.split('##')[1]);
  const hidden = new Set(selectors.flatMap(sel => [...dom.window.document.querySelectorAll(sel)]));
  const { document } = dom.window;
  assert.ok(hidden.has(document.querySelector('#wrap')));
  assert.ok(hidden.has(document.querySelector('#aimode')));
  assert.ok(hidden.has(document.querySelector('#early')), 'The wrapper in the first HTML chunk is hidden by CSS, before folsrch arrives');
  assert.ok(hidden.has(document.querySelector('#early2')));
  assert.ok(hidden.has(document.querySelector('#paacard')), '"People also ask" is hidden from the start: its answers are AI');
  assert.ok(!hidden.has(document.querySelector('#other')), 'A reused class name alone hides nothing');
  assert.ok(!hidden.has(document.querySelector('#images')));
  assert.ok(![...hidden].some(el => el.closest('#rso')), 'Organic results are never hidden');
  dom.window.close();
}

async function testThumbnails() {
  const id = 'abcdefghijk';
  // Same markup as a live search result (Dec 2026): vi_lc/<id>/hq720_pt.jpg.
  const dom = page(`<ytd-video-renderer><a href="/watch?v=${id}"><img id="t" src="https://i.ytimg.com/vi_lc/${id}/hq720_pt.jpg?sqp=x&amp;rs=y" srcset="a 1x"></a></ytd-video-renderer>` +
    '<img id="plain" src="https://i.ytimg.com/vi/zzzzzzzzzzz/hq720_custom_1.jpg">' +
    '<img id="ab" src="https://i.ytimg.com/vi/zzzzzzzzzzz/hqdefault_4933.jpg">', 'https://www.youtube.com/');
  const { document } = dom.window;
  dom.window.eval(code.thumbnails());
  const img = document.querySelector('#t');
  assert.equal(img.getAttribute('src'), `https://i.ytimg.com/vi/${id}/hq720.jpg`, 'Same size as the localized image');
  assert.equal(img.hasAttribute('srcset'), false);
  assert.equal(document.querySelector('#plain').getAttribute('src'), 'https://i.ytimg.com/vi/zzzzzzzzzzz/hq720_custom_1.jpg', 'A/B test thumbnails are not translations');
  assert.equal(document.querySelector('#ab').getAttribute('src'), 'https://i.ytimg.com/vi/zzzzzzzzzzz/hqdefault_4933.jpg');

  // No hq720 for this video: YouTube answers with a 120x90 placeholder, so hqdefault is next.
  Object.defineProperties(img, { naturalWidth: { value: 120, configurable: true }, naturalHeight: { value: 90, configurable: true } });
  img.dispatchEvent(new dom.window.Event('load'));
  assert.equal(img.getAttribute('src'), `https://i.ytimg.com/vi/${id}/hqdefault.jpg`);
  Object.defineProperties(img, { naturalWidth: { value: 480 }, naturalHeight: { value: 360 } });
  img.dispatchEvent(new dom.window.Event('load'));
  img.dispatchEvent(new dom.window.Event('error'));
  assert.equal(img.getAttribute('src'), `https://i.ytimg.com/vi/${id}/hqdefault.jpg`, 'Done once a real image loaded');

  // Lazy-loaded: YouTube sets src later; id taken from the card when the path has none.
  const lazy = document.createElement('img');
  document.querySelector('a').append(lazy);
  await sleep(0);
  lazy.setAttribute('src', 'https://i.ytimg.com/vi_lc/other/hqdefault_pt-BR.jpg');
  await sleep(0);
  assert.equal(lazy.getAttribute('src'), `https://i.ytimg.com/vi/${id}/hqdefault.jpg`);

  // Every original fails: the translated image comes back and is left alone.
  lazy.dispatchEvent(new dom.window.Event('error'));
  await sleep(0);
  assert.equal(lazy.getAttribute('src'), 'https://i.ytimg.com/vi_lc/other/hqdefault_pt-BR.jpg');

  // webp variant keeps its format.
  const webp = document.createElement('img');
  webp.setAttribute('src', `https://i.ytimg.com/vi_webp_lc/${id}/mqdefault_es-419.webp`);
  document.body.append(webp);
  await sleep(0);
  assert.equal(webp.getAttribute('src'), `https://i.ytimg.com/vi_webp/${id}/mqdefault.webp`);
  dom.window.close();
}

async function testSnippets() {
  const card = (id, text) => `<ytd-video-renderer id="c${id}"><a id="thumbnail" href="/watch?v=${id}"></a><a id="video-title" href="/watch?v=${id}">Title</a>
    <div class="metadata-snippet-container"><yt-formatted-string class="metadata-snippet-text">${text}</yt-formatted-string></div></ytd-video-renderer>`;
  const original = 'GTA 6 is a failure where it actually counts\u2014Wall Street. Take-Two Interactive (TTWO), the parent company of Rockstar Games, just watched billions of dollars get wiped off its stock price.';
  const translated = 'GTA 6 é um fracasso onde realmente importa: em Wall Street. A Take-Two Interactive (TTWO), empresa controladora da Rockstar ...';
  const dom = page(card('aaaaaaaaaaa', translated) + card('bbbbbbbbbbb', 'Already the original text of this video ...') +
    card('ccccccccccc', 'Texto traduzido sem resposta ...'), 'https://www.youtube.com/results?search_query=gta');
  const { window } = dom;
  const requests = [];
  const descriptions = { aaaaaaaaaaa: original, bbbbbbbbbbb: 'Already the original text of this video, and more.' };
  window.fetch = (url, init) => {
    const body = JSON.parse(init.body);
    requests.push({ url, credentials: init.credentials, videoId: body.videoId, client: body.context.client });
    if (!(body.videoId in descriptions)) return Promise.resolve({ ok: false, json: async () => null });
    return Promise.resolve({ ok: true, json: async () => ({ videoDetails: { videoId: body.videoId, shortDescription: descriptions[body.videoId] } }) });
  };
  window.eval(code.snippets());
  await sleep(120);
  const text = id => window.document.querySelector(`#c${id} .metadata-snippet-text`);
  assert.equal(requests.length, 3);
  assert.equal(requests[0].url, '/youtubei/v1/player?prettyPrint=false');
  assert.equal(requests[0].credentials, 'omit', 'Anonymous requests');
  assert.equal(requests[0].client.clientName, 'WEB');
  assert.ok(text('aaaaaaaaaaa').textContent.startsWith('GTA 6 is a failure where it actually counts'));
  assert.ok(text('aaaaaaaaaaa').textContent.endsWith(' ...'), 'Cut like YouTube cuts its snippet');
  assert.ok(text('aaaaaaaaaaa').textContent.length <= translated.length + 4);
  assert.equal(text('aaaaaaaaaaa').title, translated, 'Translation kept as a tooltip');
  assert.equal(text('bbbbbbbbbbb').textContent, 'Already the original text of this video ...', 'Original snippets are left alone');
  assert.equal(text('ccccccccccc').textContent, 'Texto traduzido sem resposta ...', 'Failed lookups leave the snippet');

  // YouTube re-renders the card with the translated text again: restored from cache, no new request.
  text('aaaaaaaaaaa').textContent = translated;
  await sleep(120);
  assert.ok(text('aaaaaaaaaaa').textContent.startsWith('GTA 6 is a failure'));
  assert.equal(requests.length, 3);

  // A recycled card for another video.
  descriptions.ddddddddddd = 'Uma descrição original em português.';
  const recycled = window.document.querySelector('#cbbbbbbbbbbb');
  for (const link of recycled.querySelectorAll('a')) link.setAttribute('href', '/watch?v=ddddddddddd');
  text('bbbbbbbbbbb').textContent = 'An English translation of it ...';
  await sleep(120);
  assert.equal(text('bbbbbbbbbbb').textContent, 'Uma descrição original em português.');
  dom.window.close();
}

function testModularFilters() {
  const main = read('original-language-adguard.txt').split('\n');
  for (const file of ['google-search.txt', 'google-translate.txt', 'reddit.txt', 'youtube-titles.txt', 'youtube-thumbnails.txt', 'youtube-snippets.txt', 'youtube-audio.txt']) {
    const rules = read(file).split('\n').filter(line => line && !line.startsWith('!'));
    assert.ok(rules.length > 0);
    for (const rule of rules) assert.ok(main.includes(rule), file + ' must reuse the main rule exactly');
  }
}

async function main() {
  testGooDecoding();
  testKeepTranslation();
  await testSearchGoo();
  await testSearchToggle();
  await testSearchToggleRetry();
  await testSearchReddit();
  await testLongFeed();
  await testFetchRetry();
  await testTitlesExtras();
  await testTabTitleWithDoubleSpaceSettles();
  await testCardsUpdateWithoutPageScans();
  await testShortsShelfTitle();
  await testTitleStructurePreserved();
  await testTitleRerenderAndReusedLink();
  await testTitlesPersistentCache();
  await testTitlesPendingTimeout();
  await testTitlesOffscreenWait();
  await testTitlesNavigation();
  await testThumbnails();
  await testSnippets();
  await testAudioShorts();
  await testAudioGivesUp();
  await testAudioNoPlayer();
  await testAudioNavigationRace();
  testAudioSkipsStudio();
  await testDetails();
  await testSocialLongFeed();
  await testSocialNoNavigation();
  await testSocialUnrelatedControls();
  testRedditLanding();
  testRedditInSite();
  testRedditLoopGuard();
  testMicrosoftLearn();
  testDebugIsOptIn();
  testUserscript();
  await testUserscriptSettingsPanel();
  await testUserscriptNoAiCollapse();
  testUserscriptIsolation();
  testUblockList();
  testModularFilters();
  testNoAiVariant();
  console.log('PASS: translate.goog, Reddit on Google, bypass, long feeds, retries, Shorts audio, details, social, Reddit, Microsoft Learn, debug, userscript, settings panel, uBlock list');
}
main().catch(err => { console.error(err); process.exitCode = 1; });
