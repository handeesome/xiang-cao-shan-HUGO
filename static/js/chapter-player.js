(function () {
  "use strict";

  const hasDuration = (value) => Number.isFinite(value) && value > 0;
  const formatTime = (seconds) => {
    const time = Math.floor(seconds);
    const minutes = Math.floor(time / 60);
    const remainder = String(time % 60).padStart(2, "0");
    return minutes < 60 ? `${minutes}:${remainder}`
      : `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}:${remainder}`;
  };

  const readDuration = (audio) => {
    if (hasDuration(audio.duration)) return Promise.resolve(audio.duration);
    return new Promise((resolve) => {
      const finish = () => {
        clearTimeout(timeout);
        audio.removeEventListener("loadedmetadata", finish);
        audio.removeEventListener("error", finish, true);
        resolve(hasDuration(audio.duration) ? audio.duration : NaN);
      };
      const timeout = setTimeout(finish, 8000);
      audio.addEventListener("loadedmetadata", finish);
      audio.addEventListener("error", finish, true);
      audio.preload = "metadata";
      audio.dataset.metadataRequested = "true";
      if (audio.networkState !== HTMLMediaElement.NETWORK_LOADING) audio.load();
    });
  };

  document.addEventListener("DOMContentLoaded", () => {
    const panel = document.getElementById("chapter-player");
    const entries = Array.from(document.querySelectorAll(".chapter-player-entry"));
    const toggles = entries.map((entry) => entry.querySelector(".chapter-player-toggle"));
    const article = document.querySelector(".book-article");
    if (!panel || !toggles.length || !article) return;

    const tracks = Array.from(article.querySelectorAll("audio.chapter-audio"), (audio) => ({
      audio,
      url: audio.querySelector("source[src]")?.src || audio.src,
      duration: audio.duration,
    })).filter(({ url }) => url);
    if (!tracks.length) {
      entries.forEach((entry, index) => {
        const toggle = toggles[index];
        const hint = entry.querySelector(".chapter-player-unavailable");
        const showHint = (visible) => {
          hint.hidden = !visible;
          toggle.setAttribute("aria-expanded", String(visible));
        };
        entry.classList.add("is-unavailable");
        toggle.setAttribute("aria-label", hint.textContent);
        toggle.setAttribute("aria-controls", hint.id);
        toggle.addEventListener("click", () => showHint(hint.hidden));
        toggle.addEventListener("keydown", (event) => {
          if (event.key === "Escape") showHint(false);
        });
        document.addEventListener("click", (event) => {
          if (!entry.contains(event.target)) showHint(false);
        });
        entry.hidden = false;
      });
      return;
    }

    const mobile = window.matchMedia("(max-width: 1024px)");
    const navigation = ["menu-control", "toc-control"].map((id) => document.getElementById(id)).filter(Boolean);
    const find = (name) => panel.querySelector(`.chapter-player-${name}`);
    const media = find("media");
    const closeButton = find("close");
    const play = find("play");
    const playIcon = find("play-icon");
    const pauseIcon = find("pause-icon");
    const seek = find("seek");
    const elapsed = find("elapsed");
    const duration = find("duration");
    const back = find("back");
    const forward = find("forward");
    const speed = find("speed");
    const speedOptions = find("speeds");
    const sleep = find("sleep");
    const sleepOptions = find("sleep-options");
    const sleepRemaining = find("sleep-remaining");
    const compact = find("compact");
    const message = find("message");
    const status = message.querySelector('[role="status"]');
    const retry = find("retry");

    let index = 0;
    let initialIndex = tracks.findIndex(({ audio }) => "chapterResumeTime" in audio.dataset);
    let loaded = false;
    let open = false;
    let pendingTime = null;
    let previewTime = null;
    let wanted = false;
    let hasPosition = false;
    let completed = false;
    let metadataLoading = false;
    let metadataFailed = false;
    let playbackFailed = false;
    let playAttempt = 0;
    let playbackRate = 1;
    let activeOptions = null;
    let optionsBeforePointerFocus = null;
    let sleepMode = "off";
    let sleepDeadline = null;
    let sleepTimeout;

    const offsetOf = (target) => tracks.slice(0, target).reduce((sum, track) =>
      hasDuration(track.duration) ? sum + track.duration : NaN, 0);
    const localTime = () => pendingTime ?? media.currentTime;
    const chapterTime = () => offsetOf(index) + localTime();

    const report = (type, revealPassage) => {
      document.dispatchEvent(new CustomEvent("chapter-audio-progress", {
        detail: { audio: tracks[index].audio, time: localTime(), type, finished: completed, revealPassage },
      }));
    };

    const render = () => {
      const total = offsetOf(tracks.length);
      const position = previewTime ?? chapterTime();
      const knownTotal = hasDuration(total);
      const elapsedText = Number.isFinite(position) ? formatTime(position) : "–:––";
      const durationText = knownTotal ? formatTime(total) : "–:––";
      const playLabel = wanted ? "暂停章节" : completed ? "重新播放章节" : "播放章节";
      if (elapsed.textContent !== elapsedText) elapsed.textContent = elapsedText;
      if (duration.textContent !== durationText) duration.textContent = durationText;
      duration.setAttribute("aria-label", knownTotal ? `总时长 ${durationText}` :
        metadataFailed ? "总时长暂不可用" : "总时长加载中");
      seek.disabled = !knownTotal;
      if (knownTotal && previewTime === null) {
        seek.max = total;
        seek.value = Math.min(total, position);
      }
      seek.style.setProperty("--chapter-played", `${knownTotal ? Math.min(100, position / total * 100) : 0}%`);
      seek.setAttribute("aria-valuetext", `${elapsedText}，总时长 ${durationText}`);
      back.disabled = !Number.isFinite(position) || position === 0;
      forward.disabled = !knownTotal || position >= total;
      play.setAttribute("aria-label", playLabel);
      playIcon.hidden = wanted;
      pauseIcon.hidden = !wanted;
      panel.classList.toggle("is-playing", wanted);

      const error = playbackFailed ? "播放遇到问题，请重试。" :
        metadataFailed && !knownTotal ? "暂时无法获取整章时长。" : "";
      const loading = wanted && media.readyState < 3 ? "正在缓冲…" :
        metadataLoading && !knownTotal ? "正在获取时长…" : "";
      const feedback = error || loading;
      panel.classList.toggle("is-waiting", !error && !!loading);
      if (status.textContent !== feedback) status.textContent = feedback;
      message.hidden = !feedback;
      retry.hidden = !error;
    };

    const pausePlayback = () => {
      ++playAttempt;
      wanted = false;
      media.pause();
      render();
    };

    const markChoice = (options, value) => {
      options.querySelectorAll("button[data-value]").forEach((option) => {
        option.setAttribute("aria-pressed", String(option.dataset.value === value));
      });
    };

    const bindOptions = (button, options, select) => {
      const group = button.parentElement;
      const popup = {
        group,
        close(returnFocus = false) {
          options.hidden = true;
          button.setAttribute("aria-expanded", "false");
          if (activeOptions === popup) activeOptions = null;
          if (returnFocus) button.focus({ preventScroll: true });
        },
      };
      button.addEventListener("click", () => {
        if (activeOptions === popup) {
          popup.close();
          return;
        }
        activeOptions?.close();
        activeOptions = popup;
        options.hidden = false;
        button.setAttribute("aria-expanded", "true");
        const selected = options.querySelector('[aria-pressed="true"]');
        selected.focus({ preventScroll: true });
        if (options.scrollHeight > options.clientHeight) {
          options.scrollTop = selected.offsetTop - (options.clientHeight - selected.offsetHeight) / 2;
        }
      });
      options.addEventListener("click", (event) => {
        const option = event.target.closest("button[data-value]");
        if (!option) return;
        select(option);
        popup.close(true);
      });
      group.addEventListener("focusout", (event) => {
        if (activeOptions === popup && event.relatedTarget && !group.contains(event.relatedTarget)) popup.close();
      });
    };

    const expiresNow = () => {
      if (sleepDeadline === null || Date.now() < sleepDeadline) return false;
      setSleepTimer("off");
      pausePlayback();
      return true;
    };

    const refreshSleepClock = () => {
      clearTimeout(sleepTimeout);
      if (sleepDeadline === null || expiresNow()) return;
      const remaining = sleepDeadline - Date.now();
      sleepRemaining.textContent = formatTime(Math.ceil(Math.max(0, remaining) / 1000));
      sleepTimeout = setTimeout(refreshSleepClock, panel.hidden || document.hidden ? remaining : Math.min(remaining, 1000));
    };

    const setSleepTimer = (mode) => {
      sleepMode = mode;
      const timed = mode !== "off" && mode !== "chapter";
      sleepDeadline = timed ? Date.now() + Number(mode) * 60000 : null;
      markChoice(sleepOptions, mode);
      sleep.classList.toggle("is-active", mode !== "off");
      sleepRemaining.hidden = mode === "off";
      sleepRemaining.textContent = mode === "chapter" ? "本章" : "";
      const selection = sleepOptions.querySelector('[aria-pressed="true"]').textContent;
      sleep.setAttribute("aria-label", mode === "off" ? "睡眠定时器" : `睡眠定时器，${selection}`);
      refreshSleepClock();
    };

    const showPanel = () => {
      const visible = open && !(mobile.matches && navigation.some((control) => control.checked));
      if (!visible) activeOptions?.close();
      panel.hidden = !visible;
      toggles.forEach((toggle) => {
        toggle.setAttribute("aria-expanded", String(visible));
        toggle.setAttribute("aria-label", visible ? "收起章节播放器" : "打开章节播放器");
      });
      document.body.classList.toggle("chapter-player-open", visible);
      refreshSleepClock();
    };

    const loadDurations = async () => {
      if (metadataLoading || tracks.every(({ duration }) => hasDuration(duration))) return;
      metadataLoading = true;
      metadataFailed = false;
      render();
      const queue = tracks.filter(({ duration }) => !hasDuration(duration));
      const load = async () => {
        let track;
        while ((track = queue.shift())) {
          const measured = await readDuration(track.audio);
          if (hasDuration(measured)) track.duration = measured;
          render();
        }
      };
      await Promise.all([load(), load(), load()]);
      metadataLoading = false;
      metadataFailed = tracks.some(({ duration }) => !hasDuration(duration));
      render();
    };

    const failPlayback = () => {
      wanted = false;
      playbackFailed = true;
      render();
    };

    const startPlayback = () => {
      wanted = true;
      playbackFailed = false;
      const attempt = ++playAttempt;
      media.play().catch(() => {
        if (attempt === playAttempt) failPlayback();
      });
      render();
    };

    const selectTrack = (nextIndex, time) => {
      ++playAttempt;
      report("clear");
      index = nextIndex;
      pendingTime = time;
      completed = false;
      loaded = true;
      media.preload = "metadata";
      media.src = tracks[index].url;
      media.playbackRate = playbackRate;
      media.currentTime = time;
      render();
    };

    const moveToTrack = (nextIndex, time) => {
      if (nextIndex !== index || !loaded || media.error) {
        selectTrack(nextIndex, time);
        if (wanted) startPlayback();
      } else {
        if (pendingTime !== null) pendingTime = time;
        media.currentTime = time;
      }
    };

    const seekTo = (time, revealPassage = false) => {
      previewTime = null;
      hasPosition = true;
      const target = Math.max(0, time);
      let nextIndex = 0;
      let within = target;
      while (nextIndex < tracks.length - 1 && hasDuration(tracks[nextIndex].duration) && within >= tracks[nextIndex].duration) {
        within -= tracks[nextIndex].duration;
        nextIndex++;
      }
      const trackDuration = tracks[nextIndex].duration;
      if (hasDuration(trackDuration)) within = Math.min(trackDuration, within);
      const atEnd = nextIndex === tracks.length - 1 && hasDuration(trackDuration) && within === trackDuration;
      if (atEnd) {
        ++playAttempt;
        wanted = false;
        media.pause();
        if (sleepMode !== "off") setSleepTimer("off");
      }
      moveToTrack(nextIndex, within);
      completed = atEnd;
      report(atEnd ? "complete" : "position", revealPassage);
      render();
    };

    const playOrPause = () => {
      if (wanted) {
        pausePlayback();
        return;
      }
      if (completed) selectTrack(0, 0);
      else if (media.error) selectTrack(index, localTime());
      else if (media.ended && index + 1 < tracks.length) selectTrack(index + 1, 0);
      startPlayback();
    };

    const openPlayer = () => {
      if (!loaded) {
        const selectedIndex = Math.max(0, initialIndex);
        const { audio } = tracks[selectedIndex];
        const savedTime = Number(audio.dataset.chapterResumeTime ?? audio.currentTime);
        const limit = hasDuration(audio.duration) ? Math.max(0, audio.duration - 0.25) : savedTime;
        selectTrack(selectedIndex, Math.min(savedTime, limit));
        delete audio.dataset.chapterResumeTime;
      }
      open = true;
      showPanel();
      loadDurations();
      play.focus({ preventScroll: true });
    };

    const closePlayer = (returnFocus = true) => {
      open = false;
      showPanel();
      if (returnFocus) toggles.find((toggle) => toggle.getClientRects().length)?.focus({ preventScroll: true });
    };

    const recordDuration = () => {
      if (!hasDuration(media.duration)) return;
      tracks[index].duration = media.duration;
      render();
    };
    ["waiting", "playing", "canplay"].forEach((event) => media.addEventListener(event, render));
    media.addEventListener("durationchange", recordDuration);
    media.addEventListener("loadedmetadata", () => {
      recordDuration();
      media.playbackRate = playbackRate;
      if (pendingTime !== null) {
        const time = Math.min(pendingTime, media.duration);
        pendingTime = null;
        if (Number.isFinite(time) && media.currentTime !== time) media.currentTime = time;
        if (time > 0 && !completed) {
          hasPosition = true;
          report("position");
        }
      }
      render();
    });
    media.addEventListener("play", () => {
      if (media.paused || expiresNow()) return;
      wanted = true;
      hasPosition = true;
      report("position");
      render();
    });
    media.addEventListener("pause", () => {
      if (!media.paused || media.ended || pendingTime !== null) return;
      wanted = false;
      render();
    });
    ["timeupdate", "seeked"].forEach((event) => media.addEventListener(event, () => {
      expiresNow();
      if (!hasPosition || media.readyState < 1 || pendingTime !== null || completed) return;
      report("position");
      render();
    }));
    media.addEventListener("ended", () => {
      if (!media.ended || completed) return;
      expiresNow();
      if (index + 1 < tracks.length && wanted) {
        selectTrack(index + 1, 0);
        startPlayback();
      } else if (index + 1 === tracks.length) {
        wanted = false;
        completed = true;
        if (sleepMode !== "off") setSleepTimer("off");
        report("complete");
        render();
      }
    });
    media.addEventListener("error", () => {
      if (media.error) failPlayback();
    });

    toggles.forEach((toggle) => toggle.addEventListener("click", () => open ? closePlayer() : openPlayer()));
    compact.addEventListener("click", () => {
      const enabled = panel.classList.toggle("is-compact");
      compact.setAttribute("aria-expanded", String(!enabled));
      compact.title = enabled ? "展开播放器" : "精简播放器";
      compact.querySelector("span").textContent = enabled ? "展开" : "精简";
      compact.setAttribute("aria-label", compact.title);
    });
    // Keyboard navigation should never land behind the floating controls.
    document.addEventListener("focusin", ({ target }) => {
      if (panel.hidden || !target.closest(".book-article,.book-footer")) return;
      if (target.getBoundingClientRect().bottom >= panel.getBoundingClientRect().top) {
        target.scrollIntoView({ block: "center", behavior: "instant" });
      }
    });
    closeButton.addEventListener("click", () => closePlayer());
    play.addEventListener("click", playOrPause);
    retry.addEventListener("click", () => {
      play.focus({ preventScroll: true });
      if (playbackFailed) playOrPause();
      else loadDurations();
    });
    back.addEventListener("click", () => seekTo(chapterTime() - 15));
    forward.addEventListener("click", () => seekTo(chapterTime() + 30));
    bindOptions(speed, speedOptions, (option) => {
      playbackRate = Number(option.dataset.value);
      media.playbackRate = playbackRate;
      find("rate").textContent = option.textContent;
      speed.setAttribute("aria-label", `播放速度，当前 ${playbackRate} 倍`);
      markChoice(speedOptions, option.dataset.value);
    });
    bindOptions(sleep, sleepOptions, (option) => setSleepTimer(option.dataset.value));
    document.addEventListener("visibilitychange", refreshSleepClock);
    window.addEventListener("pageshow", refreshSleepClock);
    // Pointer focus can dismiss a menu before the click reaches the player.
    document.addEventListener("pointerdown", () => { optionsBeforePointerFocus = activeOptions; }, true);
    document.addEventListener("pointercancel", () => { optionsBeforePointerFocus = null; }, true);
    document.addEventListener("click", (event) => {
      const options = activeOptions ?? (event.detail > 0 ? optionsBeforePointerFocus : null);
      optionsBeforePointerFocus = null;
      if (panel.hidden) return;

      const insidePlayer = panel.contains(event.target);
      if (options && !options.group.contains(event.target)) {
        const dismissesPlayer = !insidePlayer || closeButton.contains(event.target);
        options.close(dismissesPlayer);
        if (dismissesPlayer) {
          event.preventDefault();
          event.stopPropagation();
        }
        return;
      }
      if (!insidePlayer && !toggles.some((toggle) => toggle.contains(event.target))) closePlayer(false);
    }, true);
    seek.addEventListener("input", () => { previewTime = Number(seek.value); render(); });
    seek.addEventListener("change", () => seekTo(Number(seek.value), true));
    seek.addEventListener("pointercancel", () => { previewTime = null; render(); });
    panel.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      if (activeOptions) activeOptions.close(true);
      else closePlayer();
    });
    navigation.forEach((control) => control.addEventListener("change", showPanel));

    document.addEventListener("chapter-audio-reset", () => {
      initialIndex = -1;
      if (!loaded) return;
      wanted = false;
      hasPosition = false;
      playbackFailed = false;
      selectTrack(0, 0);
    });

    document.addEventListener("chapter-audio-play-from", ({ detail }) => {
      const trackIndex = tracks.findIndex(({ audio }) => audio === detail.audio);
      if (trackIndex === -1 || !Number.isFinite(detail.time) || detail.time < 0) return;
      previewTime = null;
      completed = false;
      hasPosition = true;
      moveToTrack(trackIndex, detail.time);
      report("position", false);
      openPlayer();
      if (!wanted) startPlayback();
    });

    mobile.addEventListener("change", showPanel);

    if ("ResizeObserver" in window) {
      new ResizeObserver(() => {
        if (!panel.hidden) document.documentElement.style.setProperty("--chapter-player-height", `${panel.offsetHeight}px`);
      }).observe(panel);
    }

    document.body.classList.add("has-chapter-player");
    entries.forEach((entry) => { entry.hidden = false; });
    if (location.hash === "#listen") openPlayer();
    else showPanel();
  });
})();
