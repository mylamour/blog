'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const repositoryRoot = path.resolve(__dirname, '..');
const loadScriptTemplate = readFileSync(
  path.join(repositoryRoot, 'themes/fexo2/layout/_partial/load-script.ejs'),
  'utf8'
);
const customCss = readFileSync(
  path.join(repositoryRoot, 'themes/fexo2/source/css/custom.css'),
  'utf8'
);
const itemPostSass = readFileSync(
  path.join(repositoryRoot, 'themes/fexo2/source/sass/component/_item-post.scss'),
  'utf8'
);

function loadIsMermaidSource() {
  const match = /(function isMermaidSource\(source\) \{[\s\S]*?\n  \})\n\n  function loadScript/.exec(loadScriptTemplate);
  assert.ok(match, 'load-script.ejs must define isMermaidSource immediately before loadScript');
  return vm.runInNewContext(`(${match[1]})`);
}

test('recognizes Mermaid after directives and comments', () => {
  const isMermaidSource = loadIsMermaidSource();
  const examples = [
    `%%{init: {'theme':'base'}}%%\nflowchart TB\n  A --> B`,
    `%% explain the diagram\nsequenceDiagram\n  A->>B: hello`,
    `graph LR\n  A --> B`
  ];

  for (const source of examples) {
    assert.equal(isMermaidSource(source), true, source);
  }
});

test('does not treat ordinary plaintext as Mermaid', () => {
  const isMermaidSource = loadIsMermaidSource();
  const examples = [
    'echo flowchart TB',
    '{"graph":"LR"}',
    '%% a comment without a diagram\nplain text',
    'flowcharting is not a Mermaid declaration'
  ];

  for (const source of examples) {
    assert.equal(isMermaidSource(source), false, source);
  }
});

test('recognizes all Mermaid blocks in both latest article sources', () => {
  const isMermaidSource = loadIsMermaidSource();
  const articlePaths = [
    'source/_posts/2026-07-19-agentic-software-engineering-real-sdlc.md',
    'source-en/_posts/2026-07-19-agentic-software-engineering-real-sdlc.md'
  ];

  for (const articlePath of articlePaths) {
    const source = readFileSync(path.join(repositoryRoot, articlePath), 'utf8');
    const blocks = Array.from(source.matchAll(/```mermaid\n([\s\S]*?)```/g), (match) => match[1]);
    assert.equal(blocks.length, 14, articlePath);
    assert.equal(blocks.every(isMermaidSource), true, articlePath);
  }
});

