// Behaviour tests for the compiled experimental rules (jsdom), separate from npm test.
//   node experimental/tests/experimental.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const rules = fs.readFileSync(path.join(__dirname, '..', 'filters', 'original-language-experimental-adguard.txt'), 'utf8')
  .split('\n').filter(line => line.includes('#%#'));
const compiled = marker => {
  const found = rules.filter(rule => rule.includes(marker));
  assert.equal(found.length, 1, marker);
  return found[0].split('#%#')[1];
};
// jsdom's own requestAnimationFrame crashes when a frame fires after close(), so use timers.
const page = (html, url) => {
  const dom = new JSDOM(`<!doctype html><html><body>${html}</body></html>`, { url, runScripts: 'outside-only' });
  dom.window.requestAnimationFrame = callback => dom.window.setTimeout(callback, 0);
  return dom;
};

async function testCaptions() {
  const dom = page('<div id="movie_player"></div>', 'https://www.youtube.com/watch?v=abcdefghijk');
  const { document } = dom.window;
  const player = document.querySelector('#movie_player');
  const base = { languageCode: 'en', kind: 'asr', vssId: 'a.en' };
  let track = { ...base, translationLanguage: { languageCode: 'pt', languageName: 'Portuguese' } };
  const calls = [];
  Object.assign(player, {
    getVideoData: () => ({ video_id: 'abcdefghijk' }),
    getOption: (module, option) => (option === 'track' ? track : [base, { languageCode: 'de', vssId: '.de' }]),
    setOption: (module, option, value) => { calls.push(value); track = value; },
  });
  dom.window.eval(compiled('__agExperimentalCaptionsInstalled'));
  await sleep(400);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], base, 'same track, no translation');
  // The user turns auto-translate back on: it stays on for this video.
  track = { ...base, translationLanguage: { languageCode: 'pt' } };
  document.dispatchEvent(new dom.window.Event('yt-navigate-finish'));
  await sleep(400);
  assert.equal(calls.length, 1);
  dom.window.close();

  // Untranslated captions and captions that are off are not touched.
  const plain = page('<div id="movie_player"></div>', 'https://www.youtube.com/watch?v=bbbbbbbbbbb');
  const p = plain.window.document.querySelector('#movie_player');
  let changed = 0;
  Object.assign(p, {
    getVideoData: () => ({ video_id: 'bbbbbbbbbbb' }),
    getOption: () => ({ languageCode: 'en' }),
    setOption: () => { changed += 1; },
  });
  plain.window.eval(compiled('__agExperimentalCaptionsInstalled'));
  await sleep(400);
  assert.equal(changed, 0);
  plain.window.close();
}

async function testScrollGuard() {
  const dom = page('<div id="search"><div id="rso"><span id="toggle" jsaction="x" role="button">Ver original</span></div></div>' +
    '<span id="outside" jsaction="x" role="button">x</span>', 'https://www.google.com.br/search?q=demo');
  const { window } = dom;
  let y = 0;
  const restored = [];
  Object.defineProperty(window, 'scrollY', { get: () => y, configurable: true });
  window.scrollTo = (x, top) => { restored.push(top); y = top; };
  window.eval(compiled('__agExperimentalScrollGuardInstalled'));
  const jump = to => { y = to; window.dispatchEvent(new window.Event('scroll')); };

  window.document.querySelector('#outside').click();
  jump(300);
  assert.deepEqual(restored, [], 'clicks outside results are ignored');

  y = 120;
  window.document.querySelector('#toggle').click();
  jump(700);
  assert.deepEqual(restored, [120], 'jump after a programmatic toggle click is undone');
  await sleep(2100);
  jump(900);
  assert.deepEqual(restored, [120], 'guard ends by itself');
  window.close();
}

async function testGoogleYouTube() {
  const result = (id, text) => `<div class="MjjYud"><a href="https://www.youtube.com/watch?v=${id}"><h3>${text}</h3></a></div>`;
  const html = '<div id="search"><div id="rso">' + result('aaaaaaaaaaa', 'Título traduzido') +
    result('bbbbbbbbbbb', 'A very long original title that Google…') +
    '<div data-async-type="folsrch">' + result('ccccccccccc', 'IA') + '</div></div></div>';
  const dom = page(html, 'https://www.google.com.br/search?q=demo');
  const { window } = dom;
  const requested = [];
  const originals = { aaaaaaaaaaa: 'Translated title', bbbbbbbbbbb: 'A very long original title that Google cuts' };
  window.fetch = async url => {
    const id = new URL(new URL(url).searchParams.get('url')).searchParams.get('v');
    requested.push(id);
    return { ok: true, json: async () => ({ title: originals[id] }) };
  };
  window.eval(compiled('__agExperimentalGoogleYouTubeInstalled'));
  await sleep(50);
  const h3 = window.document.querySelectorAll('h3');
  assert.equal(h3[0].textContent, 'Translated title');
  assert.equal(h3[0].title, 'Título traduzido');
  assert.equal(h3[1].textContent, 'A very long original title that Google…', 'truncation is not a translation');
  assert.deepEqual(requested.sort(), ['aaaaaaaaaaa', 'bbbbbbbbbbb'], 'AI Overview links are skipped');
  await sleep(50);
  window.close();

  // A blocked cross-origin request switches the module off for the tab.
  const blocked = page('<div id="search">' + result('ddddddddddd', 'x') + result('eeeeeeeeeee', 'y') + '</div>', 'https://www.google.com/search?q=demo');
  let calls = 0;
  blocked.window.fetch = async () => { calls += 1; throw new TypeError('Failed to fetch'); };
  blocked.window.eval(compiled('__agExperimentalGoogleYouTubeInstalled'));
  await sleep(50);
  assert.ok(calls <= 2, 'at most the in-flight requests');
  assert.equal(blocked.window.sessionStorage.getItem('agExperimentalOembedBlocked'), '1');
  await sleep(50);
  blocked.window.close();

  // In the userscript, agUserscriptFetchJson (GM_xmlhttpRequest) replaces fetch: no CORS
  // limit, and a failed lookup never switches the module off.
  const gm = page('<div id="search">' + result('fffffffffff', 'Título') + result('ggggggggggg', 'Outro') + '</div>', 'https://www.google.com/search?q=demo');
  gm.window.sessionStorage.setItem('agExperimentalOembedBlocked', '1');
  let fetched = 0;
  gm.window.fetch = async () => { fetched += 1; };
  gm.window.agUserscriptFetchJson = async url => (url.includes('fffffffffff') ? { title: 'Original' } : null);
  gm.window.eval(compiled('__agExperimentalGoogleYouTubeInstalled'));
  await sleep(50);
  const gmTitles = gm.window.document.querySelectorAll('h3');
  assert.equal(gmTitles[0].textContent, 'Original');
  assert.equal(gmTitles[1].textContent, 'Outro', 'a failed lookup leaves the title alone');
  assert.equal(fetched, 0, 'page fetch is not used');
  gm.window.close();
}

(async () => {
  for (const test of [testCaptions, testScrollGuard, testGoogleYouTube]) {
    await test();
    console.log(`ok ${test.name}`);
  }
})().catch(error => { console.error(error); process.exit(1); });
