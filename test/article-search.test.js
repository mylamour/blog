'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { JSDOM } = require('jsdom');
const { plainText, summary } = require('../lib/article-text');

test('plain search text and descriptions preserve words without markup or scripts', () => {
  const content = '<h2>01</h2><p>A &amp; B</p><script>hidden()</script><p><code>C++</code> tips</p>';
  assert.equal(plainText(content), '01 A & B C++ tips');
  assert.equal(summary(content + '<figure>code</figure>'), 'A & B C++ tips');
  const sentence = '关于安全架构的实践经验'.repeat(9) + '。';
  assert.equal(summary(sentence + '以下是细节'.repeat(40)), sentence);
});

function searchPage(t, fetch, headers = []) {
  const { window } = new JSDOM(`
    <input id="input-search"><p id="search-status" data-count="Found {count}"
      data-empty="None" data-loading="Loading" data-error="Error">Ready</p>
    <script type="application/json" id="topic-index">${JSON.stringify(headers)}</script>
    <ul id="list-search"></ul><button id="search-more" hidden>More</button>`, { runScripts: 'outside-only' });
  t.after(() => window.close());
  window.fetch = fetch;
  window.eval(fs.readFileSync(path.join(__dirname, '../themes/fexo2/source/js/search.js'), 'utf8'));
  const input = window.document.querySelector('input');
  return {
    status: window.document.querySelector('p'),
    results: window.document.querySelector('ul'),
    more: window.document.querySelector('#search-more'),
    type(value, isComposing = false) {
      input.value = value;
      input.dispatchEvent(new window.InputEvent('input', { isComposing }));
    }
  };
}

test('searches literal technical terms, topics and IME input, ranks titles and clears stale hits', async t => {
  let requests = 0;
  const page = searchPage(t, async () => {
    requests++;
    return { ok: true, json: async () => [
      { title: 'Notes', content: 'C++ [1]', url: '/notes/', topics: '工具' },
      { title: 'C++ basics', content: '<img src=x>', url: '/cpp/', topics: '工具' }
    ] };
  });
  page.type('工', true);
  assert.equal(requests, 0);
  page.type('C++');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(page.status.textContent, 'Found 2');
  assert.equal(page.results.querySelector('a').getAttribute('href'), '/cpp/');
  assert.equal(page.results.querySelector('mark').textContent, 'C++');
  assert.equal(page.results.querySelector('img'), null);
  page.type('[ 工具');
  assert.equal(page.status.textContent, 'Found 1');
  page.type('missing');
  assert.equal(page.status.textContent, 'None');
  page.type('C++');
  page.type('');
  assert.equal(page.results.childElementCount, 0);
  assert.equal(page.status.textContent, 'Ready');
  assert.equal(requests, 1);
});

test('a delayed index load uses the latest input and recovers after a request failure', async t => {
  let finish;
  let attempts = 0;
  const page = searchPage(t, async () => {
    if (++attempts === 1) return { ok: false };
    return new Promise(resolve => { finish = resolve; });
  });
  page.type('C++');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(page.status.textContent, 'Error');
  page.type('C++');
  assert.equal(page.status.textContent, 'Loading');
  page.type('');
  finish({ ok: true, json: async () => [{ title: 'C++', content: 'a', url: '/a/' }] });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(page.results.childElementCount, 0);
  assert.equal(page.status.textContent, 'Ready');
});

test('browsing exact topics is local and can be combined with a full-text query', async t => {
  const headers = [
    { url: '/ai/', title: 'AI', categories: ['CTO'], tags: ['Data'] },
    { url: '/entry/', title: 'Arch', categories: ['Engineer'], tags: ['Data'] },
    { url: '/other/', title: 'Data', categories: ['CTO'], tags: ['Data Science'] }
  ];
  const { window } = new JSDOM(`
    <input id="input-search"><p id="search-status" data-count="Found {count}" data-empty="None"></p>
    <div id="chosen-topics"></div><button id="toggle-topics"></button>
    <div id="search-topics">
      <a href="/tags/data/" data-kind="tags" data-topic="Data">Data<small>2</small></a>
      <a href="/categories/cto/" data-kind="categories" data-topic="CTO">CTO</a>
    </div>
    <script type="application/json" id="topic-index">${JSON.stringify(headers)}</script>
    <ul id="list-search"></ul>`, { runScripts: 'outside-only' });
  t.after(() => window.close());
  let requests = 0;
  window.fetch = async () => {
    requests++;
    return { ok: true, json: async () => headers.map(({ url, title }) => ({ url, title, content: 'body only' })) };
  };
  window.eval(fs.readFileSync(path.join(__dirname, '../themes/fexo2/source/js/search.js'), 'utf8'));
  const select = selector => window.document.querySelector(selector);
  select('small').click();
  assert.equal(select('#search-status').textContent, 'Found 2');
  assert.equal(requests, 0);
  select('#toggle-topics').click();
  select('[data-topic="CTO"]').click();
  assert.equal(select('#list-search').textContent, 'AI');
  const input = select('#input-search');
  input.value = 'body';
  input.dispatchEvent(new window.InputEvent('input'));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(requests, 1);
  assert.equal(select('#search-status').textContent, 'Found 1');
  assert.equal(select('#list-search mark').textContent, 'body');
  select('#chosen-topics button').click();
  assert.equal(select('#search-status').textContent, 'Found 2');
});

test('renders local hits before the index arrives and appends full results in accessible batches', async t => {
  const headers = [
    { url: '/first/', title: 'AI architecture', tags: ['security'] },
    { url: '/second/', title: 'Notes', categories: ['AI'] }
  ];
  let finish, requests = 0;
  const page = searchPage(t, () => {
    requests++;
    return new Promise(resolve => { finish = resolve; });
  }, headers);
  page.type('AI');
  assert.equal(page.results.children.length, 2);
  assert.equal(page.status.textContent, 'Loading');
  assert.equal(page.results.querySelector('.post-content'), null);
  page.type('nothing');
  assert.equal(page.results.children.length, 0);
  page.type('ai');
  const extras = Array.from({ length: 30 }, (_, i) => ({ title: 'Other', url: '/post-' + i + '/', content: 'AI' }));
  finish({ ok: true, json: async () => [...headers, ...extras] });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(page.status.textContent, 'Found 32');
  assert.equal(page.results.children.length, 24);
  assert.equal(page.more.hidden, false);
  page.more.click();
  assert.equal(page.results.children.length, 32);
  assert.equal(page.results.ownerDocument.activeElement, page.results.children[24].querySelector('a'));
  assert.equal(new Set([...page.results.querySelectorAll('a')].map(link => link.href)).size, 32);
  assert.equal(page.more.hidden, true);
  assert.equal(requests, 1);
  page.type('');
  assert.equal(page.more.hidden, true);
});

test('a failed full-text download leaves title and topic matches usable', async t => {
  const page = searchPage(t, async () => { throw new Error('offline'); }, [
    { url: '/notes/', title: 'Notes', tags: ['安全'] }
  ]);
  page.type('安全');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(page.status.textContent, 'Error');
  assert.equal(page.results.querySelector('a').getAttribute('href'), '/notes/');
});
