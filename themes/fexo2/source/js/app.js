(function () {
  'use strict';

  const topLink = document.getElementById('backTop');
  const toc = document.getElementById('toc');
  const sidebar = window.matchMedia('(min-width: 1240px)');
  const sections = [];
  let current, scheduled = false;

  if (toc) {
    function arrange() { toc.open = sidebar.matches; }
    arrange();
    sidebar.addEventListener('change', arrange);
    toc.querySelectorAll('.toc-link[href^="#"]').forEach(link => {
      const heading = document.getElementById(decodeURIComponent(link.hash.slice(1)));
      if (heading) sections.push({ link, heading });
    });
    // Native fragment navigation preserves copyable URLs and back/forward history.
    toc.addEventListener('click', event => {
      if (!sidebar.matches && event.target.closest('.toc-link')) toc.open = false;
    });
  }

  function refresh() {
    scheduled = false;
    if (topLink) topLink.classList.toggle('show', window.scrollY > 200);
    if (!toc || !toc.open) return;
    const active = sections.findLast(section => section.heading.getBoundingClientRect().top <= 60);
    if (active === current) return;
    if (current) {
      current.link.classList.remove('active');
      current.link.removeAttribute('aria-current');
    }
    current = active;
    if (!active) return;
    active.link.classList.add('active');
    active.link.setAttribute('aria-current', 'location');
    if (sidebar.matches) {
      const rect = active.link.getBoundingClientRect();
      const bounds = toc.getBoundingClientRect();
      if (rect.top < bounds.top || rect.bottom > bounds.bottom) {
        toc.scrollTop += rect.top - bounds.top - bounds.height / 3;
      }
    }
  }

  if (topLink || toc) {
    window.addEventListener('scroll', () => {
      if (!scheduled) window.requestAnimationFrame(refresh);
      scheduled = true;
    }, { passive: true });
    if (toc) toc.addEventListener('toggle', refresh);
    refresh();
  }

  // Keep the masthead connected, including the running animation on the mark.
  // Every year is still a complete, linkable page without JavaScript.
  if (document.querySelector('main .timeline')) {
    const main = document.querySelector('main');
    const homePath = document.querySelector('.journal-mark')?.pathname;
    const archivePath = main.querySelector('.all-link')?.pathname;
    const metadata = 'link[rel="canonical"], link[hreflang], meta[name="description"], meta[property^="og:"], meta[name^="twitter:"]';
    let currentPath = location.pathname;
    let pending;
    let homeView;

    function inlineArchive(url) {
      return archivePath && url.pathname === homePath && (url.hash === '#all' || url.hash === '#years');
    }

    function setYears(open) {
      for (const year of main.querySelectorAll('details.timeline-year')) year.open = open;
      updateFoldControl();
    }

    function updateFoldControl() {
      const button = main.querySelector('.year-fold');
      if (!button) return;
      const opened = main.querySelector('details.timeline-year[open]');
      const label = opened ? button.dataset.close : button.dataset.open;
      if (button.textContent !== label) button.textContent = label;
      button.hidden = false;

      // Keep the home and archive URLs distinct, including across languages.
      const hash = opened ? (currentPath === homePath ? '#all' : '') : '#years';
      if (location.hash !== hash && (!opened || location.hash === '#years')) {
        history.replaceState(history.state, '', location.pathname + location.search + hash);
      }
      const alternate = document.querySelector('.lang-switch a');
      if (alternate) alternate.hash = hash;
    }

    function prepareArchive() {
      if (location.hash === '#years') setYears(false);
      else updateFoldControl();
    }
    if (inlineArchive(location)) visit(new URL(location.href), false);
    else prepareArchive();
    main.addEventListener('toggle', event => {
      if (event.target.matches('details.timeline-year')) updateFoldControl();
    }, true);

    async function readPage(path, signal) {
      const response = await fetch(path, { signal });
      if (!response.ok || response.redirected) throw new Error('Archive unavailable');
      const page = new DOMParser().parseFromString(await response.text(), 'text/html');
      if (!page.querySelector('main .timeline')) throw new Error('Expected an archive page');
      return page;
    }

    // Both views share the actual latest-year list. Keep the archive only while on the home page.
    function pairHomeViews(home, archive) {
      const first = archive?.querySelector('.timeline-year');
      const year = home.querySelector('.timeline-year');
      if (!first || first.id !== year?.id) throw new Error('Archive and home years differ');
      const heading = year.querySelector('.item-year');
      const list = year.querySelector('.list-post');
      const summary = first.querySelector('summary');
      archive.querySelector('h1')?.remove();
      first.querySelector('.list-post').remove();
      return expanded => {
        if (!expanded) {
          year.append(heading, list);
          return home;
        }
        summary.replaceChildren(heading);
        first.append(list);
        for (const group of archive.querySelectorAll('details.timeline-year')) group.open = true;
        return archive;
      };
    }

    async function visit(url, push, fromFooter = false) {
      if (pending) pending.abort();
      const request = new AbortController();
      pending = request;
      main.setAttribute('aria-busy', 'true');
      const inline = inlineArchive(url);
      try {
        const sameHome = url.pathname === homePath && currentPath === homePath;
        const next = sameHome ? document : await readPage(url.pathname, request.signal);
        const full = inline && !homeView ? await readPage(archivePath, request.signal) : null;
        if (request.signal.aborted) return;

        let timeline = next.querySelector('main .timeline');
        if (url.pathname !== homePath) homeView = null;
        if (full) homeView = pairHomeViews(timeline, full.querySelector('.archive-view'));
        if (homeView) timeline = homeView(inline);
        if (push) history.pushState(null, '', url);
        currentPath = url.pathname;
        if (next !== document) {
          document.title = next.title;
          document.querySelectorAll(metadata).forEach(node => node.remove());
          document.head.append(...next.querySelectorAll(metadata));
          for (const selector of ['.journal-name', '.journal-tools .lang-switch']) {
            const previous = document.querySelector(selector);
            const replacement = next.querySelector(selector);
            if (previous && replacement && !previous.isEqualNode(replacement)) previous.replaceWith(replacement);
          }
        }
        main.replaceChildren(timeline);
        if (homeView && !inline) {
          const alternate = document.querySelector('.lang-switch a');
          if (alternate) alternate.hash = '';
        }
        prepareArchive();
        if (inline) {
          if (push) {
            const focus = fromFooter ? '.timeline-year + .timeline-year > summary' : '.year-picker summary';
            timeline.querySelector(focus)?.focus({ preventScroll: true });
          }
          return;
        }
        const section = document.getElementById(url.hash.slice(1));
        if (section) {
          // Reveal the boundary to the next year when expanding from the footer.
          if (push && section.nextElementSibling?.classList.contains('timeline-year')) {
            window.scrollTo(0, section.getBoundingClientRect().bottom + window.scrollY - innerHeight * .35);
          } else {
            section.scrollIntoView();
          }
        } else {
          window.scrollTo(0, 0);
        }
        if (push) timeline.querySelector('.year-fold, .year-picker summary')?.focus({ preventScroll: true });
      } catch (error) {
        if (!request.signal.aborted) location.assign(inline ? archivePath : url.href);
      } finally {
        if (request === pending) {
          main.removeAttribute('aria-busy');
          pending = null;
        }
      }
    }

    document.addEventListener('click', event => {
      const picker = main.querySelector('.year-picker');
      if (picker && (!picker.contains(event.target) || event.target.closest('a'))) picker.open = false;
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey ||
          event.shiftKey || event.altKey) return;
      const summary = event.target.closest('.timeline-year > summary');
      if (summary) {
        // The last years can open below the fold on a phone. Reveal the first few titles.
        const year = summary.parentElement;
        if (!year.open && innerHeight - summary.getBoundingClientRect().bottom < 150) {
          requestAnimationFrame(() => { if (year.open) year.scrollIntoView({ block: 'start' }); });
        }
        return;
      }
      if (event.target.closest('.year-fold')) {
        if (main.querySelector('details.timeline-year[open]')) {
          const home = new URL(homePath || '/', location.href);
          if (currentPath === homePath) home.search = location.search;
          visit(home, true);
        } else {
          setYears(true);
          window.scrollTo(0, 0);
        }
        return;
      }
      if (event.target.closest('.archive-view .timeline-return')) {
        event.preventDefault();
        window.scrollTo(0, 0);
        main.querySelector('.year-fold')?.focus({ preventScroll: true });
        return;
      }
      const link = event.target.closest('.year-picker a, .year-view .timeline-return, .journal-mark, a.journal-name');
      if (!link || link.origin !== location.origin || link.target) return;
      event.preventDefault();
      const onHome = currentPath === homePath;
      const expanded = main.querySelector('.archive-view');
      if (onHome && !expanded && link.pathname === archivePath) {
        visit(new URL('#all', location.href), true, link.classList.contains('timeline-return'));
        return;
      }
      if (expanded && link.matches('.all-link') && !pending) {
        setYears(true);
        window.scrollTo(0, 0);
        return;
      }
      if (link.pathname === currentPath && !link.hash && !pending && !(onHome && expanded)) {
        window.scrollTo(0, 0);
        return;
      }
      visit(new URL(link.href), true);
    });
    document.addEventListener('keydown', event => {
      const picker = main.querySelector('.year-picker[open]');
      if (event.key !== 'Escape' || !picker) return;
      picker.open = false;
      picker.querySelector('summary').focus();
    });
    window.addEventListener('popstate', () => {
      const homeChanged = currentPath === homePath && !!inlineArchive(location) !== !!main.querySelector('.archive-view');
      if (currentPath !== location.pathname || pending || homeChanged) visit(new URL(location.href), false);
      else if (location.hash === '#years' || location.hash === '#all') setYears(location.hash === '#all');
    });
  }

  // Preserve shared URLs from the previous single-page topic index.
  const topics = document.querySelector('.topic-list');
  if (topics && location.hash) {
    try {
      const name = decodeURIComponent(location.hash.slice(1));
      const link = Array.from(topics.querySelectorAll('a')).find(item =>
        item.id === name || item.firstElementChild.textContent === name);
      if (link) location.replace(link.href);
    } catch (_) {
      // An invalid fragment should still leave a usable index.
    }
  }
})();
