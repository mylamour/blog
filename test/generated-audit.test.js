'use strict';

const assert = require('node:assert/strict');
const Hexo = require('hexo');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const test = require('node:test');
const ejs = require('hexo-renderer-ejs/node_modules/ejs');
const {
  routeForOutputFile,
  buildRouteIndex,
  resolveLocalReference,
  validateGeneratedLinks,
  validateListingCounts,
  validateHtmlPage,
  validateSitemap,
  validateAtom,
  validateGeneratedSite
} = require('../lib/generated-audit');
const { buildInventory, parsePostSource } = require('../lib/content-inventory');
const { SITES, postPath } = require('../lib/site-policy');
const { topicsFor } = require('../lib/topics');

const repositoryRoot = path.resolve(__dirname, '..');

async function buildEnglishSite(t) {
  // Prebuild also runs this test on the Chinese deployment. Keep all English
  // output, the database and the merged config out of the publish directory.
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'english-site-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const site = new Hexo(repositoryRoot, {
    config: '_config.yml,_config.en.yml', output: root, silent: true
  });
  await site.init();
  site.public_dir = path.join(root, 'public') + path.sep;
  // Simulate a source plugin reading locals before all posts have loaded.
  site.locals.get('posts');
  await site.call('generate', { bail: true });
  await site.exit();
  return site.public_dir;
}

function codes(diagnostics) {
  return diagnostics.map((diagnostic) => diagnostic.code);
}

function routes(values) {
  return new Map(values.map((route) => [route, route === '/' ? 'index.html' : `${route.slice(1)}index.html`]));
}

function generatedLinks({
  html,
  siteId = 'zh',
  sourceRoute = '/page/',
  routeValues = [sourceRoute],
  targetHtml = {},
  baseline = []
}) {
  const routeIndex = routes(routeValues);
  const htmlByRoute = new Map([
    [sourceRoute, { html, file: routeIndex.get(sourceRoute) }],
    ...Object.entries(targetHtml).map(([route, target]) => [
      route,
      { html: target, file: routeIndex.get(route) }
    ])
  ]);
  return validateGeneratedLinks({ siteId, routeIndex, htmlByRoute, baseline });
}

function post(file, side, translated = true) {
  return parsePostSource({
    file,
    side,
    source: `---\nlayout: post\ntitle: Example\ndate: 2025-01-02\ntranslated: ${translated}\n---\nBody\n`
  });
}

function pageHtml({
  siteId,
  canonical,
  alternate,
  alternateLanguage,
  xDefault,
  jsonLd = false,
  switchTarget = alternate
}) {
  const site = SITES[siteId];
  const alternates = alternate
    ? `<link rel="alternate" hreflang="${site.language}" href="${canonical}">
       <link rel="alternate" hreflang="${alternateLanguage}" href="${alternate}">
       <link rel="alternate" hreflang="x-default" href="${xDefault}">`
    : '';
  const structured = jsonLd
    ? `<script type="application/ld+json">${JSON.stringify({
      '@type': 'BlogPosting',
      url: canonical,
      mainEntityOfPage: { '@id': canonical }
    })}</script>`
    : '';
  const languageSwitch = switchTarget
    ? `<span class="lang-switch"><a href="${switchTarget}">switch</a></span>`
    : '';
  return `<!doctype html><html lang="${site.language}"><head>
    <link rel="canonical" href="${canonical}">
    <meta property="og:url" content="${canonical}">
    ${alternates}${structured}</head><body>${languageSwitch}</body></html>`;
}

test('maps generated output files to only their direct public routes', () => {
  assert.equal(routeForOutputFile('index.html'), '/');
  assert.equal(routeForOutputFile('foo/index.html'), '/foo/');
  assert.equal(routeForOutputFile('foo.txt'), '/foo.txt');
  assert.equal(routeForOutputFile('assets/App.js'), '/assets/App.js');
  assert.notEqual(routeForOutputFile('foo/index.html'), '/foo');
});

