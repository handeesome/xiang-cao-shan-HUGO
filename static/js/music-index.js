(async function () {
  'use strict';

  const MUSIC_API = '/.netlify/functions/music-library';
  const MUSIC_PAGE_SIZE = 40; // must match netlify/functions/music-library.js
  const VIDEO_BASE =
    'https://xiangcaoshan.oss-cn-beijing.aliyuncs.com/video/music/';

  const app = document.getElementById('music-app');
  if (!app) return;

  const params = new URLSearchParams(location.search);
  const currentVideo = params.get('v');
  const currentFolder = params.get('folder') || currentVideo?.slice(0, currentVideo.lastIndexOf('/') + 1) || '';
  const folderKey = 'xcs.music.list.' + currentFolder;
  let previous;
  try { previous = JSON.parse(sessionStorage.getItem(folderKey)); } catch {}
  if (currentFolder && !params.has('sort') && !params.has('page') && previous) {
    params.set('sort', previous.sort);
    params.set('page', previous.page);
    history.replaceState(history.state, '', '/music/?' + params);
  }
  const requestedPage = Math.max(
    1,
    parseInt(params.get('page') || '1', 10) || 1
  );
  let page = requestedPage;
  let sortMode = params.get('sort') === 'title' ? 'title' : 'numeric';

  const formatDuration = s => {
    if (!s) return '--:--';
    const m = Math.floor(s / 60);
    const sec = Math.floor(s % 60)
      .toString()
      .padStart(2, '0');
    return `${m}:${sec}`;
  };

  const getTitleFromVideoName = videoName =>
    String(videoName).split('/').pop().replace(/\.mp4$/i, '');

  function renderSkeleton(count = 12) {
    // Static placeholders only.
    return `
      <div class="music-grid">
        ${Array.from({ length: count })
          .map(
            () => `
          <div class="music-skeleton-card">
            <div class="music-skeleton music-skeleton-thumb"></div>
            <div style="padding: 0.75rem 0.9rem 1rem;">
              <div class="music-skeleton music-skeleton-line" style="width: 70%; height: 0.95rem;"></div>
              <div class="music-skeleton music-skeleton-line" style="width: 45%; height: 0.8rem; margin-top: 0.5rem;"></div>
            </div>
          </div>
        `
          )
          .join('')}
      </div>
    `;
  }

  function renderVideoPage() {
    document.querySelector('.music-toolbar')?.remove();

    const title = getTitleFromVideoName(currentVideo);
    const videoUrl = encodeURI(`${VIDEO_BASE}${currentVideo}`);
    const poster = `${videoUrl}?x-oss-process=video/snapshot,t_0,f_jpg,w_320`;

    app.innerHTML = '';

    const heading = document.createElement('h1');
    heading.textContent = title;

    const videoEl = document.createElement('video');
    videoEl.controls = true;
    videoEl.preload = 'metadata';
    videoEl.playsInline = true;
    videoEl.style.width = '100%';
    videoEl.poster = poster;

    const source = document.createElement('source');
    source.src = videoUrl;
    videoEl.appendChild(source);

    const backWrap = document.createElement('p');
    backWrap.style.marginTop = '2rem';

    const backLink = document.createElement('a');
    const backParams = new URLSearchParams();
    backParams.set('folder', currentFolder);
    backParams.set('sort', sortMode);
    backParams.set('page', String(page));
    backLink.href = `/music/?${backParams.toString()}`;
    backLink.textContent = '← 返回列表';

    backWrap.appendChild(backLink);

    document.querySelector('.section-art')?.remove();
    app.classList.add('music-viewer');
    app.append(backWrap, heading, videoEl);
  }

  const MUSIC_CACHE_NAME = 'music-index-v1';

  async function getCachedJson(url) {
    if (!('caches' in window)) return null;

    try {
      const cache = await caches.open(MUSIC_CACHE_NAME);
      const cached = await cache.match(url);
      return cached ? await cached.json() : null;
    } catch (e) {
      console.warn('[music-index] Failed to read cached music library:', e);
      return null;
    }
  }

  async function fetchJsonAndUpdateCache(url) {
    const res = await fetch(url, {
      cache: 'no-cache',
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);

    if ('caches' in window) {
      const cacheResponse = res.clone();
      caches
        .open(MUSIC_CACHE_NAME)
        .then(cache => cache.put(url, cacheResponse))
        .catch(() => {});
    }

    return await res.json();
  }

  let thumbnailObserver = null;
  let renderSequence = 0;

  function renderPagination({ hasMore, page: pageToRender }) {
    const nav = document.createElement('div');
    nav.className = 'music-pagination';

    const curParams = new URLSearchParams();
    if (currentFolder) curParams.set('folder', currentFolder);
    curParams.set('sort', sortMode);

    if (pageToRender > 1) {
      const prevA = document.createElement('a');
      prevA.className = 'page-link';
      prevA.href = `/music/?${curParams.toString()}&page=${pageToRender - 1}`;
      prevA.textContent = '← 上一页';
      nav.appendChild(prevA);
    }

    if (hasMore) {
      const nextA = document.createElement('a');
      nextA.className = 'page-link';
      nextA.href = `/music/?${curParams.toString()}&page=${pageToRender + 1}`;
      nextA.textContent = '下一页 →';
      nav.appendChild(nextA);
    }

    return nav;
  }

  function createMusicStatus(message, state = '') {
    const status = document.createElement('p');
    status.className = 'music-load-status';
    status.setAttribute('role', 'status');
    if (state) status.dataset.state = state;
    status.textContent = message;
    return status;
  }

  function renderLoadingState() {
    app.innerHTML = renderSkeleton();
    app.prepend(createMusicStatus('正在加载诗歌…', 'loading'));
  }

  function setMusicStatus(message, state = '') {
    let status = app.querySelector('.music-load-status');
    if (!status) {
      status = createMusicStatus(message, state);
      app.prepend(status);
      return status;
    }

    status.textContent = message;
    if (state) status.dataset.state = state;
    else delete status.dataset.state;
    return status;
  }

  function clearMusicStatus() {
    app.querySelector('.music-load-status')?.remove();
  }

  function renderMusicData(data, statusMessage = '') {
    app.innerHTML = '';

    if (statusMessage) {
      app.appendChild(createMusicStatus(statusMessage, 'cached'));
    }

    const grid = document.createElement('div');
    grid.className = 'music-grid';

    const fragment = document.createDocumentFragment();

    (data.folders || []).forEach(folder => {
      const card = document.createElement('div');
      card.className = 'music-card';

      const a = document.createElement('a');
      a.href = `/music/?folder=${encodeURIComponent(currentFolder + folder + '/')}`;

      card.classList.add('music-collection');
      a.insertAdjacentHTML('afterbegin', '<svg class="folder-icon" aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linejoin="round" stroke-width="1.65"><path d="M2 6a2 2 0 0 1 2-2h5l3 3h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2Z"/><path d="M2 10h20"/></svg>');

      const titleEl = document.createElement('div');
      titleEl.className = 'music-title';
      titleEl.textContent = folder;

      a.appendChild(titleEl);
      card.appendChild(a);
      fragment.appendChild(card);
    });

    const items = data.items || [];
    items.forEach(v => {
      const title = getTitleFromVideoName(v.name);

      const card = document.createElement('div');
      card.className = 'music-card';

      const a = document.createElement('a');
      a.href = `/music/?v=${encodeURIComponent(v.name)}&folder=${encodeURIComponent(
        currentFolder
      )}&sort=${encodeURIComponent(sortMode)}&page=${page}`;

      const thumb = `${v.url}?x-oss-process=video/snapshot,t_0,f_jpg,w_320`;

      const thumbWrap = document.createElement('div');
      thumbWrap.className = 'music-thumb';

      const img = document.createElement('img');

      img.dataset.src = thumb;
      img.className = 'music-thumb-img is-loading';
      img.alt = title;
      img.width = 320;
      img.height = 180;
      img.loading = 'lazy';
      img.decoding = 'async';

      thumbWrap.appendChild(img);

      const titleWrap = document.createElement('div');
      titleWrap.className = 'music-title';

      // XSS-safe: OSS-derived titles/folder names become text nodes.
      titleWrap.appendChild(document.createTextNode(title));

      const durationEl = document.createElement('div');
      durationEl.className = 'duration';
      durationEl.textContent = formatDuration(v.duration);
      titleWrap.appendChild(durationEl);

      a.appendChild(thumbWrap);
      a.appendChild(titleWrap);
      card.appendChild(a);
      fragment.appendChild(card);
    });

    if (currentFolder) {
      const remember = item => {
        try { sessionStorage.setItem(folderKey, JSON.stringify({ sort: sortMode, page, item })); } catch {}
      };
      const selected = previous?.sort === sortMode && previous.page === page && previous.item;
      remember(selected);
      for (const link of fragment.querySelectorAll('a[href*="?v="]')) {
        const id = new URL(link.href).searchParams.get('v');
        link.addEventListener('click', () => remember(id));
        if (id === selected) requestAnimationFrame(() => link.scrollIntoView({ block: 'center', behavior: 'instant' }));
      }
      if (data.pageInfo?.totalPages > 1) {
        const position = document.createElement('p');
        position.className = 'music-load-status';
        position.textContent = (sortMode === 'title' ? '按标题' : '按编号') + ' · 第 ' + page + ' / ' + data.pageInfo.totalPages + ' 页';
        app.appendChild(position);
      }
    }
    grid.appendChild(fragment);
    app.appendChild(grid);
    app.appendChild(
      renderPagination({
        hasMore: Boolean(data.pageInfo?.hasMore),
        page: data.pageInfo?.page || page,
      })
    );

    // Lazy load thumbnails (blur until loaded).
    if (thumbnailObserver) thumbnailObserver.disconnect();

    thumbnailObserver = new IntersectionObserver(
      entries => {
        entries.forEach(e => {
          if (!e.isIntersecting) return;

          const img = e.target;
          const realSrc = img.dataset.src;
          if (!realSrc) return;

          img.onload = () => {
            img.classList.remove('is-loading');
            thumbnailObserver?.unobserve(img);
          };

          img.onerror = () => {
            img.onerror = null;
            img.remove();
            img.classList.remove('is-loading');
            thumbnailObserver?.unobserve(img);
          };

          img.src = realSrc;
        });
      },
      { rootMargin: '200px' }
    );

    grid.querySelectorAll('img[data-src]').forEach(img => {
      thumbnailObserver.observe(img);
    });
  }

  async function renderFolderPage() {
    const sequence = ++renderSequence;
    renderLoadingState();

    const url = `${MUSIC_API}?folder=${encodeURIComponent(
      currentFolder
    )}&sort=${encodeURIComponent(sortMode)}&page=${page}&pageSize=${encodeURIComponent(
      MUSIC_PAGE_SIZE
    )}`;

    const refreshPromise = fetchJsonAndUpdateCache(url).then(
      data => ({ data, error: null }),
      error => ({ data: null, error })
    );
    const cachedData = await getCachedJson(url);
    if (sequence !== renderSequence) return;

    const cachedSnapshot = cachedData ? JSON.stringify(cachedData) : null;
    if (cachedData) {
      renderMusicData(cachedData, '已显示上次加载的内容，正在检查更新…');
    }

    try {
      const refreshResult = await refreshPromise;
      if (refreshResult.error) throw refreshResult.error;

      const freshData = refreshResult.data;
      if (sequence !== renderSequence) return;

      if (!cachedData || JSON.stringify(freshData) !== cachedSnapshot) {
        renderMusicData(freshData);
      } else {
        clearMusicStatus();
      }
    } catch (e) {
      if (sequence !== renderSequence) return;

      console.warn('[music-index] Failed to refresh music library:', e);
      if (!cachedData) app.replaceChildren();
      const message = cachedData ? '暂时无法更新，当前显示上次加载的内容。' : '诗歌加载失败。';
      const status = setMusicStatus(message, 'warning');
      if (!cachedData) status.setAttribute('role', 'alert');
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.className = 'music-retry';
      retry.textContent = '重试';
      retry.addEventListener('click', renderFolderPage, { once: true });
      status.append(' ', retry);
    }
  }

  // Main
  app.innerHTML = renderSkeleton();

  if (currentVideo) {
    renderVideoPage();
    return;
  }

  const parentLink = document.querySelector('.music-back');
  if (currentFolder && parentLink) {
    document.getElementById('music-folder').textContent = currentFolder.split('/').filter(Boolean).pop();
    const parent = currentFolder.split('/').filter(Boolean).slice(0, -1).join('/');
    parentLink.href = parent ? `/music/?folder=${encodeURIComponent(parent + '/')}` : '/music/';
    parentLink.hidden = false;
  }

  const sortButtons = document.querySelectorAll('.music-filters [data-music-sort]');

  function updateSortButtons() {
    sortButtons.forEach(button => {
      button.setAttribute('aria-pressed', String(button.dataset.musicSort === sortMode));
    });
  }

  updateSortButtons();
  sortButtons.forEach(button => {
    button.addEventListener('click', () => {
      const nextSort = button.dataset.musicSort;
      if (nextSort === sortMode) return;
      sortMode = nextSort;
      page = 1;
      updateSortButtons();

      const url = new URL(location.href);
      url.searchParams.set('sort', sortMode);
      url.searchParams.set('page', String(page));
      history.replaceState({}, '', url);

      renderFolderPage();
    });
  });

  await renderFolderPage();
})();
