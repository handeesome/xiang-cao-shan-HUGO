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
  const gridImageSizes = new Map(Array.from(shelf.querySelectorAll('img[sizes]'), image => [image, image.sizes]));
  let mode = 'default';
  let selectedAuthor = 'all';
  let listView = false;

  const zhCompare = (a, b) =>
    (a || '').localeCompare(b || '', 'zh');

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

    // Note: book cards are DOM nodes already in the document; we reorder/move them.
    shelf.innerHTML = '';

    let list = [...books];
    if (selectedAuthor !== 'all') {
      list = list.filter(b => b.dataset.author === selectedAuthor);
    }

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
    const options = dialog.querySelector('.book-shelf-dialog-options');
    trigger.addEventListener('click', () => dialog.showModal());
    dialog.addEventListener('close', () => trigger.focus({ preventScroll: true }));
    options.addEventListener('click', event => {
      const option = event.target.closest('button[data-value]');
      if (!option) return;
      update(option.dataset.value);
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

