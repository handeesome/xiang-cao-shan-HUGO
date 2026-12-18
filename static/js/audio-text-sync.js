(function () {
  "use strict";

  document.addEventListener("DOMContentLoaded", () => {
    const syncedAudios = Array.from(
      document.querySelectorAll("audio[data-sync-src]")
    );
    if (!syncedAudios.length) return;

    let activeController = null;
    let activeAudio = null;
    let activeTime = 0;
    let pendingReveal = null;
    let chapterPlayerOwnsSync = false;
    const articleCandidates = new WeakMap();
    const controllers = new WeakMap();
    const pendingControllers = new WeakMap();

    const normalizeText = (value) =>
      value
        .normalize("NFKC")
        .replaceAll("神", "上帝")
        .toLowerCase()
        .replace(/[^\p{Script=Han}a-z0-9]/gu, "");

    // Older sync files can describe one Markdown quotation that Hugo
    // rendered as several paragraphs. Require a unique, continuous match.
    const splitQuote = (target, candidates, claimed) => {
      let match = null;
      for (const { element, text } of candidates) {
        const quote = element.parentElement;
        if (!text || !target.startsWith(text) || quote?.tagName !== "BLOCKQUOTE" ||
            quote.firstElementChild !== element) continue;

        const parts = Array.from(quote.children);
        // A quote immediately followed by prose without a Markdown blank line
        // was also counted as one unit. Only join if the prefix reaches it.
        if (parts.length === 1 && quote.nextElementSibling?.tagName === "P") {
          parts.push(quote.nextElementSibling);
        }
        if (parts.length < 2 || parts.some((part) => part.tagName !== "P" || claimed.has(part))) continue;
        const combined = parts.map((part) => normalizeText(part.textContent || "")).join("");
        if (!combined.startsWith(target)) continue;
        if (match) return null;
        match = { element, continuation: parts.slice(1) };
      }
      return match;
    };

    const createController = async (audio) => {
      const article = audio.closest(".book-article");
      const syncSource = audio.dataset.syncSrc;
      if (!article || !syncSource) return null;

      const response = await fetch(syncSource);
      if (!response.ok) {
        throw new Error(`同步数据加载失败：${response.status}`);
      }

      const data = await response.json();
      let candidates = articleCandidates.get(article);
      if (!candidates) {
        candidates = Array.from(
          article.querySelectorAll("h1, h2, h3, p, li")
        ).map((element) => ({
          element,
          text: normalizeText(element.textContent || ""),
        }));
        articleCandidates.set(article, candidates);
      }

      const resolved = data.cues
        .filter((cue) => cue.kind !== "heading")
        .map((cue) => {
          const target = normalizeText(cue.targetText || "");
          if (!target) return null;
          const indexedMatch = Number.isInteger(cue.targetIndex)
            ? candidates[cue.targetIndex]
            : null;
          // The Python generator filters Han outside U+3400..U+9FFF (including 〇).
          // Allow its spelling only at the recorded index, never for a page-wide search.
          const indexedPrefix = indexedMatch && target && (indexedMatch.text.startsWith(target) ||
            indexedMatch.text.replace(/[^\u3400-\u9fffa-z0-9]/gu, "").startsWith(target));
          const match = indexedPrefix
            ? indexedMatch
            : candidates.find(({ text }) => text.startsWith(target));
          if (!match) return { cue, target };
          return /^H[1-6]$/.test(match.element.tagName) ? null : { cue, element: match.element };
        })
        .filter(Boolean);
      const claimed = new Set(resolved.map((item) => item.element).filter(Boolean));
      const cues = resolved.map(({ cue, target, element }) => {
        if (element) return { ...cue, element };
        const group = splitQuote(target, candidates, claimed);
        if (!group) return null;
        claimed.add(group.element);
        group.continuation.forEach((part) => claimed.add(part));
        return { ...cue, ...group };
      })
        .filter(Boolean)
        .sort((left, right) => left.start - right.start);

      if (!cues.length) return null;

      let activeCue = null;

      const clear = () => {
        activeCue?.element.classList.remove("audio-sync-active");
        activeCue?.continuation?.forEach((part) => part.classList.remove("audio-sync-active"));
        activeCue = null;
      };

      const cueAt = (currentTime) => {
        let nextCue = null;

        for (const cue of cues) {
          if (cue.start > currentTime) break;
          if (currentTime < cue.end) nextCue = cue;
        }
        return nextCue;
      };

      const update = (currentTime) => {
        const nextCue = cueAt(currentTime);
        if (nextCue === activeCue) return;
        clear();
        activeCue = nextCue;
        activeCue?.continuation?.forEach((part) => part.classList.add("audio-sync-active"));
        activeCue?.element.classList.add("audio-sync-active");
        if (activeCue && typeof CustomEvent === "function") document.dispatchEvent(new CustomEvent('reading-cue', {
          detail: { element: activeCue.element, start: activeCue.start, end: activeCue.end }
        }));
      };

      const startFor = (element) => cues.find((cue) => (cue.element === element || cue.continuation?.includes(element)) && cue.targetText?.trim() &&
        Number.isFinite(cue.start) && cue.start >= 0 && cue.end > cue.start)?.start;

      const passageForSeek = (time) =>
        (cueAt(time) ?? cues.find((cue) => cue.start > time) ?? cues.at(-1)).element;

      return { clear, update, startFor, passageForSeek };
    };

    const prepare = (audio) => {
      if (!pendingControllers.has(audio)) {
        const pending = createController(audio).then((controller) => {
          controllers.set(audio, controller);
          return controller;
        }).catch((error) => {
          // A failed request can be retried on the next interaction.
          pendingControllers.delete(audio);
          console.warn("Audio text sync unavailable", error);
          return null;
        });
        pendingControllers.set(audio, pending);
      }
      return pendingControllers.get(audio);
    };

    const revealPassageAt = async (audio, time) => {
      const request = {};
      pendingReveal = request;
      const controller = controllers.has(audio) ? controllers.get(audio) : await prepare(audio);
      if (pendingReveal !== request) return;
      pendingReveal = null;
      const passage = controller?.passageForSeek(time);
      if (!passage) return;

      const headerBottom = document.querySelector(".book-header")?.getBoundingClientRect().bottom ?? 0;
      const top = passage.getBoundingClientRect().top + window.scrollY - Math.max(0, headerBottom) - 16;
      window.scrollTo({ top: Math.max(0, top), behavior: "instant" });
    };

    const activate = (audio, time = audio.currentTime) => {
      activeTime = time;
      const controller = controllers.get(audio);
      if (activeAudio === audio && pendingControllers.has(audio) && !controllers.has(audio)) {
        return;
      }
      activeAudio = audio;
      if (activeController && activeController !== controller) {
        activeController.clear();
      }
      activeController = controller || null;
      if (controllers.has(audio)) {
        controller?.update(activeTime);
        return;
      }
      prepare(audio).then((ready) => {
        // Loading an earlier segment must not highlight it after a switch.
        if (activeAudio !== audio) return;
        activeController = ready;
        ready?.update(activeTime);
      });
    };

    const locatePassage = async (passage, signal) => {
      const article = passage.closest(".book-article");
      const recordings = syncedAudios.filter((audio) => audio.closest(".book-article") === article);
      // Start with the recording placed just above the passage. Always confirm with a cue.
      const nearest = Math.max(0, recordings.findLastIndex((audio) =>
        audio.compareDocumentPosition(passage) & Node.DOCUMENT_POSITION_FOLLOWING));
      const ordered = recordings.slice(nearest).concat(recordings.slice(0, nearest).reverse());
      const item = passage.closest("li");
      for (const audio of ordered) {
        if (signal.aborted) break;
        const controller = await prepare(audio);
        const time = controller?.startFor(passage) ?? (item ? controller?.startFor(item) : undefined);
        if (!signal.aborted && time !== undefined) return { audio, time };
      }
      return null;
    };

    document.addEventListener("chapter-audio-locate", ({ detail }) => {
      detail.result = locatePassage(detail.passage, detail.signal);
    });

    document.addEventListener("chapter-audio-progress", ({ detail }) => {
      const { audio, time, type, revealPassage } = detail;
      chapterPlayerOwnsSync = true;
      const index = syncedAudios.indexOf(audio);
      const changed = activeAudio !== audio;
      if (changed || type !== "position" || revealPassage !== undefined) pendingReveal = null;
      if (type !== "position" || index === -1) {
        activeController?.clear();
        activeController = null;
        activeAudio = null;
      } else {
        activate(audio, time);
        const nextAudio = syncedAudios[index + 1];
        if (changed && nextAudio) prepare(nextAudio);
      }
      if (revealPassage && index !== -1) revealPassageAt(audio, time);
    });

    ["wheel", "touchmove"].forEach((event) => {
      document.addEventListener(event, () => { pendingReveal = null; }, { passive: true });
    });

    syncedAudios.forEach((audio, index) => {
      ["pointerdown", "focus"].forEach((eventName) => {
        audio.addEventListener(eventName, () => prepare(audio));
      });
      audio.addEventListener("play", () => {
        if (chapterPlayerOwnsSync) return;
        activate(audio);
        const nextAudio = syncedAudios[index + 1];
        if (nextAudio) prepare(nextAudio);
      });
      ["seeking", "seeked"].forEach((eventName) => {
        audio.addEventListener(eventName, () => {
          if (!chapterPlayerOwnsSync) activate(audio);
        });
      });
      audio.addEventListener("timeupdate", () => {
        if (chapterPlayerOwnsSync || activeAudio !== audio) return;
        activeTime = audio.currentTime;
        activeController?.update(activeTime);
      });
      ["ended", "emptied"].forEach((eventName) => {
        audio.addEventListener(eventName, () => {
          if (chapterPlayerOwnsSync) return;
          controllers.get(audio)?.clear();
          if (activeAudio !== audio) return;
          activeAudio = null;
          activeController = null;
        });
      });
    });

    // Prepare one segment for prompt initial playback, rather than the whole page.
    activate(syncedAudios[0]);
  });
})();
