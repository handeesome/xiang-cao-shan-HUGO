(() => {
  "use strict";
  const KEY = "xiangcaoshan.typography.v1";
  const MIN_SIZE = 14;
  const MAX_SIZE = 26;
  const root = document.documentElement;
  const validFont = (font) => ["sans", "serif"].includes(font);
  const validTheme = (theme) => ["light", "paper", "night"].includes(theme);
  const read = () => {
    try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; }
  };
  const saved = read();
  // Older "mixed" preferences keep the same sans body and serif headings.
  let font = validFont(saved?.font) ? saved.font : "sans";
  let size = Number.isInteger(saved?.size) && saved.size >= MIN_SIZE && saved.size <= MAX_SIZE ? saved.size : null;
  let theme = validTheme(saved?.theme) ? saved.theme : "light";

  // Apply before the article is painted, including when reading position restores.
  const apply = () => {
    root.dataset.readingFont = font;
    if (size === null) root.style.removeProperty("--reading-text-size");
    else root.style.setProperty("--reading-text-size", `${size}px`);
  };
  const themeColor = document.querySelector('meta[name="theme-color"]');
  const applyTheme = () => {
    root.dataset.readingTheme = theme;
    if (!themeColor) return;
    const background = getComputedStyle(root).getPropertyValue("--body-background").trim();
    if (background) themeColor.setAttribute("content", background);
  };
  const save = (preferences) => {
    try { localStorage.setItem(KEY, JSON.stringify({ ...read(), ...preferences })); } catch {}
  };
  apply();
  applyTheme();

  // Full-width Han characters can have equal advances in very different faces.
  // Compare ink bounds instead, without reading pixels or storing measurements.
  const hasDistinctChineseFonts = (article) => {
    try {
      const context = document.createElement("canvas").getContext("2d");
      if (!context) return false;
      const styles = getComputedStyle(article);
      const sample = (family) => {
        const stack = styles.getPropertyValue(family).trim();
        if (!stack) return [];
        context.font = "48px " + stack;
        return Array.from("永山书香草阅读", char => {
          const m = context.measureText(char);
          return [m.actualBoundingBoxLeft + m.actualBoundingBoxRight,
                  m.actualBoundingBoxAscent + m.actualBoundingBoxDescent];
        });
      };
      const sans = sample("--reading-sans-font");
      const serif = sample("--reading-serif-font");
      if (!sans.length || sans.length !== serif.length) return false;
      return sans.filter(([width, height], i) =>
        Math.abs(width - serif[i][0]) >= 1 || Math.abs(height - serif[i][1]) >= 1
      ).length >= 2;
    } catch {
      return false;
    }
  };

  document.addEventListener("DOMContentLoaded", () => {
    const control = document.querySelector(".reading-preferences");
    const article = document.querySelector("body[data-reading-path] .book-article");
    const themeOptions = control?.querySelector(".reading-theme-options");
    const themes = themeOptions ? Array.from(themeOptions.querySelectorAll("[data-reading-theme]")) : [];
    const homeThemeToggles = document.querySelectorAll("[data-home-theme-toggle]");
    const syncTheme = () => {
      themes.forEach((button) => button.setAttribute("aria-pressed", String(button.dataset.readingTheme === theme)));
      homeThemeToggles.forEach((button) => button.setAttribute("aria-pressed", String(theme === "night")));
    };
    const changeTheme = (next) => {
      if (!validTheme(next) || next === theme) return;
      theme = next;
      applyTheme();
      syncTheme();
    };
    window.addEventListener("pageshow", (event) => {
      if (event.persisted) changeTheme(read()?.theme);
    });
    homeThemeToggles.forEach((button) => {
      button.addEventListener("click", () => {
        changeTheme(theme === "night" ? "light" : "night");
        save({ theme });
      });
      button.hidden = false;
    });
    syncTheme();
    if (!control || !article) return;
    const fontOptions = control.querySelector(".reading-font-options");
    if (fontOptions) fontOptions.hidden = !hasDistinctChineseFonts(article);
    const toggle = control.querySelector(".reading-preferences-toggle");
    const panel = control.querySelector(".reading-preferences-panel");
    const fonts = Array.from(control.querySelectorAll("[data-reading-font]"));
    const steps = Array.from(control.querySelectorAll("[data-reading-size]"));
    const output = control.querySelector(".reading-size-value");
    const desktop = window.matchMedia("(min-width: 1025px)");
    const toolbar = document.querySelector(".book-reading-toolbar");
    const bodySize = () => size ?? Math.round(parseFloat(getComputedStyle(article).fontSize));
    const sync = () => {
      fonts.forEach((button) => button.setAttribute("aria-pressed", String(button.dataset.readingFont === font)));
      output.value = String(bodySize());
      steps.forEach((button) => {
        button.disabled = Number(button.dataset.readingSize) < 0 ? bodySize() <= MIN_SIZE : bodySize() >= MAX_SIZE;
      });
    };
    const setOpen = (open) => {
      open = desktop.matches || open;
      control.classList.toggle("is-open", open);
      toggle.setAttribute("aria-expanded", String(open));
      panel.setAttribute("aria-hidden", String(!open));
      panel.inert = !open;
    };
    const update = (change) => {
      const blocks = Array.from(article.querySelectorAll("h1, h2, h3, h4, h5, h6, p, li, blockquote, figure"));
      // The mobile header slides in on upward scroll and away on downward scroll. Its animated
      // edge cannot be a stable reference for a typography change.
      const edge = 0;
      const anchor = blocks.find((block) => {
        const rect = block.getBoundingClientRect();
        return rect.bottom > edge && rect.height > 0;
      });
      const before = anchor?.getBoundingClientRect();
      const fraction = before && before.top < edge ? (edge - before.top) / before.height : 0;
      const y = window.scrollY;
      change();
      apply();
      sync();
      // Keep the same paragraph and relative point at the viewport edge.
      if (anchor && before && y > 8) {
        const after = anchor.getBoundingClientRect();
        const target = fraction > 0 ? edge - fraction * after.height : before.top;
        window.scrollTo({ top: Math.max(0, window.scrollY + after.top - target), behavior: "instant" });
      }
      save({ font, size });
    };
    fonts.forEach((button) => button.addEventListener("click", () => {
      if (button.dataset.readingFont === font) return;
      update(() => { font = button.dataset.readingFont; });
    }));
    steps.forEach((button) => button.addEventListener("click", () => {
      const next = Math.min(MAX_SIZE, Math.max(MIN_SIZE, bodySize() + Number(button.dataset.readingSize)));
      if (next === bodySize()) return;
      update(() => { size = next; });
    }));
    themes.forEach((button) => button.addEventListener("click", () => {
      changeTheme(button.dataset.readingTheme);
      save({ theme });
    }));
    toggle.addEventListener("click", () => setOpen(toggle.getAttribute("aria-expanded") !== "true"));
    document.addEventListener("pointerdown", (event) => {
      if (!control.contains(event.target)) setOpen(false);
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !desktop.matches && toggle.getAttribute("aria-expanded") === "true") {
        setOpen(false);
        toggle.focus({ preventScroll: true });
      }
    });
    ["menu-control", "toc-control"].forEach((id) => {
      document.getElementById(id)?.addEventListener("change", () => setOpen(false));
    });
    document.addEventListener("reading-controls-hidden", () => setOpen(false));
    const mobileToolbar = document.querySelector(".book-header > .flex");
    const placeControl = () => {
      const target = desktop.matches ? toolbar : mobileToolbar;
      const host = target?.append ? target : document.body;
      if (control.parentElement !== host) host.append(control);
      setOpen(false);
    };
    desktop.addEventListener("change", placeControl);
    window.addEventListener("resize", sync, { passive: true });
    placeControl();
    sync();
    control.hidden = false;
  });
})();
