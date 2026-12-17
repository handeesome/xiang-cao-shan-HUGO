const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const source = fs.readFileSync('assets/reading-progress.js', 'utf8');
const KEY = 'xiangcaoshan.reading.v1';
const PATH = '/books/book/chapter/';
const BOOK = '/books/book/';
const OTHER_BOOK = '/books/other-book/';
const RESUME = '#xiangcaoshan-resume';
const audioKey = (name, version = '1') => JSON.stringify(['book', name, version]);
const record = entry => ({ version: 2, lastBook: BOOK, books: { [BOOK]: { path: PATH, scrollY: 250, width: 390, ...entry } } });

function harness(options = {}) {
  const frames = [], timers = new Map();
  let nextTimer = 1, replaced;
  const storage = options.storage ?? new Map([[KEY, typeof options.saved === 'string' ? options.saved : JSON.stringify(options.saved ?? null)]]);
  const window = new EventTarget();
  window.scrollY = options.y ?? 0;
  window.scrollTo = ({ top }) => { window.scrollY = top; };
  window.history = { replaceState: (_state, _title, path) => { replaced = path; } };
  class Element extends EventTarget {
    constructor(text = '', top = 0, height = 100, id = '') {
      super(); Object.assign(this, { textContent: text, top, height, id, dataset: {}, children: [] });
      const classes = new Set();
      this.classList = { contains: x => classes.has(x), add: x => classes.add(x), remove: x => classes.delete(x) };
    }
    getBoundingClientRect() { return { top: this.top - window.scrollY, bottom: this.top - window.scrollY + this.height, height: this.height }; }
    setAttribute() {}
    toggleAttribute(name, enabled) { if (enabled) this[name] = true; else delete this[name]; }
    removeAttribute(name) { delete this[name]; }
    append(...children) { this.children.push(...children); }
    remove() { this.removed = true; }
  }
  const blocks = options.blocks ?? [new Element('Chapter', 0, 40, 'chapter'), new Element('A paragraph', 100, 400)];
  const audios = (options.audioNames ?? []).map(name => {
    const audio = new Element('', 0, 54);
    Object.assign(audio, { currentTime: 0, readyState: 0, duration: NaN, paused: true, ended: false, loadCalls: 0, playCalls: 0 });
    audio.querySelector = () => ({ src: `https://site.test/.netlify/functions/audio?book=book&src=${name}&v=1` });
    audio.load = () => { audio.loadCalls++; };
    audio.pause = () => { audio.paused = true; audio.dispatchEvent(new Event('pause')); };
    audio.play = () => { audio.playCalls++; audio.paused = false; audio.dispatchEvent(new Event('play')); };
    return audio;
  });
  const article = new Element();
  article.querySelectorAll = selector => selector === 'audio' ? audios : blocks;
  const links = [Object.assign(new Element(), { href: 'https://site.test/' })];
  const chapters = (options.chapters ?? []).map(href => Object.assign(new Element(), { href }));
  const covers = (options.covers ?? []).map(href => Object.assign(new Element(), {
    href: new URL(href, options.url ?? 'https://site.test/').href, getAttribute: () => href,
  }));
  const lastBook = new Element(), lastChapter = new Element();
  const desk = new Element();
  desk.querySelector = selector => selector === '[data-last-book]' ? lastBook : lastChapter;
  const resume = Object.assign(new Element(), { hidden: true });
  const document = new EventTarget();
  document.currentScript = { dataset: { homePath: options.homePath ?? '/', isHome: String(Boolean(options.home)) } };
  document.referrer = options.referrer ?? '';
  document.body = new Element(); document.body.dataset.readingPath = options.home ? undefined : (options.readingPath ?? PATH);
  document.querySelector = selector => ({
    '[data-resume-reading]': resume, '[data-reading-bookmark]': desk,
    '.chapter-player-book': new Element('渴慕神'), '.chapter-player-title': new Element('第一章 紧紧地跟随')
  }[selector] || article);
  document.querySelectorAll = selector => {
    if (selector === '[data-resume-book]') return covers;
    if (selector === '[data-directory] li > a:first-child') return chapters;
    return links;
  };
  document.createElement = () => new Element();
  document.hidden = false;
  const url = new URL(options.url ?? (options.home ? 'https://site.test/' : `https://site.test${PATH}${options.resume ? RESUME : ''}`));
  const location = { origin: url.origin, href: url.href };
  const context = { document, window, location, URL, Event, innerWidth: options.width ?? 390,
    performance: { getEntriesByType: () => [{ type: options.navigation ?? 'navigate' }] },
    localStorage: { getItem: key => { if (options.blockStorage) throw Error('blocked'); return storage.get(key); }, setItem: (key, value) => { if (options.blockStorage) throw Error('blocked'); storage.set(key, value); } },
    requestAnimationFrame: fn => frames.push(fn),
    setTimeout: (fn, delay) => { const id = nextTimer++; timers.set(id, { fn, delay }); return id; },
    clearTimeout: id => timers.delete(id), console };
  vm.runInNewContext(source, context);
  document.dispatchEvent(new Event('DOMContentLoaded'));
  while (frames.length) frames.shift()();
  const flush = () => { for (const [id, timer] of [...timers]) if (timer.delay === 400) { timers.delete(id); timer.fn(); } };
  return { window, document, blocks, audios, links, covers, chapters, resume, desk, lastBook, lastChapter, flush, replaced, state: () => JSON.parse(storage.get(KEY)), notice: () => document.body.children.find(el => el.className === 'reading-resume-notice') };
}