test('the timeline, navigation and articles use the same responsive column in both languages', () => {
  const column = customCss.match(/([^{}]+)\{\s*width: min\(var\(--page-max\), calc\(100% - 2 \* var\(--page-gutter\)\)\);/);
  assert.ok(column);
  const selectors = column[1].split(',').map(value => value.trim());
  for (const selector of ['.journal .masthead', '.journal .content.timeline', '.site-nav', '.content.content-post']) {
    assert.ok(selectors.includes(selector), selector);
  }
  assert.match(customCss, /\.item-post \.post-title\s*\{\s*max-width: 100%;/);
  assert.doesNotMatch(customCss, /html\[lang="en"\] \.content\.content-archive/);
  assert.doesNotMatch(customCss, /html\[lang="en"\] \.item-post \.post-title/);
  assert.match(itemPostSass, /grid-template-columns: .*minmax\(0, 1fr\)/);
  assert.match(itemPostSass, /white-space: normal/);
  assert.doesNotMatch(itemPostSass, /text-overflow: ellipsis/);
});

test('keeps sidebar TOC links at a stable font weight', () => {
  assert.doesNotMatch(customCss, /\.toc,\s*\.toc-title\s*\{/);
  assert.match(customCss, /\.toc-title\s*\{[^}]*font-weight:\s*700;/);
  assert.match(customCss, /\.toc-article a\s*\{[^}]*font-weight:\s*400;/);
  assert.match(
    customCss,
    /\.toc-article a:hover,\s*\.toc-article a\.toc-link\.active\s*\{[^}]*font-weight:\s*400;/
  );
});

test('uses level-two subsections in both latest article sources', () => {
  const expectedSubsections = new Map([
    [
      'source/_posts/2026-07-19-agentic-software-engineering-real-sdlc.md',
      [
        '先审计真实 capability，再相信角色文档',
        'Finding 不是结论，反证决定影响边界'
      ]
    ],
    [
      'source-en/_posts/2026-07-19-agentic-software-engineering-real-sdlc.md',
      [
        'Audit Real Capability Before Trusting Role Documentation',
        'A Finding Is Not a Conclusion; Counterevidence Defines the Impact Boundary'
      ]
    ]
  ]);

  for (const [articlePath, expected] of expectedSubsections) {
    const source = readFileSync(path.join(repositoryRoot, articlePath), 'utf8');
    const headings = Array.from(
      source.matchAll(/^(#{1,6})\s+(.+)$/gm),
      (match) => ({ level: match[1].length, text: match[2] })
    );
    const levels = headings.map(({ level }) => level);

    assert.deepEqual(
      headings.filter(({ level }) => level === 2).map(({ text }) => text),
      expected,
      articlePath
    );
    assert.equal(levels.every((level) => level <= 2), true, articlePath);
    for (let index = 1; index < levels.length; index += 1) {
      assert.ok(levels[index] <= levels[index - 1] + 1, articlePath);
    }
  }
});

test('a later year selection wins without detaching the rotating mark', async t => {
  const { JSDOM } = require('jsdom');
  const menu = '<details class="year-picker"><summary>Years</summary>' +
    '<a href="/blog/2024/">2024</a><a href="/blog/2025/">2025</a></details>';
  const page = year => `<title>${year}</title><link rel="canonical" href="/blog/${year}/">
    <header class="masthead"><a class="journal-mark"><img></a></header>
    <main><div class="timeline">${menu}<section id="year-${year}"></section></div></main>`;
  const { window } = new JSDOM(page(2026), { url: 'https://fz.cool/', runScripts: 'outside-only' });
  t.after(() => window.close());
  const { document } = window;
  const mark = document.querySelector('.journal-mark img');
  const removed = [];
  const observer = new window.MutationObserver(records => {
    for (const record of records) removed.push(...record.removedNodes);
  });
  observer.observe(document.body, { childList: true, subtree: true });
  window.matchMedia = () => ({ matches: false });
  window.scrollTo = () => {};
  const requests = [];
  window.fetch = (url, { signal }) => new Promise(resolve => {
    requests.push({ signal, complete: () => resolve({ ok: true, text: () => page(url.split('/')[2]) }) });
  });
  window.eval(readFileSync(path.join(repositoryRoot, 'themes/fexo2/source/js/app.js'), 'utf8'));
  for (const link of document.querySelectorAll('.year-picker a')) link.click();
  assert.equal(requests[0].signal.aborted, true);
  requests[1].complete();
  requests[0].complete();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(window.location.pathname, '/blog/2025/');
  assert.equal(document.title, '2025');
  assert.equal(document.querySelector('link[rel=canonical]').href, window.location.href);
  assert.ok(document.querySelector('main:not([aria-busy]) #year-2025'));
  assert.equal(document.querySelector('.journal-mark img'), mark);
  assert.equal(removed.some(node => node.contains(mark)), false);
});

test('both home links expand older years in place and keep the home heading, URL and article list', async t => {
  const { JSDOM } = require('jsdom');
  const home = `<title>Home</title><link rel="canonical" href="/">
    <header><a class="journal-mark" href="/"><img></a><h1 class="journal-name">I</h1>
    <span class="lang-switch"><a href="https://fz.cool/">中文</a></span></header>
    <main><div class="timeline year-view">
      <details class="year-picker"><summary>Years</summary><a class="all-link" href="/blog/">All posts</a></details>
      <section class="timeline-year" id="year-2026"><h2 class="item-year">2026</h2><ul class="list-post"></ul></section>
      <a class="timeline-return" href="/blog/#year-2026">All posts</a>
    </div></main>`;
  const archive = `<title>All posts</title><main><div class="timeline archive-view">
    <h1>All posts</h1><button class="year-fold" data-open="Expand" data-close="Collapse" hidden></button>
    <details class="year-picker"><summary>Years</summary></details>
    ${[2026, 2025].map(year => `<details open class="timeline-year" id="year-${year}">
      <summary><h2 class="item-year">${year}</h2></summary><ul class="list-post"></ul></details>`).join('')}
    </div></main>`;
  for (const target of ['.timeline-return', '.all-link', '#all', '#years']) {
    const { window } = new JSDOM(home, {
      url: 'https://iami.xyz/' + (target.startsWith('#') ? target : ''), runScripts: 'outside-only'
    });
    t.after(() => window.close());
    const { document } = window;
    const list = document.querySelector('.list-post');
    const mark = document.querySelector('.journal-mark img');
    const requests = [];
    let scrolls = 0;
    window.matchMedia = () => ({ matches: false });
    window.scrollTo = () => { scrolls++; };
    window.fetch = async url => {
      requests.push(url);
      return { ok: true, text: async () => archive };
    };
    window.eval(readFileSync(path.join(repositoryRoot, 'themes/fexo2/source/js/app.js'), 'utf8'));
    if (target.startsWith('.')) {
      assert.deepEqual(requests, []);
      document.querySelector(target).click();
    }
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(requests, ['/blog/']);
    assert.equal(scrolls, 0);
    assert.equal(document.title, 'Home');
    assert.equal(document.querySelector('link[rel=canonical]').href, 'https://iami.xyz/');
    assert.equal(document.querySelectorAll('h1').length, 1);
    assert.equal(document.querySelector('h1').textContent, 'I');
    assert.equal(document.querySelector('.journal-mark img'), mark);
    assert.equal(document.querySelector('.archive-view .list-post'), list);
    assert.equal(document.querySelectorAll('.timeline-year').length, 2);
    const hash = target === '#years' ? '#years' : '#all';
    assert.equal(window.location.href, 'https://iami.xyz/' + hash);
    assert.equal(document.querySelector('.lang-switch a').hash, hash);
    assert.equal(document.querySelectorAll('.timeline-year[open]').length, hash === '#years' ? 0 : 2);
    if (hash === '#years') {
      document.querySelector('.year-fold').click();
      assert.equal(window.location.hash, '#all');
    }
    // The latest year may have been folded manually while reading an older one.
    document.querySelector('#year-2026').open = false;
    document.querySelector('.year-fold').click();
    assert.equal(window.location.href, 'https://iami.xyz/');
    assert.equal(document.querySelector('.lang-switch a').hash, '');
    assert.equal(document.querySelector('.year-fold'), null);
    assert.equal(document.querySelectorAll('.timeline-year').length, 1);
    assert.equal(document.querySelector('section#year-2026 .list-post'), list);
    assert.equal(document.querySelector('.journal-mark img'), mark);
    document.querySelector('.timeline-return').click();
    assert.equal(document.querySelectorAll('.timeline-year[open]').length, 2);
    assert.equal(document.querySelectorAll('#year-2026 .list-post').length, 1);
    assert.equal(document.querySelector('#year-2026 .list-post'), list);
    assert.deepEqual(requests, ['/blog/']);
    // Let the native details toggle events run before jsdom tears down location.
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(window.location.hash, '#all');
  }
});

test('archive directory survives a reload and carries over to the other language', async t => {
  const { JSDOM } = require('jsdom');
  const { window } = new JSDOM(`
    <header><a class="journal-mark" href="/"><img></a><div class="journal-tools">
      <span class="lang-switch"><a href="https://iami.xyz/blog/">EN</a></span>
    </div></header>
    <main><div class="timeline archive-view">
      <button class="year-fold" data-open="Expand" data-close="Collapse" hidden></button>
      <details class="timeline-year" open><summary>2026</summary></details>
      <details class="timeline-year" open><summary>2025</summary></details>
    </div></main>`, { url: 'https://fz.cool/blog/#years', runScripts: 'outside-only' });
  t.after(() => window.close());
  window.matchMedia = () => ({ matches: false });
  window.scrollTo = () => {};
  window.fetch = async url => {
    assert.equal(url, '/');
    return { ok: true, text: async () => `
      <header><div class="journal-tools"><span class="lang-switch"><a href="https://iami.xyz/">EN</a></span></div></header>
      <main><div class="timeline year-view"><section class="timeline-year" id="year-2026"></section></div></main>` };
  };
  window.eval(readFileSync(path.join(repositoryRoot, 'themes/fexo2/source/js/app.js'), 'utf8'));
  const { document } = window;
  const button = document.querySelector('.year-fold');
  const switcher = document.querySelector('.lang-switch a');
  const count = () => document.querySelectorAll('.timeline-year[open]').length;
  assert.equal(count(), 0);
  assert.equal(button.hidden, false);
  assert.equal(button.textContent, 'Expand');
  assert.equal(switcher.href, 'https://iami.xyz/blog/#years');
  button.click();
  assert.equal(count(), 2);
  assert.equal(button.textContent, 'Collapse');
  assert.equal(window.location.hash, '');
  assert.equal(switcher.href, 'https://iami.xyz/blog/');
  for (const group of document.querySelectorAll('.timeline-year')) group.open = false;
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(count(), 0);
  assert.equal(window.location.hash, '#years');
  // Flush both native toggle events before observing a single manual change.
  await new Promise(resolve => setTimeout(resolve, 0));
  const year = document.querySelector('.timeline-year');
  const toggled = new Promise(resolve => year.addEventListener('toggle', resolve, { once: true }));
  year.open = true;
  await toggled;
  assert.equal(count(), 1);
  assert.equal(window.location.hash, '');
  assert.equal(button.textContent, 'Collapse');
  button.click();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(window.location.href, 'https://fz.cool/');
  assert.equal(document.querySelector('.lang-switch a').href, 'https://iami.xyz/');
  assert.equal(document.querySelectorAll('.timeline-year').length, 1);
  assert.ok(document.querySelector('.year-view #year-2026'));
});