test('builds a case-sensitive direct route index recursively', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'generated-routes-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  await fs.mkdir(path.join(root, 'Foo'), { recursive: true });
  await fs.writeFile(path.join(root, 'index.html'), 'home');
  await fs.writeFile(path.join(root, 'Foo', 'index.html'), 'upper');
  await fs.writeFile(path.join(root, 'asset.txt'), 'asset');

  const index = await buildRouteIndex(root);
  assert.deepEqual([...index.keys()].sort(), ['/', '/Foo/', '/asset.txt']);
  assert.equal(index.has('/foo/'), false);
  assert.equal(index.has('/Foo'), false);
});

test('sitemap rejects double encoding and URLs without direct generated routes', () => {
  const routeIndex = routes(['/', '/sitemap.xml', '/present/']);
  const xml = `<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
    <url><loc>${SITES.zh.origin}/%25E5%25AE%2589/</loc></url>
    <url><loc>${SITES.zh.origin}/missing/</loc></url>
  </urlset>`;
  const diagnostics = validateSitemap({ xml, siteId: 'zh', routeIndex, file: 'public/sitemap.xml' });
  assert.deepEqual(codes(diagnostics), [
    'GEN_SITEMAP_DOUBLE_ENCODED',
    'GEN_SITEMAP_MISSING_ROUTE'
  ]);
});

test('English sitemap paths must be lowercase', () => {
  const xml = `<?xml version="1.0"?><urlset><url><loc>${SITES.en.origin}/Upper/</loc></url></urlset>`;
  const diagnostics = validateSitemap({
    xml,
    siteId: 'en',
    routeIndex: routes(['/Upper/']),
    file: 'public/sitemap.xml'
  });
  assert.equal(codes(diagnostics).includes('GEN_ENGLISH_PATH_NOT_LOWERCASE'), true);
});

test('sitemap accepts an explicit index file but not an extensionless rewrite route', () => {
  const routeIndex = routes(['/foo/']);
  const accepted = `<?xml version="1.0"?><urlset><url><loc>${SITES.zh.origin}/foo/index.html</loc></url></urlset>`;
  assert.deepEqual(validateSitemap({ xml: accepted, siteId: 'zh', routeIndex }), []);

  const rewritten = `<?xml version="1.0"?><urlset><url><loc>${SITES.zh.origin}/foo</loc></url></urlset>`;
  assert.equal(codes(validateSitemap({
    xml: rewritten,
    siteId: 'zh',
    routeIndex
  })).includes('GEN_SITEMAP_MISSING_ROUTE'), true);
});

test('Atom requires exact feed URLs, matching entry link and ID, and direct lowercase routes', () => {
  const xml = `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom">
    <link rel="self" href="${SITES.en.origin}/wrong.xml"/>
    <id>${SITES.en.origin}/wrong/</id>
    <entry><link href="${SITES.en.origin}/Upper/"/><id>${SITES.en.origin}/different/</id></entry>
  </feed>`;
  const diagnostics = validateAtom({
    xml,
    siteId: 'en',
    routeIndex: routes(['/', '/atom.xml', '/Upper/']),
    file: 'public/atom.xml'
  });
  assert.equal(codes(diagnostics).includes('GEN_ATOM_SELF_URL'), true);
  assert.equal(codes(diagnostics).includes('GEN_ATOM_FEED_ID'), true);
  assert.equal(codes(diagnostics).includes('GEN_ATOM_ENTRY_LINK_ID_MISMATCH'), true);
  assert.equal(codes(diagnostics).includes('GEN_ENGLISH_PATH_NOT_LOWERCASE'), true);
});

test('valid Atom has an exact self URL, home feed ID, and entry link equal to ID', () => {
  const entry = `${SITES.zh.origin}/Example/`;
  const xml = `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom">
    <link rel="self" href="${SITES.zh.origin}/atom.xml"/>
    <link href="${SITES.zh.origin}/"/>
    <id>${SITES.zh.origin}/</id>
    <entry><link href="${entry}"/><id>${entry}</id></entry>
  </feed>`;
  assert.deepEqual(validateAtom({
    xml,
    siteId: 'zh',
    routeIndex: routes(['/', '/atom.xml', '/Example/'])
  }), []);
});