test('saves one paragraph anchor per book and replaces it on chapter navigation', () => {
  const storage = new Map();
  const first = harness({ storage, y: 250 });
  assert.equal(first.state().lastBook, BOOK);
  assert.equal(first.state().books[BOOK].anchor.text, 'A paragraph');
  const nextPath = BOOK + 'next/';
  const next = harness({ storage, url: `https://site.test${nextPath}`, readingPath: nextPath });
  assert.equal(next.window.scrollY, 0);
  assert.equal(next.state().books[BOOK].path, nextPath);
  next.window.scrollY = 250;
  next.window.dispatchEvent(new Event('pagehide'));
  const previous = harness({ storage });
  assert.equal(previous.window.scrollY, 0);
  assert.equal(previous.notice(), undefined);
  assert.deepEqual(Object.keys(previous.state().books), [BOOK]);
  assert.equal(previous.state().books[BOOK].path, PATH);
  assert.equal(previous.state().books[BOOK].scrollY, 0);
});
test('migrates the last visible position and one latest position for each other book', () => {
  const otherPath = OTHER_BOOK + 'latest/';
  const visiblePath = BOOK + 'visible/';
  const stored = {
    version: 1,
    lastPath: visiblePath,
    pages: {
      [PATH]: { scrollY: 400, updatedAt: 4 },
      [visiblePath]: { scrollY: 200, updatedAt: 3 },
      [OTHER_BOOK + 'old/']: { scrollY: 300, updatedAt: 1 },
      [otherPath]: { scrollY: 600, updatedAt: 2 },
    },
  };
  const h = harness({ home: true, saved: stored });
  assert.equal(h.resume.href, visiblePath + RESUME);
  assert.deepEqual(h.state().books, {
    [BOOK]: { path: visiblePath, scrollY: 200, updatedAt: 3 },
    [OTHER_BOOK]: { path: otherPath, scrollY: 600, updatedAt: 2 },
  });
});
test('restores the same paragraph after preceding content moves', () => {
  const h = harness({ resume: true, saved: record({ anchor: { index: 1, text: 'A paragraph', top: -150, height: 400 } }) });
  assert.equal(h.window.scrollY, 250);
  assert.equal(h.replaced, PATH);
  h.blocks[1].top = 600;
  h.window.dispatchEvent(new Event('load'));
  assert.equal(h.window.scrollY, 750);
});
test('preserves progress through a paragraph when the viewport changes', () => {
  const h = harness({ resume: true, width: 320, saved: record({ anchor: { index: 1, text: 'A paragraph', top: -150, height: 200 } }) });
  assert.equal(h.window.scrollY, 400);
});
test('honors chapter fragments and native back navigation', () => {
  for (const options of [{ url: `https://site.test${PATH}#chapter` }, { resume: true, navigation: 'back_forward' }]) {
    const h = harness({ ...options, y: 120, saved: record({}) });
    assert.equal(h.window.scrollY, 120);
    assert.equal(h.notice(), undefined);
  }
});
test('shows the latest chapter as a link when the homepage opens', () => {
  const h = harness({ home: true, saved: record({}) });
  assert.equal(h.replaced, undefined);
  assert.equal(h.resume.hidden, false);
  assert.equal(h.resume.href, PATH + RESUME);
});

test('homepage HTML served at a book or shelf URL never redirects to another book', () => {
  for (const path of ['/books/', '/books/other-book/', '/children/other-book/']) {
    const h = harness({ home: true, url: `https://site.test${path}`, saved: record({}) });
    assert.equal(h.replaced, undefined);
    assert.equal(h.resume.hidden, true);
    assert.equal(h.notice(), undefined);
    assert.equal(h.state().lastBook, BOOK);
  }
});

