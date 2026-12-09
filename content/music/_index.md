---
title: 诗歌
booktoc: false
---

# 诗歌


<div class="music-toolbar">
  <a class="music-back" aria-label="返回上级目录" title="返回上级目录" hidden>
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="m12 6-6 6 6 6M6 12h13" />
    </svg>
  </a>
  <div class="music-filters" role="group" aria-label="诗歌排序">
    <button type="button" data-music-sort="numeric" aria-pressed="true" aria-label="按编号排序" title="按编号排序">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M6 6 4 18m6-12-2 12M3 10h9M2 14h9m4-8h7m-7 6h7m-7 6h7" />
      </svg>
    </button>
    <button type="button" data-music-sort="title" aria-pressed="false" aria-label="按标题排序" title="按标题排序">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="m2 18 5-12 5 12m-8.5-4h7M15 6h7m-7 6h7m-7 6h7" />
      </svg>
    </button>
  </div>
</div>
<div id="music-app"></div>

<style>
.music-toolbar {
  display: flex;
  gap: 0.75rem;
  align-items: center;
  margin: 1rem 0;
}

.music-filters {
  display: flex;
  gap: 0.375rem;
}

.music-toolbar :where(.music-back:not([hidden]), button) {
  display: grid;
  place-items: center;
  width: 2.75rem;
  height: 2.75rem;
  box-sizing: border-box;
  padding: 0;
  border-radius: 10px;
  border: 1px solid var(--gray-200);
  background: var(--body-background);
  color: inherit;
  cursor: pointer;
}

.music-toolbar svg {
  width: 1.375rem;
  height: 1.375rem;
}

.music-toolbar :is(.music-back, button):hover {
  border-color: var(--color-link);
}

.music-filters button[aria-pressed="true"] {
  border-color: var(--color-link);
  background: color-mix(in srgb, var(--color-link) 10%, var(--body-background));
  color: var(--color-link);
}

.music-toolbar :is(.music-back, button):focus-visible {
  outline: 2px solid var(--color-link) !important;
  outline-offset: 2px;
}

.music-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 1.25rem;
}

.music-card {
  border: 1px solid var(--gray-200);
  border-radius: 14px;
  background: transparent;
  overflow: hidden;
  content-visibility: auto;
  contain-intrinsic-size: 220px 200px;
  transition: transform 0.12s ease, box-shadow 0.12s ease, border-color 0.12s ease;
}

.music-card a {
  display: flex;
  flex-direction: column;
  height: 100%;
  text-decoration: none;
  color: inherit;
}

.music-card:hover {
  transform: translateY(-2px);
  border-color: var(--color-link);
  box-shadow: 0 14px 40px rgba(0, 0, 0, 0.08);
}

.music-card:hover img {
  transform: scale(1.02);
}

.music-card a:focus-visible {
  outline: none;
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--color-link) 22%, transparent);
}

.music-card img {
  display: block;
  width: 100%;
  aspect-ratio: 16 / 9;
  object-fit: cover;
  background: var(--gray-100);
  transition: transform 0.12s ease, filter 0.25s ease;
}

.music-thumb {
  position: relative;
}

/* optional play overlay */
.music-thumb::after {
  content: "▶";
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 3rem;
  color: white;
  text-shadow: 0 0px 10px black;
  pointer-events: none;
}

.music-thumb-img.is-loading {
  filter: blur(10px) saturate(0.9);
  transform: scale(1.01);
}

.music-title {
  padding: 0.75rem 0.9rem 1rem;
  font-size: 0.95rem;
  text-align: center;
}

.music-title .duration {
  display: block;
  font-size: 0.8rem;
  margin-top: 0.35rem;
  opacity: 0.7;
}

.music-pagination {
  display: flex;
  justify-content: center;
  align-items: center;
  gap: 1rem;
  margin: 1.25rem 0;
}

.music-pagination .page-link {
  padding: 0.5rem 0.9rem;
  border-radius: 10px;
  border: 1px solid var(--gray-200);
  text-decoration: none;
  color: inherit;
}

.music-pagination .page-link:hover {
  border-color: var(--color-link);
}

.music-load-status {
  min-height: 1.5em;
  margin: 0 0 0.75rem;
  color: var(--gray-500);
  font-size: 0.9rem;
}

.music-load-status[data-state="warning"] {
  color: var(--body-font-color);
}

.music-retry {
  min-height: 2.75rem;
  padding: 0.4rem 0.8rem;
  border: 1px solid var(--gray-200);
  border-radius: 0.55rem;
  background: var(--body-background);
  color: var(--color-link);
  font: inherit;
  cursor: pointer;
}

.music-retry:focus-visible {
  outline: 2px solid var(--color-link) !important;
  outline-offset: -2px;
}

@keyframes musicShimmer {
  0% {
    background-position: -200% 0;
  }
  100% {
    background-position: 200% 0;
  }
}

.music-skeleton {
  background: linear-gradient(
    90deg,
    var(--gray-100),
    var(--gray-200),
    var(--gray-100)
  );
  background-size: 200% 100%;
  animation: musicShimmer 1.25s ease-in-out infinite;
}

.music-skeleton-card {
  border: 1px solid var(--gray-200);
  border-radius: 14px;
  overflow: hidden;
  background: transparent;
}

.music-skeleton-thumb {
  width: 100%;
  aspect-ratio: 16 / 9;
}

.music-skeleton-line {
  height: 0.9rem;
  border-radius: 999px;
}

@media screen and (max-width: 560px) {
  .music-toolbar {
    margin: 0.75rem 0 1rem;
  }

  .music-grid {
    grid-template-columns: minmax(0, 1fr);
    gap: 0.75rem;
  }

  .music-card {
    contain-intrinsic-size: auto 5.5rem;
  }

  .music-card a {
    min-height: 5.5rem;
    flex-direction: row;
    align-items: stretch;
  }

  .music-card > a > img,
  .music-thumb {
    flex: 0 0 7rem;
    width: 7rem;
  }

  .music-card > a > img {
    height: 5.5rem;
    aspect-ratio: auto;
  }

  .music-thumb {
    align-self: stretch;
    overflow: hidden;
  }

  .music-thumb img {
    height: 100%;
    aspect-ratio: auto;
  }

  .music-thumb::after {
    font-size: 1.75rem;
  }

  .music-title {
    display: flex;
    min-width: 0;
    flex: 1 1 auto;
    flex-direction: column;
    justify-content: center;
    padding: 0.625rem 0.75rem;
    text-align: left;
    overflow-wrap: anywhere;
  }

  .music-pagination {
    gap: 0.75rem;
  }

  .music-pagination .page-link {
    display: inline-flex;
    min-height: 2.75rem;
    flex: 1 1 0;
    align-items: center;
    justify-content: center;
    box-sizing: border-box;
  }

  .music-skeleton-card {
    display: flex;
    min-height: 5.5rem;
  }

  .music-skeleton-thumb {
    width: 7rem;
    flex: 0 0 7rem;
    aspect-ratio: auto;
  }

  .music-skeleton-card > div:last-child {
    min-width: 0;
    flex: 1 1 auto;
  }
}

@media (prefers-reduced-motion: reduce) {
  .music-skeleton {
    animation: none;
  }
}
</style>


<script defer src="/js/music-index.js"></script>
