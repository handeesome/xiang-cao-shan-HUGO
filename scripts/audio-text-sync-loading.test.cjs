const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');

const script = readFileSync(join(__dirname, '../static/js/audio-text-sync.js'), 'utf8');
const flush = () => new Promise(resolve => setImmediate(resolve));

function page(count = 4, fetchData) {
  const requests = [];
  const warnings = [];
  const scrolls = [];
  let scans = 0;
  const paragraphs = Array.from({ length: count }, (_, index) => {
    const element = { index, tagName: 'P', textContent: `正文第${index + 1}段`, active: false,
      getBoundingClientRect: () => ({ top: 300 + index * 100 }) };
    element.classList = {
      add: () => element.active = true,
      remove: () => element.active = false,
    };
    return element;
  });
  const article = { querySelectorAll: () => { scans++; return paragraphs; } };
  paragraphs.forEach((paragraph) => { paragraph.closest = (selector) => selector === '.book-article' ? article : null; });
  const audios = paragraphs.map((_, index) => {
    const events = new Map();
    return {
      dataset: { syncSrc: `/sync-${index}.json` },
      currentTime: 0,
      paused: true,
      closest: () => article,
      compareDocumentPosition: (paragraph) => paragraph.index >= index ? 4 : 2,
      addEventListener(name, fn) {
        if (!events.has(name)) events.set(name, []);
        events.get(name).push(fn);
      },
      emit(name) {
        if (name === 'play') this.paused = false;
        if (name === 'ended') this.paused = true;
        for (const fn of events.get(name) || []) fn();
      },
    };
  });
  const response = index => ({
    ok: true,
    json: async () => ({ cues: [{
      start: 1, end: 10, kind: 'paragraph',
      targetIndex: index, targetText: paragraphs[index].textContent,
    }] }),
  });
  const documentEvents = new Map();
  vm.runInNewContext(script, {
    Node: { DOCUMENT_POSITION_FOLLOWING: 4 },
    window: { scrollY: 50, scrollTo: ({ top }) => scrolls.push(top) },
    document: {
      addEventListener: (event, fn) => documentEvents.set(event, fn),
      querySelectorAll: () => audios,
      querySelector: () => ({ getBoundingClientRect: () => ({ bottom: 64 }) }),
    },
    fetch(url) {
      const index = Number(url.match(/sync-(\d+)/)[1]);
      requests.push(index);
      return fetchData ? fetchData(index, response) : Promise.resolve(response(index));
    },
    console: { warn: (...args) => warnings.push(args) },
  });
  documentEvents.get('DOMContentLoaded')();
  const chapterProgress = (audio, time, type = 'position', revealPassage) => {
    documentEvents.get('chapter-audio-progress')?.({ detail: { audio, time, type, revealPassage } });
  };
  const locate = (passage, signal = new AbortController().signal) => {
    const detail = { passage, signal };
    documentEvents.get('chapter-audio-locate')({ detail });
    return detail.result;
  };
  return { audios, paragraphs, requests, warnings, scrolls, chapterProgress, locate, get scans() { return scans; } };
}

test('an explicitly revealed seek scrolls under the header once and playback updates do not scroll', async () => {
  const p = page(3);
  p.chapterProgress(p.audios[1], 5, 'position', true);
  await flush();
  assert.equal(p.paragraphs[1].active, true);
  assert.deepEqual(p.scrolls, [370]);
  p.chapterProgress(p.audios[1], 6);
  p.chapterProgress(p.audios[2], 2);
  await flush();
  assert.deepEqual(p.scrolls, [370]);
  assert.equal(p.paragraphs[2].active, true);
});

test('a delayed cue lookup cannot scroll back after the reader seeks again', async () => {
  let resolve;
  const p = page(3, (index, response) => index === 1 ? new Promise(done => {
    resolve = () => done(response(index));
  }) : Promise.resolve(response(index)));
  p.chapterProgress(p.audios[1], 5, 'position', true);
  p.chapterProgress(p.audios[2], 5, 'position', true);
  await flush();
  resolve();
  await flush();
  assert.deepEqual(p.scrolls, [470]);
  assert.equal(p.paragraphs[2].active, true);
});

test('a seek into silence or to the end reveals a nearby synced paragraph without highlighting silence', async () => {
  const p = page(1);
  p.chapterProgress(p.audios[0], 0, 'position', true);
  await flush();
  p.chapterProgress(p.audios[0], 12, 'complete', true);
  await flush();
  assert.deepEqual(p.scrolls, [270, 270]);
  assert.equal(p.paragraphs[0].active, false);
});

test('locating a later passage loads its recording and returns its local start', async () => {
  const p = page(5);
  const point = await p.locate(p.paragraphs[3]);
  assert.equal(point.audio, p.audios[3]);
  assert.equal(point.time, 1);
  assert.deepEqual(p.requests, [0, 3]);
  assert.equal(p.paragraphs.some(el => el.active), false);
});