test('post HTML metadata, language, hreflang and visible switch follow inventory policy', () => {
  const key = '2025-01-02-Example.md';
  const inventory = buildInventory([
    post(`source/_posts/${key}`, 'zh'),
    post(`source-en/_posts/${key}`, 'en')
  ]);
  const route = postPath('en', key);
  const canonical = `${SITES.en.origin}${route}`;
  const alternate = `${SITES.zh.origin}${postPath('zh', key)}`;
  const html = pageHtml({
    siteId: 'en',
    canonical,
    alternate,
    alternateLanguage: SITES.zh.language,
    xDefault: canonical,
    jsonLd: true
  });
  assert.deepEqual(validateHtmlPage({ html, route, siteId: 'en', inventory }), []);

  const broken = html.replaceAll(canonical, `${SITES.en.origin}/wrong/`);
  const brokenCodes = codes(validateHtmlPage({ html: broken, route, siteId: 'en', inventory }));
  assert.equal(brokenCodes.includes('GEN_HTML_CANONICAL'), true);
  assert.equal(brokenCodes.includes('GEN_HTML_OG_URL'), true);
  assert.equal(brokenCodes.includes('GEN_HTML_JSONLD_URL'), true);
  assert.equal(brokenCodes.includes('GEN_HTML_JSONLD_MAIN_ENTITY'), true);
  assert.equal(brokenCodes.includes('GEN_HTML_HREFLANG'), true);
});

test('Chinese generated post matching preserves the tracked filename slug', () => {
  const key = '2025-01-02-Example_Post.md';
  const inventory = buildInventory([
    post(`source/_posts/${key}`, 'zh'),
    post(`source-en/_posts/${key}`, 'en')
  ]);
  const route = '/Example_Post/';
  const canonical = `${SITES.zh.origin}${route}`;
  const alternate = `${SITES.en.origin}${postPath('en', key)}`;
  const html = pageHtml({
    siteId: 'zh',
    canonical,
    alternate,
    alternateLanguage: SITES.en.language,
    xDefault: alternate,
    jsonLd: true
  });
  assert.deepEqual(validateHtmlPage({ html, route, siteId: 'zh', inventory }), []);
  assert.equal(codes(validateHtmlPage({
    html: html.replace(canonical, `${SITES.zh.origin}/wrong/`),
    route,
    siteId: 'zh',
    inventory
  })).includes('GEN_HTML_CANONICAL'), true);
});

test('shared landing pages require alternates while taxonomy detail pages forbid them', () => {
  const inventory = buildInventory([]);
  for (const route of ['/', '/blog/', '/about/', '/story/', '/search/', '/category/', '/tag/', '/project/']) {
    const canonical = `${SITES.zh.origin}${route}`;
    const alternate = `${SITES.en.origin}${route}`;
    const html = pageHtml({
      siteId: 'zh',
      canonical,
      alternate,
      alternateLanguage: SITES.en.language,
      xDefault: alternate
    });
    assert.deepEqual(validateHtmlPage({ html, route, siteId: 'zh', inventory }), [], route);
  }

  const taxonomy = pageHtml({
    siteId: 'en',
    canonical: `${SITES.en.origin}/tags/Security/`,
    alternate: `${SITES.zh.origin}/tags/Security/`,
    alternateLanguage: SITES.zh.language,
    xDefault: `${SITES.en.origin}/tags/Security/`
  });
  const taxonomyCodes = codes(validateHtmlPage({
    html: taxonomy,
    route: '/tags/Security/',
    siteId: 'en',
    inventory
  }));
  assert.equal(taxonomyCodes.includes('GEN_HTML_UNEXPECTED_HREFLANG'), true);
  assert.equal(taxonomyCodes.includes('GEN_HTML_UNEXPECTED_LANGUAGE_SWITCH'), true);
});

