(function () {
  'use strict';
  const input = document.getElementById('input-search');
  if (!input) return;
  const list = document.getElementById('list-search');
  const status = document.getElementById('search-status');
  const initial = status.textContent;
  const topics = document.getElementById('search-topics');
  const chosen = document.getElementById('chosen-topics');
  const toggle = document.getElementById('toggle-topics');
  const more = document.getElementById('search-more');
  const batchSize = 24;
  const headers = JSON.parse(document.getElementById('topic-index')?.textContent || '[]').map(indexPost);
  const byUrl = new Map(headers.map(post => [post.url, post]));
  const filters = new Map();
  let posts, loading = false, composing = false;

  function indexPost(post) {
    const topics = post.topics ?? [...(post.categories || []), ...(post.tags || [])].join(' ');
    return {
      ...post,
      heading: post.title.toLowerCase(),
      text: [post.title, topics, post.content || ''].join(' ').toLowerCase()
    };
  }

  function showTopics(visible) {
    topics.hidden = !visible;
    toggle.setAttribute('aria-expanded', String(visible));
  }

  function selectTopic(kind, label) {
    if (filters.get(kind) === label) filters.delete(kind);
    else filters.set(kind, label);
    chosen.replaceChildren();
    for (const [key, value] of filters) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = value + ' ×';
      button.addEventListener('click', () => selectTopic(key, value));
      chosen.append(button);
    }
    for (const option of topics.querySelectorAll('[data-topic]')) {
      if (filters.get(option.dataset.kind) === option.dataset.topic) option.setAttribute('aria-current', 'true');
      else option.removeAttribute('aria-current');
    }
    search();
    if (input.getBoundingClientRect().top < 0) input.scrollIntoView({block: 'center'});
    if (!filters.size) input.focus({preventScroll: true});
    else toggle.focus({preventScroll: true});
  }

  if (topics) {
    toggle.addEventListener('click', () => showTopics(topics.hidden));
    topics.addEventListener('click', event => {
      const option = event.target.closest('a[data-topic]');
      if (!option || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      selectTopic(option.dataset.kind, option.dataset.topic);
    });
  }

  function highlight(node, value, pattern) {
    let start = 0;
    for (const match of value.matchAll(pattern)) {
      const mark = document.createElement('mark');
      mark.textContent = match[0];
      node.append(value.slice(start, match.index), mark);
      start = match.index + match[0].length;
    }
    node.append(value.slice(start));
  }

  function result(post, pattern) {
    const item = document.createElement('li');
    item.className = 'item';
    const link = document.createElement('a');
    link.href = post.url;
    const title = document.createElement('h2');
    title.className = 'title';
    if (pattern) highlight(title, post.title, pattern);
    else title.textContent = post.title;
    link.append(title);
    item.append(link);
    if (!pattern || !post.content) return item;
    const excerpt = document.createElement('p');
    excerpt.className = 'post-content';
    const start = Math.max(0, post.content.search(pattern) - 52);
    const text = post.content.slice(start, start + 165);
    highlight(excerpt, (start ? '…' : '') + text + (start + text.length < post.content.length ? '…' : ''), pattern);
    item.append(excerpt);
    return item;
  }

  function display(matches, pattern) {
    const focused = list.contains(document.activeElement) ? document.activeElement.href : null;
    const limit = more && pattern ? batchSize : matches.length;
    let shown = 0;
    function appendBatch(focus) {
      const batch = matches.slice(shown, shown + limit).map(post => result(post, pattern));
      list.append(...batch);
      shown += batch.length;
      if (focus) batch[0]?.querySelector('a').focus();
      if (more) more.hidden = shown >= matches.length;
    }
    list.replaceChildren();
    appendBatch(false);
    if (more) more.onclick = () => appendBatch(true);
    if (focused) {
      Array.from(list.querySelectorAll('a')).find(link => link.href === focused)?.focus({ preventScroll: true });
    }
  }

  async function search() {
    const query = input.value.trim().toLowerCase();
    const browsing = !query && !filters.size;
    if (topics) {
      showTopics(browsing);
      toggle.hidden = browsing;
    }
    if (browsing) {
      display([]);
      status.textContent = initial;
      return;
    }

    // Titles and topics are already in the page. Keep them usable on a slow or failed request.
    const pending = query && !posts;
    const words = [...new Set(query.split(/\s+/).filter(Boolean))];
    const escaped = words.map(word => word.replace(/[.*+?^$()|[\]{}\\]/g, '\\$&'));
    const pattern = query && new RegExp(escaped.join('|'), 'gi');
    const matches = (query && posts ? posts : headers).filter(post => {
      for (const [key, label] of filters) {
        if (!post[key]?.includes(label)) return false;
      }
      return words.every(word => post.text.includes(word));
    });
    const score = post => post.heading.includes(query) ? 2 : words.some(word => post.heading.includes(word)) ? 1 : 0;
    if (query) matches.sort((a, b) => score(b) - score(a));
    display(matches, pattern);
    status.textContent = pending ? status.dataset.loading
      : matches.length ? status.dataset.count.replace('{count}', matches.length) : status.dataset.empty;
    if (!pending || loading) return;

    loading = true;
    try {
      const response = await fetch('/search.json');
      if (!response.ok) throw new Error('Search index unavailable');
      posts = (await response.json()).map(post => indexPost({ ...byUrl.get(post.url), ...post }));
    } catch (_) {
      if (input.value.trim()) status.textContent = status.dataset.error;
      return;
    } finally {
      loading = false;
    }
    // Re-evaluate the latest keywords and filters after the download.
    if (!composing) search();
  }

  input.addEventListener('compositionstart', () => { composing = true; });
  input.addEventListener('input', event => { if (!event.isComposing && !composing) search(); });
  input.addEventListener('compositionend', () => { composing = false; search(); });
  search();
})();