test('a cancelled passage lookup cannot return a late playback point', async () => {
  let resolve;
  const p = page(3, (index, response) => index === 2 ? new Promise(done => {
    resolve = () => done(response(index));
  }) : Promise.resolve(response(index)));
  const cancel = new AbortController();
  const result = p.locate(p.paragraphs[2], cancel.signal);
  cancel.abort();
  resolve();
  assert.equal(await result, null);
  assert.deepEqual(p.requests, [0, 2]);
});

test('the chapter player uses the current recording time and clears an unsynced recording', async () => {
  const p = page(3);
  p.chapterProgress(p.audios[0], 5);
  await flush();
  assert.equal(p.paragraphs[0].active, true);
  p.chapterProgress(p.audios[1], 4);
  await flush();
  assert.deepEqual(p.paragraphs.map(el => el.active), [false, true, false]);
  assert.equal(p.audios[1].currentTime, 0);
  p.chapterProgress({}, 5);
  assert.deepEqual(p.paragraphs.map(el => el.active), [false, false, false]);
});

test('31-segment page initially loads one sync file and scans its article once', async () => {
  const p = page(31);
  await flush();
  assert.deepEqual(p.requests, [0]);
  assert.equal(p.scans, 1);
});

test('playing prepares only the next segment without highlighting it', async () => {
  const p = page();
  await flush();
  p.audios[0].currentTime = 5;
  p.audios[0].emit('play');
  await flush();
  assert.deepEqual(p.requests, [0, 1]);
  assert.equal(p.scans, 1);
  assert.deepEqual(p.paragraphs.map(el => el.active), [true, false, false, false]);
});

test('pointer, focus and play reuse an in-flight request', async () => {
  const pending = new Map();
  const p = page(4, (index, response) => new Promise(resolve => {
    pending.set(index, () => resolve(response(index)));
  }));
  p.audios[2].emit('pointerdown');
  p.audios[2].emit('focus');
  p.audios[2].currentTime = 5;
  p.audios[2].emit('play');
  p.audios[2].emit('seeking');
  assert.deepEqual(p.requests, [0, 2, 3]);
  pending.get(2)();
  await flush();
  assert.equal(p.paragraphs[2].active, true);
  assert.equal(p.scans, 1);
});

test('restoring a paused later segment loads it and highlights its saved time', async () => {
  const p = page();
  await flush();
  p.audios[2].currentTime = 5;
  p.audios[2].emit('seeking');
  p.audios[2].emit('seeked');
  await flush();
  assert.deepEqual(p.requests, [0, 2]);
  assert.equal(p.audios[2].paused, true);
  assert.equal(p.paragraphs[2].active, true);
  p.audios[2].currentTime = .5;
  p.audios[2].emit('timeupdate');
  assert.equal(p.paragraphs[2].active, false);
});

test('late responses cannot reactivate an earlier segment after a switch', async () => {
  const pending = new Map();
  const p = page(4, (index, response) => new Promise(resolve => {
    pending.set(index, () => resolve(response(index)));
  }));
  p.audios[0].currentTime = 5;
  p.audios[0].emit('play');
  p.audios[2].currentTime = 5;
  p.audios[2].emit('play');
  pending.get(2)();
  await flush();
  pending.get(0)();
  pending.get(1)();
  pending.get(3)();
  await flush();
  assert.deepEqual(p.paragraphs.map(el => el.active), [false, false, true, false]);
  assert.equal(p.scans, 1);
});

test('switching clears the old highlight and ignores its later time updates', async () => {
  const p = page();
  await flush();
  p.audios[0].currentTime = 5;
  p.audios[0].emit('play');
  await flush();
  p.audios[1].currentTime = 5;
  p.audios[1].emit('play');
  p.audios[0].emit('timeupdate');
  await flush();
  assert.deepEqual(p.paragraphs.map(el => el.active), [false, true, false, false]);
});

for (const event of ['ended', 'emptied']) {
  test(`${event} prevents pending data from adding a stale highlight`, async () => {
    let resolve;
    const p = page(1, (index, response) => new Promise(done => {
      resolve = () => done(response(index));
    }));
    p.audios[0].currentTime = 5;
    p.audios[0].emit('play');
    p.audios[0].emit(event);
    resolve();
    await flush();
    assert.equal(p.paragraphs[0].active, false);
  });
}

test('a failed sync request can be retried without blocking audio playback', async () => {
  let attempt = 0;
  const p = page(1, (index, response) => Promise.resolve(
    ++attempt === 1 ? { ok: false, status: 503 } : response(index)
  ));
  await flush();
  assert.equal(p.warnings.length, 1);
  p.audios[0].currentTime = 5;
  p.audios[0].emit('play');
  await flush();
  assert.equal(p.audios[0].paused, false);
  assert.deepEqual(p.requests, [0, 0]);
  assert.equal(p.paragraphs[0].active, true);
});

test('pages without synchronized audio do no loading or paragraph work', async () => {
  const p = page(0);
  await flush();
  assert.deepEqual(p.requests, []);
  assert.equal(p.scans, 0);
});