test('local references decode once, normalize NFC, preserve case, and skip non-local schemes', () => {
  const resolved = resolveLocalReference({
    reference: '../Cafe%CC%81/File.PNG?raw=1#preview',
    fromRoute: '/posts/example/',
    siteId: 'en'
  });
  assert.equal(resolved.skip, false);
  assert.equal(resolved.route, '/posts/Café/File.PNG');
  assert.equal(resolved.query, '?raw=1');
  assert.equal(resolved.fragment, '#preview');
  assert.equal(resolveLocalReference({
    reference: 'mailto:hello@example.test', fromRoute: '/', siteId: 'en'
  }).skip, true);
  assert.equal(resolveLocalReference({
    reference: 'https://example.test/file', fromRoute: '/', siteId: 'en'
  }).skip, true);
  assert.equal(resolveLocalReference({
    reference: 'https://example.test/%25E5/', fromRoute: '/', siteId: 'en'
  }).skip, true);

  const invalid = resolveLocalReference({
    reference: '/%25E5%25AE%2589/', fromRoute: '/', siteId: 'zh'
  });
  assert.equal(invalid.diagnostic.code, 'GEN_REFERENCE_DOUBLE_ENCODED');
});

test('generated links require case-sensitive direct routes', () => {
  const diagnostics = generatedLinks({
    html: '<a href="/Foo/">direct</a><a href="/foo/">wrong case</a><a href="/Foo">rewrite only</a>',
    routeValues: ['/page/', '/Foo/']
  });
  const missing = diagnostics.filter((item) => item.code === 'GEN_LINK_TARGET_MISSING');

  assert.equal(diagnostics.length, 2);
  assert.equal(missing.length, 2);
  assert.equal(missing.some((item) => item.message.includes('/foo/')), true);
  assert.equal(missing.some((item) => item.message.includes('/Foo"')), true);
});

test('an exact missing-link baseline tuple suppresses only that pair and emits one aggregate warning', () => {
  const diagnostics = generatedLinks({
    html: '<a href="/missing-a">approved</a><a href="/missing-b">new regression</a>',
    baseline: [{ source: '/page/', target: '/missing-a', reason: 'historical deletion' }]
  });

  assert.deepEqual(
    diagnostics.map(({ severity, code }) => ({ severity, code })),
    [
      { severity: 'warning', code: 'GEN_LINK_BASELINE_MATCHED' },
      { severity: 'error', code: 'GEN_LINK_TARGET_MISSING' }
    ]
  );
  assert.equal(diagnostics[1].message.includes('/missing-b'), true);
});

test('a link baseline entry is stale when its source reference disappears', () => {
  const diagnostics = generatedLinks({
    html: '<p>No historical reference remains.</p>',
    baseline: [{ source: '/page/', target: '/missing', reason: 'historical deletion' }]
  });

  assert.deepEqual(codes(diagnostics), ['GEN_LINK_BASELINE_STALE']);
  assert.equal(diagnostics[0].severity, 'error');
});

test('a link baseline entry is stale when its target starts existing', () => {
  const diagnostics = generatedLinks({
    html: '<a href="/restored/">restored</a>',
    routeValues: ['/page/', '/restored/'],
    targetHtml: { '/restored/': '<h1>Restored</h1>' },
    baseline: [{ source: '/page/', target: '/restored/', reason: 'historical deletion' }]
  });

  assert.deepEqual(codes(diagnostics), ['GEN_LINK_BASELINE_STALE']);
  assert.equal(diagnostics[0].severity, 'error');
});

test('internal HTML fragments decode once and must match an exact target id', () => {
  const diagnostics = generatedLinks({
    html: '<div id="local"></div><a href="#local">local</a><a href="/target/#%E4%BD%A0%E5%A5%BD">valid</a><a href="/target/#missing">invalid</a>',
    routeValues: ['/page/', '/target/'],
    targetHtml: { '/target/': '<h2 id="你好">Decoded once</h2>' }
  });

  assert.deepEqual(codes(diagnostics), ['GEN_FRAGMENT_MISSING']);
  assert.equal(diagnostics[0].message.includes('#missing'), true);
});

