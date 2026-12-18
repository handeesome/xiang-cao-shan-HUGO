(() => {
  "use strict";

  const KEY = "xiangcaoshan.reading.v1";
  const RESUME_HASH = "#xiangcaoshan-resume";
  const settings = document.currentScript.dataset;
  const home = new URL(settings.homePath, location.origin);
  const validPath = (value) => {
    if (typeof value !== "string") return null;
    try {
      const url = new URL(value, location.origin);
      if (url.origin !== location.origin || url.search || url.hash) return null;
      if (!["books/", "children/"].some((section) => url.pathname.startsWith(home.pathname + section))) return null;
      return url.pathname.replace(/%[a-f0-9]{2}/gi, (part) => part.toUpperCase());
    } catch {
      return null;
    }
  };
  const bookFor = (path) => {
    const relative = path?.slice(home.pathname.length);
    const book = relative?.match(/^(?:books|children)\/[^/]+/);
    return book ? home.pathname + book[0] + "/" : null;
  };
  const write = (data) => {
    try { localStorage.setItem(KEY, JSON.stringify(data)); } catch {}
  };
  const read = () => {
    const empty = { version: 2, books: {} };
    try {
      const raw = localStorage.getItem(KEY);
      if (raw?.length > 300000) return empty;
      const data = JSON.parse(raw);
      if (data?.version === 2 && data.books && typeof data.books === "object" && !Array.isArray(data.books)) return data;
      if (data?.version !== 1 || !data.pages || typeof data.pages !== "object" || Array.isArray(data.pages)) return empty;
      const lastPath = validPath(data.lastPath);
      for (const [key, entry] of Object.entries(data.pages)) {
        const path = validPath(key);
        const book = bookFor(path);
        if (!book || !Number.isFinite(entry?.scrollY)) continue;
        const previous = empty.books[book];
        if (!previous || (previous.path !== lastPath && (path === lastPath || (entry.updatedAt ?? 0) > (previous.updatedAt ?? 0)))) {
          empty.books[book] = { ...entry, path };
        }
      }
      const lastBook = bookFor(lastPath);
      if (empty.books[lastBook]) empty.lastBook = lastBook;
      write(empty);
    } catch {}
    return empty;
  };
  const bookmark = (data, book) => {
    if (typeof book !== "string") return null;
    const entry = data.books[book];
    const path = validPath(entry?.path);
    return bookFor(path) === book && Number.isFinite(entry?.scrollY) ? { ...entry, path } : null;
  };

  const current = new URL(location.href);
  const navigation = performance.getEntriesByType("navigation")[0]?.type;

  document.addEventListener("DOMContentLoaded", () => {
    const isHome = settings.isHome === "true";
    if (isHome && current.pathname !== home.pathname) return;
    const resume = isHome ? document.querySelector("[data-resume-reading]") : null;
    const covers = Array.from(document.querySelectorAll("[data-resume-book]"), (link) => ({
      link, href: link.getAttribute("href"), book: bookFor(validPath(link.href))
    }));
    if (resume || covers.length) {
      const updateLinks = () => {
        const data = read();
        for (const { link, href, book } of covers) {
          const entry = bookmark(data, book);
          link.href = entry ? entry.path + RESUME_HASH : href;
          const caption = link.querySelector?.(".caption");
          if (!caption) continue;
          caption.querySelector(".chapter-progress")?.remove();
          if (!entry) continue;
          const note = document.createElement("span");
          note.className = "chapter-progress";
          const label = document.createElement("span");
          label.textContent = "继续阅读";
          note.append(label);
          if (Number.isFinite(entry.percent)) {
            const line = document.createElement("progress");
            line.max = 100;
            line.value = entry.percent;
            line.title = "上次阅读章节 · " + entry.percent + "%";
            line.setAttribute("aria-label", line.title);
            note.append(line);
          }
          caption.append(note);
        }
        if (resume) {
          const entry = bookmark(data, data.lastBook);
          if (entry) resume.href = entry.path + RESUME_HASH;
          else resume.removeAttribute("href");
          resume.hidden = !entry;
          const desk = resume.closest?.("[data-reading-bookmark]");
          if (desk) {
            desk.hidden = !entry;
            if (!entry) return;
            // Older bookmarks only stored a path, so recover a readable label.
            const label = (part) => {
              try { return decodeURIComponent(part).replace(/^\d+[_-]+/, "").replace(/[-_]+/g, " "); }
              catch { return ""; }
            };
            const parts = entry.path.slice(home.pathname.length).split("/").filter(Boolean);
            const title = entry.bookTitle || label(parts[1]) || "最近阅读";
            const chapter = entry.chapterTitle || (parts.length > 2 ? label(parts.at(-1)) : "");
            desk.querySelector("[data-last-book]").textContent = title;
            desk.querySelector("[data-last-chapter]").textContent = chapter === title ? "" : chapter;
          }
        }
      };
      updateLinks();
      window.addEventListener("pageshow", (event) => { if (event.persisted) updateLinks(); });
      window.addEventListener("storage", (event) => { if (event.key === KEY || event.key === null) updateLinks(); });
    }
    if (isHome) return;

    const path = validPath(document.body.dataset.readingPath);
    const book = bookFor(path);
    const article = document.querySelector(".book-article");
    if (!book || path !== validPath(current.pathname) || !article) return;

    const requestedResume = current.hash === RESUME_HASH;
    if (requestedResume) window.history.replaceState(window.history.state, "", current.pathname + current.search);
    const entry = requestedResume && navigation !== "back_forward" ? bookmark(read(), book) : null;
    const saved = entry?.path === path ? entry : null;
    const audios = Array.from(article.querySelectorAll("audio"));
    // Floating audio controls move independently of the text and cannot be anchors.
    const blocks = Array.from(article.querySelectorAll("h1, h2, h3, h4, h5, h6, p, li, blockquote, figure"));
    const text = (node) => (node.textContent || "").replace(/\s+/g, " ").trim().slice(0, 80);
    const audioKey = (audio) => {
      const src = audio.querySelector("source")?.src || audio.currentSrc || audio.src;
      if (!src) return "";
      const url = new URL(src, location.href);
      return url.searchParams.has("src")
        ? JSON.stringify([url.searchParams.get("book"), url.searchParams.get("src"), url.searchParams.get("v")])
        : url.href;
    };
    let audioProgress = saved?.audio && typeof saved.audio.key === "string" && Number.isFinite(saved.audio.time) && saved.audio.time >= 0
      ? { ...saved.audio } : null;
    const rememberedAudio = audioProgress && audios.find((audio) => audioKey(audio) === audioProgress.key);
    if (audioProgress && !rememberedAudio) audioProgress = null;
    if (rememberedAudio && !audioProgress.finished) rememberedAudio.dataset.chapterResumeTime = audioProgress.time;
    let pendingAudio = Boolean(rememberedAudio && audioProgress.time > 0 && !audioProgress.finished);
    let restoreAllowed = Boolean(saved);
    let restoring = restoreAllowed;
    let saveTimer;
    let restoreObserver;
    const restoreUntil = Date.now() + 5000;

    const bookTitle = document.querySelector(".chapter-player-book")?.textContent.trim();
    const chapterTitle = document.querySelector(".chapter-player-title")?.textContent.trim();
    const save = () => {
      clearTimeout(saveTimer);
      saveTimer = null;
      if (restoring || document.body.classList.contains("book-menu-open")) return;
      const y = Math.max(0, window.scrollY);
      let anchor = null;
      if (y > 8) {
        let node = blocks[0];
        for (const block of blocks) {
          if (block.getBoundingClientRect().top <= 0) node = block;
        }
        if (node) {
          const rect = node.getBoundingClientRect();
          anchor = { index: blocks.indexOf(node), id: node.id, text: text(node), top: rect.top, height: rect.height };
        }
      }
      const data = read();
      if (document.hidden && data.books[book] && data.books[book].path !== path) return;
      const range = (document.scrollingElement || document.body).scrollHeight - window.innerHeight;
      const percent = range > 0 ? Math.min(100, Math.round(y * 100 / range)) : undefined;
      data.books[book] = { path, bookTitle, chapterTitle, percent, scrollY: y, width: innerWidth, anchor, audio: audioProgress, updatedAt: Date.now() };
      if (!document.hidden) data.lastBook = book;
      write(data);
    };
    const scheduleSave = () => {
      if (!saveTimer) saveTimer = setTimeout(save, 400);
    };
    const restorePosition = () => {
      if (!restoreAllowed || Date.now() > restoreUntil) return;
      let top = Math.max(0, saved.scrollY);
      const anchor = saved.anchor;
      if (anchor && Number.isInteger(anchor.index) && Number.isFinite(anchor.top)) {
        let node = anchor.id && blocks.find((block) => block.id === anchor.id);
        node ||= blocks[anchor.index] && text(blocks[anchor.index]) === anchor.text ? blocks[anchor.index] : null;
        node ||= anchor.text && blocks.find((block) => text(block) === anchor.text);
        if (node) {
          const rect = node.getBoundingClientRect();
          const offset = saved.width !== innerWidth && anchor.height > 0 ? anchor.top * rect.height / anchor.height : anchor.top;
          top = rect.top + window.scrollY - offset;
        }
      }
      window.scrollTo({ top: Math.max(0, top), behavior: "instant" });
    };
    const cancelRestore = () => {
      restoreAllowed = false;
      restoring = false;
      restoreObserver?.disconnect();
    };
    ["wheel", "touchstart", "pointerdown", "keydown"].forEach((event) => {
      document.addEventListener(event, cancelRestore, { passive: true, once: true });
    });

    const showNotice = () => {
      const notice = document.createElement("div");
      notice.className = "reading-resume-notice";
      const message = document.createElement("span");
      message.setAttribute("role", "status");
      message.textContent = "已回到上次阅读位置";
      const restart = document.createElement("button");
      restart.type = "button";
      restart.textContent = "从头开始";
      restart.addEventListener("click", () => {
        cancelRestore();
        pendingAudio = false;
        audios.forEach((audio) => {
          delete audio.dataset.chapterResumeTime;
          audio.pause();
          try { audio.currentTime = 0; } catch {}
        });
        document.dispatchEvent(new Event("chapter-audio-reset"));
        audioProgress = null;
        window.scrollTo({ top: 0, behavior: "instant" });
        save();
        notice.remove();
      });
      const close = document.createElement("button");
      close.type = "button";
      close.className = "reading-resume-close";
      close.setAttribute("aria-label", "关闭提示");
      close.textContent = "×";
      close.addEventListener("click", () => notice.remove());
      notice.append(message, restart, close);
      document.body.append(notice);
      setTimeout(() => notice.remove(), 8000);
    };

    audios.forEach((audio) => {
      const capture = (event) => {
        if (document.body.classList.contains("has-chapter-player") && audio.classList.contains("chapter-audio")) return;
        if (audio.readyState < 1) return;
        if (audio.paused && audios.some((other) => other !== audio && !other.paused)) return;
        if (!["play", "seeking"].includes(event.type) && audio.currentTime === 0 && audioKey(audio) !== audioProgress?.key) return;
        if (pendingAudio && audio === rememberedAudio && event.type !== "seeking") return;
        pendingAudio = false;
        audioProgress = { key: audioKey(audio), time: audio.currentTime, finished: audio.ended };
        scheduleSave();
      };
      ["play", "pause", "timeupdate", "seeking", "seeked", "ended"].forEach((event) => audio.addEventListener(event, capture));
    });
    document.addEventListener("chapter-audio-progress", ({ detail }) => {
      const { audio, time, type, finished } = detail;
      if (!["position", "complete"].includes(type) || !audios.includes(audio) || !Number.isFinite(time)) return;
      pendingAudio = false;
      audioProgress = { key: audioKey(audio), time, finished };
      scheduleSave();
    });
    if (pendingAudio) {
      const restoreAudio = () => {
        if (!pendingAudio || rememberedAudio.readyState < 1 || !Number.isFinite(rememberedAudio.duration) || rememberedAudio.duration <= 0) return;
        const time = Math.min(audioProgress.time, Math.max(0, rememberedAudio.duration - 0.25));
        try {
          rememberedAudio.currentTime = time;
          pendingAudio = false;
        } catch {}
      };
      rememberedAudio.addEventListener("loadedmetadata", restoreAudio);
      rememberedAudio.addEventListener("durationchange", restoreAudio);
      if (rememberedAudio.readyState >= 1) restoreAudio();
      else if (rememberedAudio.dataset.metadataRequested !== "true") {
        rememberedAudio.dataset.metadataRequested = "true";
        rememberedAudio.preload = "metadata";
        rememberedAudio.load();
      }
    }

    window.addEventListener("scroll", scheduleSave, { passive: true });
    window.addEventListener("pagehide", save);
    document.addEventListener("visibilitychange", () => { if (document.hidden) save(); });
    window.addEventListener("load", restorePosition, { once: true });
    document.fonts?.ready.then(restorePosition);
    if (restoreAllowed && "ResizeObserver" in window) {
      restoreObserver = new ResizeObserver(restorePosition);
      restoreObserver.observe(article);
      setTimeout(() => restoreObserver.disconnect(), 5000);
    }
    requestAnimationFrame(() => requestAnimationFrame(() => {
      restorePosition();
      restoring = false;
      if (restoreAllowed && (saved.scrollY > 32 || pendingAudio || audioProgress?.time > 0)) showNotice();
      save();
    }));
  });
})();