test('returning to or reloading the homepage preserves the homepage', () => {
  for (const options of [
    { referrer: `https://site.test${PATH}` },
    { referrer: 'https://site.test/books/' },
    { navigation: 'back_forward' },
    { navigation: 'reload' },
  ]) {
    const h = harness({ ...options, home: true, saved: record({}) });
    assert.equal(h.replaced, undefined);
    assert.equal(h.resume.href, PATH + RESUME);
  }
});

test('a fresh homepage opening supports a subdirectory deployment', () => {
  const path = '/library/books/book/chapter/';
  const saved = { version: 1, lastPath: path, pages: { [path]: { scrollY: 250 } } };
  assert.equal(harness({ home: true, homePath: '/library/', url: 'https://site.test/library/', saved }).resume.href, path + RESUME);
});

test('each cover resumes that book or keeps its original link if unread', () => {
  const path = OTHER_BOOK + 'chapter/';
  const saved = record({});
  saved.books[OTHER_BOOK] = { path, scrollY: 640 };
  const h = harness({ home: true, covers: [BOOK, OTHER_BOOK, '/books/unread/'], saved });
  assert.deepEqual(h.covers.map(link => link.href), [PATH + RESUME, path + RESUME, '/books/unread/']);
});

test('opening another book resumes only from an explicit link and preserves the previous book', () => {
  const path = OTHER_BOOK + 'chapter/';
  for (const previousPosition of [undefined, 640]) {
    const saved = record({});
    if (previousPosition !== undefined) saved.books[OTHER_BOOK] = { path, scrollY: previousPosition };
    const h = harness({ url: `https://site.test${path}${previousPosition === undefined ? '' : RESUME}`, readingPath: path, saved });
    assert.equal(h.replaced, previousPosition === undefined ? undefined : path);
    assert.equal(h.window.scrollY, previousPosition ?? 0);
    assert.equal(Boolean(h.notice()), previousPosition !== undefined);
    assert.equal(h.state().lastBook, OTHER_BOOK);
    assert.equal(h.state().books[BOOK].scrollY, 250);
  }
});