test('generated link audit inspects resource attributes and parses srcset URLs', () => {
  const diagnostics = generatedLinks({
    html: `
      <a href="/missing-a">a</a>
      <link href="/missing-link.css">
      <script src="/missing-script.js"></script>
      <img src="/missing-image.png" data-src="/missing-lazy.png"
        srcset="data:image/svg+xml,%3Csvg%3E 1x, /missing-srcset.png 2x">
      <source src="/missing-source.mp4" srcset="/missing-source-1.png 1x, /missing-source-2.png 2x">
      <video poster="/missing-poster.png"></video>
    `
  });

  const missingMessages = diagnostics
    .filter((item) => item.code === 'GEN_LINK_TARGET_MISSING')
    .map((item) => item.message);
  for (const target of [
    '/missing-a',
    '/missing-link.css',
    '/missing-script.js',
    '/missing-image.png',
    '/missing-lazy.png',
    '/missing-srcset.png',
    '/missing-source.mp4',
    '/missing-source-1.png',
    '/missing-source-2.png',
    '/missing-poster.png'
  ]) {
    assert.equal(missingMessages.some((message) => message.includes(target)), true, target);
  }
  assert.equal(missingMessages.length, 10);
});

test('generated English audit composes links, redirect contract, and English 404 language', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'generated-site-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const home = pageHtml({
    siteId: 'en',
    canonical: `${SITES.en.origin}/`,
    alternate: `${SITES.zh.origin}/`,
    alternateLanguage: SITES.zh.language,
    xDefault: `${SITES.en.origin}/`
  }).replace('</body>', '<a href="/historical-missing">legacy</a></body>');
  await fs.writeFile(path.join(root, 'index.html'), home);
  for (const route of ['/blog/', '/about/', '/story/', '/search/', '/category/', '/tag/', '/project/']) {
    const directory = path.join(root, route.slice(1));
    await fs.mkdir(directory, { recursive: true });
    await fs.writeFile(path.join(directory, 'index.html'), pageHtml({
      siteId: 'en',
      canonical: `${SITES.en.origin}${route}`,
      alternate: `${SITES.zh.origin}${route}`,
      alternateLanguage: SITES.zh.language,
      xDefault: `${SITES.en.origin}${route}`
    }));
  }
  await fs.writeFile(path.join(root, '404.html'), '<!doctype html><html lang="en"><body>missing</body></html>');
  await fs.writeFile(path.join(root, '_redirects'), '/* /404.html 404\n');
  await fs.writeFile(path.join(root, 'sitemap.xml'), `<?xml version="1.0"?><urlset><url><loc>${SITES.en.origin}/</loc></url></urlset>`);
  await fs.writeFile(path.join(root, 'atom.xml'), `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><link rel="self" href="${SITES.en.origin}/atom.xml"/><id>${SITES.en.origin}/</id></feed>`);

  const diagnostics = await validateGeneratedSite({
    publicDir: root,
    siteId: 'en',
    inventory: buildInventory([]),
    linkBaseline: [{
      source: '/',
      target: '/historical-missing',
      reason: 'historical deletion'
    }]
  });
  assert.deepEqual(diagnostics.map(({ severity, code }) => ({ severity, code })), [
    { severity: 'warning', code: 'GEN_LINK_BASELINE_MATCHED' }
  ]);
});

test('yearly and monthly archives use Shanghai midnight even on a UTC build host', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'archive-zone-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const site = new Hexo(repositoryRoot, { output: root, silent: true });
  await site.init();
  try {
    const moment = site.extend.helper.get('moment');
    const Query = site.model('Post').Query;
    const times = ['2018-12-31T15:59:59.000Z', '2018-12-31T16:00:00.000Z'];
    const posts = new Query(times.map(time => ({ date: moment(time).utc() })));
    const routes = await site.extend.generator.get('archive').call(site, { posts });
    const dates = path => routes.find(route => route.path === path)?.data.posts.map(post => post.date.toISOString());
    assert.deepEqual(dates('blog/2018/'), [times[0]]);
    assert.deepEqual(dates('blog/2018/12/'), [times[0]]);
    assert.deepEqual(dates('blog/2019/'), [times[1]]);
    assert.deepEqual(dates('blog/2019/01/'), [times[1]]);
  } finally {
    await site.exit();
  }
});

