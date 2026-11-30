(() => {
  const slides = document.querySelector('.home-update-slides');
  if (!slides) return;

  const pages = document.querySelector('.home-update-pages');
  const originalButtons = pages ? Array.from(pages.querySelectorAll('button')) : [];
  const now = Date.now() / 1000;
  Array.from(slides.children).forEach((card, index) => {
    const expires = Number(card.dataset.expires);
    if (Number.isFinite(expires) && expires <= now) {
      card.remove();
      originalButtons[index]?.remove();
      return;
    }

    const entries = card.querySelectorAll('[data-update-expires]');
    entries.forEach((entry) => {
      if (Number(entry.dataset.updateExpires) <= now) entry.remove();
    });
    const remaining = card.querySelectorAll('[data-update-expires]');
    if (entries.length > 1 && remaining.length === 1) {
      card.querySelector('.home-update-card').href = remaining[0].dataset.updateHref;
    }
  });

  if (!slides.childElementCount) {
    slides.closest('.home-updates').hidden = true;
    return;
  }
  if (!pages || slides.childElementCount < 2) return;

  const buttons = Array.from(pages.querySelectorAll('button'));
  const updateCurrent = () => {
    const current = Math.round(slides.scrollLeft / slides.clientWidth);
    buttons.forEach((button, index) => {
      if (index === current) button.setAttribute('aria-current', 'true');
      else button.removeAttribute('aria-current');
    });
  };

  buttons.forEach((button, index) => {
    button.addEventListener('click', () => {
      slides.scrollTo({ left: index * slides.clientWidth });
    });
  });
  slides.addEventListener('scroll', updateCurrent, { passive: true });
  updateCurrent();
  pages.hidden = false;
})();
