(function () {
  'use strict';

  const shelf = document.querySelector('.book-shelf');
  if (!shelf) return;

  const books = [...shelf.querySelectorAll('.book-cover')];
  const controls = document.querySelector('.book-shelf-controls');
  const sortDialog = document.getElementById('book-sort-dialog');
  const authorDialog = document.getElementById('book-author-dialog');
  const activeAuthor = document.querySelector('[data-shelf-active-author]');
  if (!controls || !sortDialog?.showModal || !authorDialog || !activeAuthor) return;

  const settingsKey = 'xiangcaoshan.bookshelf.v1';
  const sortModes = new Set(Array.from(sortDialog.querySelectorAll('button[data-value]'), option => option.dataset.value));
  const sortTrigger = controls.querySelector('[aria-controls="book-sort-dialog"]');
  const authorTrigger = controls.querySelector('[aria-controls="book-author-dialog"]');
  const listToggle = controls.querySelector('[data-shelf-list]');
  const searchTrigger = controls.querySelector('[aria-controls="book-shelf-search"]');
  const searchPanel = document.getElementById('book-shelf-search');
  const searchInput = document.getElementById('book-shelf-query');
  const searchStatus = document.querySelector('[data-shelf-search-status]');
  const gridImageSizes = new Map(Array.from(shelf.querySelectorAll('img[sizes]'), image => [image, image.sizes]));
  let mode = 'default';
  let selectedAuthor = 'all';
  let listView = false;
  let query = '';

  const zhCompare = (a, b) =>
    (a || '').localeCompare(b || '', 'zh');
  const searchText = value => (value || '').normalize('NFKC').toLowerCase();

  // Use the current shelf to build and validate the available author filters.
  const authorOptions = authorDialog.querySelector('.book-shelf-dialog-options');
  const authors = [...new Set(books.map(b => b.dataset.author).filter(Boolean))].sort(zhCompare);
  authors.forEach(author => {
    const option = document.createElement('button');
    option.type = 'button';
    option.dataset.value = author;
    option.textContent = author;
    option.setAttribute('aria-pressed', 'false');
    authorOptions.appendChild(option);
  });

  function selectOption(dialog, value) {
    dialog.querySelectorAll('button[data-value]').forEach(option => {
      option.setAttribute('aria-pressed', String(option.dataset.value === value));
    });
  }

  function render() {
    selectOption(sortDialog, mode);
    selectOption(authorDialog, selectedAuthor);
    sortTrigger.classList.toggle('is-active', mode !== 'default');
    authorTrigger.classList.toggle('is-active', selectedAuthor !== 'all');
    activeAuthor.textContent = selectedAuthor === 'all' ? '' : `作者：${selectedAuthor}`;

    const list = books.filter(({ dataset: { author, title } }) =>
      (selectedAuthor === 'all' || author === selectedAuthor) &&
      (!query || searchText(title).includes(query) || searchText(author).includes(query))
    );
    if (searchStatus) {
      searchStatus.textContent = query
        ? (list.length ? `找到 ${list.length} 本书` : '没有找到符合条件的书。试试其他关键词。')
        : '';
    }

    // Move the existing book cards so their resume links are preserved.
    shelf.replaceChildren();

    // -------------------------
    // DEFAULT ORDER
    // -------------------------
    if (mode === 'default') {
      list.forEach(b => shelf.appendChild(b));
      return;
    }

    // -------------------------
    // TITLE ORDER
    // -------------------------
    if (mode === 'title') {
      list.sort((a, b) => zhCompare(a.dataset.title, b.dataset.title));
      list.forEach(b => shelf.appendChild(b));
      return;
    }

    // -------------------------
    // AUTHOR + TITLE ORDER (NO GROUP HEADERS)
    // -------------------------
    if (mode === 'authorTitle') {
      list.sort((a, b) => {
        const authorCmp = zhCompare(a.dataset.author, b.dataset.author);
        if (authorCmp !== 0) return authorCmp;
        return zhCompare(a.dataset.title, b.dataset.title);
      });
      list.forEach(b => shelf.appendChild(b));
      return;
    }

    // -------------------------
    // AUTHOR GROUP VIEW
    // -------------------------
    const groups = {};
    list.forEach(b => {
      const author = b.dataset.author;
      if (!groups[author]) groups[author] = [];
      groups[author].push(b);
    });

    const authorsSorted = Object.keys(groups).sort(zhCompare);
    const showHeaders = authorsSorted.length > 1; // avoid redundant headers when filtered.

    authorsSorted.forEach(author => {
      if (showHeaders) {
        const header = document.createElement('div');
        header.className = 'book-author-group';
        header.textContent = author;
        shelf.appendChild(header);
      }

      groups[author].sort((a, b) =>
        zhCompare(a.dataset.title, b.dataset.title)
      );
      groups[author].forEach(b => shelf.appendChild(b));
    });
  }

  function bindDialog(dialog, update) {
    const trigger = controls.querySelector(`[aria-controls="${dialog.id}"]`);
    let pressedBackdrop = false;

    function isBackdrop(event) {
      if (event.target !== dialog) return false;
      const { left, right, top, bottom } = dialog.getBoundingClientRect();
      return event.clientX < left || event.clientX >= right ||
        event.clientY < top || event.clientY >= bottom;
    }

    trigger.addEventListener('click', () => dialog.showModal());
    dialog.addEventListener('close', () => {
      pressedBackdrop = false;
      trigger.focus({ preventScroll: true });
    });
    // Browsers without the closedby attribute retarget backdrop taps to the dialog.
    dialog.addEventListener('pointerdown', event => {
      pressedBackdrop = event.isPrimary && event.button === 0 && isBackdrop(event);
    });
    dialog.addEventListener('pointercancel', () => { pressedBackdrop = false; });
    dialog.addEventListener('click', event => {
      const clickedBackdrop = pressedBackdrop && isBackdrop(event);
      pressedBackdrop = false;
      if (clickedBackdrop && dialog.open) {
        dialog.close();
        return;
      }

      const button = event.target.closest('button[data-value], button[data-shelf-reset]');
      if (!button) return;
      update(button.dataset.value ?? button.dataset.shelfReset);
      render();
      saveSettings();
      dialog.close();
    });
  }

  function setListView(enabled) {
    listView = enabled;
    shelf.classList.toggle('book-shelf--list', listView);
    listToggle.setAttribute('aria-pressed', String(listView));
    gridImageSizes.forEach((sizes, image) => { image.sizes = listView ? '44px' : sizes; });
  }

  function saveSettings() {
    try {
      localStorage.setItem(settingsKey, JSON.stringify({ mode, selectedAuthor, listView }));
    } catch {}
  }

  function restoreSettings() {
    let saved;
    try { saved = JSON.parse(localStorage.getItem(settingsKey)); } catch { return; }
    if (!saved) return;
    const nextMode = sortModes.has(saved.mode) ? saved.mode : 'default';
    const nextAuthor = authors.includes(saved.selectedAuthor) ? saved.selectedAuthor : 'all';
    if (mode !== nextMode || selectedAuthor !== nextAuthor) {
      mode = nextMode;
      selectedAuthor = nextAuthor;
      render();
    }
    const nextListView = saved.listView === true;
    if (listView !== nextListView) setListView(nextListView);
  }

  bindDialog(sortDialog, value => { mode = value; });
  bindDialog(authorDialog, value => { selectedAuthor = value; });
  if (searchTrigger && searchPanel && searchInput) {
    const closeSearch = () => {
      searchPanel.hidden = true;
      searchTrigger.setAttribute('aria-expanded', 'false');
      searchInput.value = '';
      query = '';
      render();
    };
    searchTrigger.addEventListener('click', () => {
      if (!searchPanel.hidden) {
        closeSearch();
        return;
      }
      searchPanel.hidden = false;
      searchTrigger.setAttribute('aria-expanded', 'true');
      searchInput.focus();
    });
    searchInput.addEventListener('input', () => {
      query = searchText(searchInput.value.trim());
      render();
    });
    searchInput.addEventListener('keydown', event => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      closeSearch();
      searchTrigger.focus({ preventScroll: true });
    });
  }
  listToggle.addEventListener('click', () => {
    setListView(!listView);
    saveSettings();
  });
  restoreSettings();
  window.addEventListener('pageshow', event => {
    if (event.persisted) restoreSettings();
  });
  controls.hidden = false;
})();