test('the home year and picker follow the published archive across a calendar boundary', async () => {
  const template = await fs.readFile(path.join(repositoryRoot, 'themes/fexo2/layout/archive.ejs'), 'utf8');
  const current = new Date().getFullYear();
  const years = [current, current, current + 1];
  const posts = {
    length: years.length,
    each: visit => years.forEach(year => visit({ date: { year: () => year } }))
  };
  const home = JSDOM.fragment(ejs.render(template, {
    site: { posts }, page: { posts }, config: { archive_dir: 'blog' },
    is_home: () => true, url_for: value => '/' + value, __: key => key, partial: () => ''
  }));
  assert.equal(home.querySelector('.timeline-year').id, 'year-' + Math.max(...years));
  for (const link of home.querySelectorAll('.year-picker a:not(.all-link)')) {
    const year = Number(link.querySelector('span').textContent);
    assert.equal(link.querySelector('small').textContent, '(' + years.filter(y => y === year).length + ')');
  }
});

test('listing checks follow the published links and detect stale counts and wrong topic membership', () => {
  const year = new Date().getFullYear();
  const articles = [
    { url: '/first/', tags: ['AI'], categories: ['Notes'] },
    { url: '/second/', tags: ['AI'], categories: [] }
  ];
  const pages = new Map();
  const put = (route, html) => pages.set(route, { document: JSDOM.fragment(html) });
  const list = posts => posts.map(p => `<li class="item-post"><a href="${p.url}"></a></li>`).join('');
  const timeline = `<div class="timeline"><section id="year-${year}" class="timeline-year">
    <span class="year-count">${articles.length} 篇</span>${list(articles)}</section></div>`;
  put('/', timeline);
  put('/blog/', timeline);
  put('/blog/' + year + '/', timeline);
  let filters = '';
  for (const [kind, label, index] of [['tags', 'AI', '/tag/'], ['categories', 'Notes', '/category/']]) {
    const href = '/' + kind + '/' + label + '/';
    const subset = articles.filter(post => post[kind].includes(label));
    const count = `<span class="topic-count">${subset.length}</span>`;
    put(index, `<a class="topic-link" href="${href}">${count}</a>`);
    put(href, `<h1>${label} ${count}</h1>${list(subset)}`);
    filters += `<a href="${href}" data-topic="${label}" data-kind="${kind}"><small>${subset.length}</small></a>`;
  }
  put('/search/', `<div id="search-topics">${filters}</div>
    <script id="topic-index" type="application/json">${JSON.stringify(articles)}</script>`);
  assert.deepEqual(validateListingCounts(pages), []);
  pages.get('/').document.querySelector('.year-count').textContent = '0 篇';
  pages.get('/tag/').document.querySelector('.topic-count').textContent = '0';
  pages.get('/categories/Notes/').document.querySelector('a').href = articles[1].url;
  pages.get('/search/').document.querySelector('small').textContent = '0';
  const errors = validateListingCounts(pages);
  assert.deepEqual(errors.map(error => error.location.file).sort(), ['/', '/categories/Notes/', '/search/', '/tag/']);
});

