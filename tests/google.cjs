const assert = require('node:assert/strict');
const vm = require('node:vm');
const { read, mainRules, optionalRules, code } = require('./helpers.cjs');

function testProxy() {
  for (const [href, expected] of [
    ['https://translate.google.com/translate?hl=pt&u=https%3A%2F%2Fexample.com%2Fthing', 'https://example.com/thing'],
    ['https://translate.google.com/website?u=https%3A%2F%2Fexample.org%2Fa', 'https://example.org/a'],
    ['https://translate.google.com/?sl=auto&tl=en&text=hi', null],
    ['https://translate.google.com/translate?u=javascript%3Aalert(1)', null],
    ['https://translate.google.com/translate?u=https%3A%2F%2Fname%3Apass%40example.com', null],
  ]) {
    let redirected = null;
    const url = new URL(href);
    const location = { hostname: url.hostname, pathname: url.pathname, href, replace: val => { redirected = val; } };
    vm.runInNewContext(code.proxy(), { location, URL });
    assert.equal(redirected, expected, `Redirect failed for ${href}`);
  }
}

function testOptionalSocial() {
  let clicked = 0;
  const rect = () => ({ top: 0, bottom: 10 });
  const button = { textContent: 'Show original', tagName: 'BUTTON', getAttribute: () => null, getBoundingClientRect: rect, click: () => { clicked++; } };
  const article = { querySelectorAll: () => [button], getBoundingClientRect: rect };
  const document = { documentElement: {}, addEventListener() {}, querySelectorAll: () => [article] };
  let scheduled;
  const context = { document, location: { hostname: 'x.com', origin: 'https://x.com' }, window: {}, innerHeight: 800,
    addEventListener() {}, MutationObserver: class { observe() {} }, setTimeout: fn => { scheduled = fn; return 1; } };
  vm.runInNewContext(code.social(), context);
  scheduled();
  assert.equal(clicked, 1);
  scheduled();
  assert.equal(clicked, 1, 'Should never repeatedly click the same element');
}

function main() {
  const compiled = read('original-language-adguard.txt');
  const rules = mainRules();
  assert.equal(rules.length, 7);
  assert.ok(compiled.includes('||reddit.com^$removeparam=tl'));
  assert.ok(compiled.includes('www.google.com.br'));
  assert.ok(!compiled.includes('$urlskip='), 'uBlock-only rule must not be included');
  for (const rule of rules) new vm.Script(rule.split('#%#')[1]);
  const optional = optionalRules();
  assert.equal(optional.length, 2);
  for (const rule of optional) new vm.Script(rule.split('#%#')[1]);
  testProxy(); testOptionalSocial();
  console.log('PASS: 8 compiled JS rules, Google rule syntax, safe proxy bypass, optional X auto-original, Reddit parameter');
}
main();
