(function () {
  "use strict";

  document.addEventListener("DOMContentLoaded", () => {
    const article = document.querySelector(".book-article");
    const popup = document.getElementById("chapter-passage-action");
    if (!popup || !document.body.classList.contains("has-chapter-player") ||
        !article?.querySelector("audio.chapter-audio[data-sync-src]")) return;

    const button = popup.querySelector("button");
    const status = popup.querySelector('[role="status"]');
    const passages = Array.from(article.querySelectorAll("p, li")).filter((element) =>
      element.textContent.trim() && !element.querySelector(":scope > p"));
    if (!passages.length) return;

    const isTextSelected = () => document.getSelection()?.isCollapsed === false;
    const passageFor = (target) => {
      if (target.closest?.("a, button, input, select, textarea, label, summary, [contenteditable]")) return null;
      const passage = target.closest?.("p, li");
      return passages.includes(passage) ? passage : null;
    };

    let currentPassage = null;
    let playbackPoint = null;
    let lookup;
    let showDelay;
    let gesture;
    let tabStop = passages[0];
    tabStop.tabIndex = 0;

    const dismiss = (returnFocus = false) => {
      lookup?.abort();
      clearTimeout(showDelay);
      popup.hidden = true;
      currentPassage?.classList.remove("chapter-passage-selected");
      if (returnFocus) currentPassage?.focus({ preventScroll: true });
      currentPassage = null;
      playbackPoint = null;
    };

    const positionPopup = ({ x, y }) => {
      const viewport = window.visualViewport;
      const left = (viewport?.offsetLeft ?? 0) + 8;
      const top = (viewport?.offsetTop ?? 0) + 8;
      const right = left + (viewport?.width ?? window.innerWidth) - 16;
      const bottom = top + (viewport?.height ?? window.innerHeight) - 16;
      const { width, height } = popup.getBoundingClientRect();
      const above = y - height - 12;
      popup.style.left = `${Math.max(left, Math.min(right - width, x - width / 2))}px`;
      popup.style.top = `${Math.max(top, Math.min(bottom - height, above >= top ? above : y + 12))}px`;
    };

    const choosePassage = async (passage, position, keyboard) => {
      const wasSelected = passage === currentPassage;
      dismiss();
      if (wasSelected || isTextSelected()) return;

      currentPassage = passage;
      passage.classList.add("chapter-passage-selected");
      const request = new AbortController();
      lookup = request;
      const detail = { passage, signal: request.signal, result: null };
      document.dispatchEvent(new CustomEvent("chapter-audio-locate", { detail }));
      showDelay = setTimeout(() => {
        if (request.signal.aborted) return;
        button.hidden = true;
        status.hidden = false;
        popup.hidden = false;
        positionPopup(position);
      }, 180);

      const point = await detail.result;
      if (request.signal.aborted) return;
      clearTimeout(showDelay);
      if (!point || isTextSelected()) {
        dismiss();
        return;
      }

      playbackPoint = point;
      status.hidden = true;
      button.hidden = false;
      popup.hidden = false;
      positionPopup(position);
      if (keyboard) button.focus({ preventScroll: true });
    };

    article.addEventListener("pointerdown", (event) => {
      const passage = passageFor(event.target);
      gesture = passage && event.isPrimary && event.button === 0 && !isTextSelected()
        ? { passage, id: event.pointerId, time: event.timeStamp, x: event.clientX, y: event.clientY }
        : null;
    }, { passive: true });

    document.addEventListener("pointermove", (event) => {
      if (gesture?.id === event.pointerId && Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) > 10) gesture = null;
    }, { passive: true });

    document.addEventListener("pointerup", (event) => {
      if (!gesture || gesture.id !== event.pointerId) return;
      if (event.timeStamp - gesture.time > 400 || isTextSelected()) gesture = null;
      else gesture.released = true;
    }, { passive: true });

    document.addEventListener("pointercancel", () => { gesture = null; }, { passive: true });
    document.addEventListener("contextmenu", () => { gesture = null; dismiss(); });
    document.addEventListener("selectionchange", () => {
      if (isTextSelected()) { gesture = null; dismiss(); }
    });

    article.addEventListener("click", (event) => {
      const passage = passageFor(event.target);
      const tapped = gesture?.released && gesture.passage === passage;
      gesture = null;
      if (tapped && event.detail <= 1 && !isTextSelected()) {
        choosePassage(passage, { x: event.clientX, y: event.clientY }, false);
      }
    });

    article.addEventListener("keydown", (event) => {
      if (event.target !== tabStop || isTextSelected()) return;
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        const rect = tabStop.getBoundingClientRect();
        choosePassage(tabStop, { x: rect.left + rect.width / 2, y: rect.top + 20 }, true);
      } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        const next = passages[passages.indexOf(tabStop) + (event.key === "ArrowDown" ? 1 : -1)];
        if (!next) return;
        event.preventDefault();
        dismiss();
        tabStop.removeAttribute("tabindex");
        tabStop = next;
        tabStop.tabIndex = 0;
        tabStop.focus();
      }
    });

    document.addEventListener("pointerdown", (event) => {
      if (!popup.contains(event.target) && currentPassage !== passageFor(event.target)) dismiss();
    }, { passive: true });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && currentPassage) dismiss(popup.contains(document.activeElement));
    });
    window.addEventListener("scroll", () => dismiss(), { passive: true });
    window.addEventListener("resize", () => dismiss());

    button.addEventListener("click", () => {
      if (!playbackPoint || isTextSelected()) return;
      const detail = playbackPoint;
      dismiss();
      document.dispatchEvent(new CustomEvent("chapter-audio-play-from", { detail }));
    });
  });
})();