test('English entry pages, topic navigation and indexing', async t => {
  const output = await buildEnglishSite(t);

  const story = await fs.readFile(path.join(output, 'story', 'index.html'), 'utf8');
  assert.match(story, /<title>My Story/);
  const storyPage = new JSDOM(story).window.document;
  assert.equal(storyPage.querySelector('.lang-switch a').href, 'https://fz.cool/story/');
  assert.ok(storyPage.querySelector('article.journal-about h1'));
  assert.equal(storyPage.querySelector('.profile-links'), null);

  const notFound = await fs.readFile(path.join(output, '404.html'), 'utf8');
  assert.match(notFound, /<h1>The path ends here<\/h1>/);
  assert.match(notFound, /<a href="\/">Home<\/a>/);
  assert.match(notFound, /<a href="\/blog\/">All posts<\/a>/);
  assert.match(notFound, /<a href="\/search\/">Search<\/a>/);
  assert.doesNotMatch(notFound, /Chinese only|fz\.cool/);

  const readPage = async route => new JSDOM(
    await fs.readFile(path.join(output, route, 'index.html'), 'utf8')
  ).window.document;
  const home = await readPage('/');
  assert.equal(home.querySelector('h1').textContent.trim(), 'I');
  assert.match(home.title, /Felix Zhao/);
  const archive = await readPage('/blog/');
  const years = [...archive.querySelectorAll('.timeline-year')];
  const linksFor = node => [...node.querySelectorAll('.item-post a')].map(link => link.getAttribute('href'));
  assert.ok(years.length > 1);
  assert.ok(archive.querySelector('.year-tools button.year-fold[hidden][data-open][data-close]'));
  assert.equal(archive.querySelector('.timeline > h1.visually-hidden').textContent, 'All posts');
  assert.equal(archive.querySelector('.year-tools h1, .year-tools .year-count'), null);
  assert.equal(archive.querySelector('.year-picker .all-link').textContent, 'All posts · ' + linksFor(archive).length);
  assert.ok(years.every(group => group.matches('details[open]') && group.querySelector('summary .item-year')));
  assert.equal(home.querySelector('.year-fold'), null);
  assert.deepEqual([...home.querySelectorAll('.year-picker small')].map(el => el.textContent),
    years.map(group => '(' + linksFor(group).length + ')'));
  const yearPaths = years.map(group => '/blog/' + group.id.slice(5) + '/');
  assert.deepEqual([...home.querySelectorAll('.year-picker a')].map(a => a.getAttribute('href')), [...yearPaths, '/blog/']);
  assert.equal(home.querySelectorAll('.timeline-year').length, 1);
  const selected = home.querySelector('.timeline-year').id;
  assert.equal(selected, years[0].id);
  assert.deepEqual(linksFor(home), linksFor(years[0]));
  assert.equal(home.querySelector('.timeline-return').getAttribute('href'), '/blog/#' + selected);
  assert.equal(archive.querySelector('.timeline-return').hash, '#page-top');
  const older = await readPage(yearPaths[1]);
  assert.deepEqual(linksFor(older), linksFor(years[1]));
  assert.equal(older.querySelector('.year-picker [aria-current]').getAttribute('href'), yearPaths[1]);
  assert.equal(older.querySelector('.lang-switch a').href, 'https://fz.cool' + yearPaths[1]);
  const about = await readPage('/about/');
  assert.equal(about.querySelectorAll('h1').length, 1);
  assert.ok(about.querySelector('.journal-about p'));
  assert.equal(about.querySelectorAll('.journal-about a[href="/story/"]').length, 1);
  assert.ok(about.querySelector('.journal-nav [aria-current][href="/about/"]'));
  const person = JSON.parse(about.querySelector('.journal-about script[type="application/ld+json"]').textContent);
  assert.equal(person['@type'], 'Person');
  assert.equal(person.url, about.querySelector('link[rel="canonical"]').href);
  const profiles = [...about.querySelectorAll('.profile-links a[rel="me"]')];
  assert.deepEqual(profiles.map(link => link.textContent), ['GitHub', 'LinkedIn']);
  assert.deepEqual(person.sameAs, [...profiles, about.querySelector('.lang-switch a')].map(link => link.href));
  assert.ok(about.querySelector('button.copy-email[hidden][data-address]'));
  assert.ok(about.querySelector('.email-result[role="status"]'));
  assert.equal(about.querySelectorAll('.article-meta, #toc').length, 0);
  assert.equal(home.querySelectorAll('#themeToggle').length, 1);
  assert.equal(home.querySelectorAll('.lang-switch').length, 1);
  assert.ok(home.querySelector('.journal-nav a[href="/search/"]'));
  assert.ok(home.querySelector('.journal-nav a[href="/about/"]'));
  assert.ok(home.querySelector('.journal-mark img[loading="eager"]'));
  for (const date of home.querySelectorAll('.item-post time')) {
    assert.match(date.textContent, /^[A-Za-z]{3} [0-9]{1,2}$/);
    assert.ok(date.getAttribute('datetime'));
  }
  const search = await readPage('/search/');
  assert.ok(search.querySelector('button#search-more[hidden][aria-controls=list-search]'));
  const headings = JSON.parse(search.querySelector('#topic-index').textContent);
  assert.equal(headings.length, archive.querySelectorAll('.item-post').length);
  for (const link of search.querySelectorAll('#search-topics a[data-topic]')) {
    const matches = headings.filter(post => post[link.dataset.kind].includes(link.dataset.topic));
    assert.equal(matches.length, Number(link.querySelector('small').textContent));
  }
  const index = await readPage('/tag/');
  assert.ok(index.querySelector('.site-nav a[aria-current="page"][href="/tag/"]'));
  for (const node of index.querySelectorAll('.topic-link span:first-child')) {
    assert.deepEqual(topicsFor(node.textContent), [node.textContent]);
  }
  const topic = '/tags/security-architecture/';
  const count = Number(index.querySelector(`a[href="${topic}"] .topic-count`).textContent);
  const detail = await readPage(topic);
  const links = [...detail.querySelectorAll('.item-post a')].map(a => a.getAttribute('href'));
  assert.ok(count > 0);
  assert.equal(links.length, count);
  assert.equal(new Set(links).size, count);
  const article = await readPage(links[0]);
  assert.equal(article.querySelectorAll('h1').length, 1);
  assert.ok(article.querySelector(`.article-topics a[href="${topic}"]`));
  const sitemap = await fs.readFile(path.join(output, 'sitemap.xml'), 'utf8');
  assert.ok(sitemap.includes('<loc>https://iami.xyz/blog/</loc>'));
  assert.ok(sitemap.includes(`<loc>https://iami.xyz${topic}</loc>`));
  assert.doesNotMatch(sitemap, /<loc>https:\/\/iami\.xyz\/(search|project)\//);
  const posts = JSON.parse(await fs.readFile(path.join(output, 'search.json'), 'utf8'));
  assert.deepEqual(
    posts.map(post => post.url).sort(),
    [...archive.querySelectorAll('.item-post a')].map(a => a.getAttribute('href')).sort()
  );
});

test('avatar templates use a WebP source only when it is explicitly paired with the fallback avatar', async () => {
  const templateFiles = [
    'themes/fexo2/layout/_partial/home.ejs',
    'themes/fexo2/layout/_partial/component/page-header.ejs'
  ];
  const templates = await Promise.all(templateFiles.map((file) => fs.readFile(path.join(repositoryRoot, file), 'utf8')));
  const customAvatar = 'https://cdn.example.com/avatar.png';

  for (const template of templates) {
    const withoutWebp = ejs.render(template, {
      theme: { avatar: customAvatar, blog_name: '', slogan: '', home_nav: [] },
      location: '',
      __: key => key,
      page: {},
      partial: () => ''
    });
    assert.match(withoutWebp, new RegExp(`<img [^>]*src="${customAvatar}" alt=""`));
    assert.doesNotMatch(withoutWebp, /<source\s+srcset=/);

    const withWebp = ejs.render(template, {
      theme: {
        avatar: customAvatar,
        avatar_webp: '/images/custom-avatar.webp',
        blog_name: '',
        slogan: '',
        home_nav: []
      },
      location: '',
      __: key => key,
      page: {},
      partial: () => ''
    });
    assert.match(withWebp, /<picture>/);
    assert.match(withWebp, /<source\s+srcset="\/images\/custom-avatar\.webp"\s+type="image\/webp"\s*\/>/);
    assert.match(withWebp, new RegExp(`<img [^>]*src="${customAvatar}" alt=""`));
  }
});