test('mismatched reading HTML does not restore or overwrite another page', () => {
  const saved = record({});
  const h = harness({ url: 'https://site.test/books/other-book/', saved });
  assert.equal(h.window.scrollY, 0);
  assert.equal(h.notice(), undefined);
  h.window.dispatchEvent(new Event('pagehide'));
  assert.deepEqual(h.state(), saved);
});
test('explicit homepage links and queries stay on the homepage', () => {
  const h = harness();
  assert.equal(h.links[0].href, 'https://site.test/');
  assert.equal(harness({ home: true, url: 'https://site.test/?home=1', saved: record({}) }).resume.href, PATH + RESUME);
});
test('does not offer a resume link for external, script, or non-reading URLs', () => {
  for (const path of ['https://evil.test/books/book/', 'javascript:alert(1)', '/music/', '/books/../', '/books/chapter/?other=1']) {
    const h = harness({ home: true, saved: { version: 1, lastPath: path, pages: { [path]: { scrollY: 10 } } } });
    assert.equal(h.resume.hidden, true);
    assert.equal(h.resume.href, undefined);
  }
});
test('malformed records and unavailable storage do not break reading', () => {
  assert.doesNotThrow(() => harness({ saved: '{bad json' }));
  assert.doesNotThrow(() => harness({ blockStorage: true }));
});
test('restores the selected audio after metadata arrives, without playing it', () => {
  const h = harness({ resume: true, saved: record({ audio: { key: audioKey('two.mp3'), time: 24 } }), audioNames: ['one.mp3', 'two.mp3'] });
  h.audios[0].dispatchEvent(new Event('timeupdate'));
  const audio = h.audios[1];
  audio.duration = 60; audio.readyState = 1;
  audio.dispatchEvent(new Event('loadedmetadata'));
  assert.equal(audio.currentTime, 24);
  assert.equal(audio.paused, true);
  assert.equal(audio.playCalls, 0);
  assert.equal(audio.loadCalls, 1);
});
test('ordinary chapter links ignore even a saved position for that chapter', () => {
  const saved = record({ audio: { key: audioKey('one.mp3'), time: 24 } });
  const h = harness({ saved, audioNames: ['one.mp3'] });
  assert.equal(h.window.scrollY, 0);
  assert.equal(h.notice(), undefined);
  assert.equal(h.audios[0].loadCalls, 0);
});
test('clamps audio progress when a recording becomes shorter and ignores old versions', () => {
  const h = harness({ resume: true, saved: record({ audio: { key: audioKey('one.mp3'), time: 240 } }), audioNames: ['one.mp3'] });
  h.audios[0].duration = 20;
  h.audios[0].readyState = 1;
  h.audios[0].dispatchEvent(new Event('loadedmetadata'));
  assert.equal(h.audios[0].currentTime, 19.75);
  const old = harness({ resume: true, saved: record({ audio: { key: audioKey('one.mp3', 'old'), time: 10 } }), audioNames: ['one.mp3'] });
  assert.equal(old.audios[0].loadCalls, 0);
});
test('pausing the previous clip does not replace the currently playing clip', () => {
  const h = harness({ audioNames: ['one.mp3', 'two.mp3'] });
  h.audios.forEach(audio => { audio.readyState = 1; });
  h.audios[0].currentTime = 24;
  h.audios[1].play();
  h.audios[0].pause(); h.flush();
  assert.equal(h.state().books[BOOK].audio.key, audioKey('two.mp3'));
});
test('user input stops delayed scroll correction', () => {
  const h = harness({ resume: true, saved: record({}) });
  h.document.dispatchEvent(new Event('touchstart'));
  h.window.scrollY = 700;
  h.window.dispatchEvent(new Event('load'));
  assert.equal(h.window.scrollY, 700);
});
test('waits for usable metadata and ignores loading resets', () => {
  const h = harness({ resume: true, saved: record({ audio: { key: audioKey('one.mp3'), time: 24 } }), audioNames: ['one.mp3'] });
  const audio = h.audios[0];
  audio.duration = 60;
  audio.dispatchEvent(new Event('durationchange'));
  audio.dispatchEvent(new Event('timeupdate'));
  assert.equal(audio.currentTime, 0);
  audio.readyState = 1;
  audio.dispatchEvent(new Event('loadedmetadata'));
  assert.equal(audio.currentTime, 24);
});
test('restart clears reading and audio progress, including pending metadata seeks', () => {
  const h = harness({ resume: true, saved: record({ audio: { key: audioKey('one.mp3'), time: 24 } }), audioNames: ['one.mp3'] });
  h.notice().children[1].dispatchEvent(new Event('click'));
  h.audios[0].duration = 60; h.audios[0].dispatchEvent(new Event('loadedmetadata'));
  assert.equal(h.window.scrollY, 0);
  assert.equal(h.audios[0].currentTime, 0);
  assert.equal(h.state().books[BOOK].audio, null);
});
test('opening the navigation drawer does not overwrite the reading position', () => {
  const h = harness({ y: 250 });
  h.document.body.classList.add('book-menu-open');
  h.window.scrollY = 0;
  h.window.dispatchEvent(new Event('pagehide'));
  assert.equal(h.state().books[BOOK].scrollY, 250);
});
test('a hidden chapter cannot replace the current chapter in another tab', () => {
  const storage = new Map();
  const old = harness({ storage, y: 250 });
  const path = BOOK + 'current/';
  const current = harness({ storage, readingPath: path, url: `https://site.test${path}`, y: 100 });
  old.document.hidden = true;
  old.window.dispatchEvent(new Event('pagehide'));
  assert.equal(current.state().books[BOOK].path, path);
  assert.equal(current.state().books[BOOK].scrollY, 100);
});
test('the landscape shows the last book and chapter, with a verse for a new visitor', () => {
  const storage = new Map();
  assert.equal(harness({ home: true, storage }).desk.hidden, true);
  harness({ storage });
  const home = harness({ home: true, storage });
  assert.equal(home.desk.hidden, false);
  assert.equal(home.lastBook.textContent, '渴慕神');
  assert.equal(home.lastChapter.textContent, '第一章 紧紧地跟随');
  assert.equal(home.resume.href, PATH + RESUME);
});
test('old bookmarks use decoded path labels without requiring a migration', () => {
  const h = harness({ home: true, saved: record({ path: BOOK + '01_第一章-起初/' }) });
  assert.equal(h.lastBook.textContent, 'book');
  assert.equal(h.lastChapter.textContent, '第一章 起初');
});
test('a directory marks only the last chapter and leaves its regular links intact', () => {
  const next = BOOK + 'next/';
  const storage = new Map([[KEY, JSON.stringify(record())]]);
  const h = harness({ storage, readingPath: '', chapters: [PATH, next, OTHER_BOOK, 'https://elsewhere.test' + PATH] });
  const marked = () => h.chapters.filter(link => link['data-last-read']).map(link => link.href);
  assert.deepEqual(marked(), [PATH]);
  storage.set(KEY, JSON.stringify(record({ path: next })));
  h.window.dispatchEvent(Object.assign(new Event('storage'), { key: KEY }));
  assert.deepEqual(marked(), [next]);
  storage.clear();
  h.window.dispatchEvent(Object.assign(new Event('storage'), { key: null }));
  assert.deepEqual(marked(), []);
});
