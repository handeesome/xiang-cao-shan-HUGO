document.addEventListener('DOMContentLoaded', () => {
  const player = document.getElementById('chapter-player')
  const currentMedia = () => document.querySelector('audio.chapter-player-media')
  if (!player || !currentMedia() || !document.querySelector('.book-article audio[data-sync-src]')) return

  const close = player.querySelector('.chapter-player-close')
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'auto-follow'
  button.innerHTML = '<svg aria-hidden="true" viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M2 4h10M2 10h7M2 16h7M15 7v10m-3-3 3 3 3-3"/></svg><span></span>'
  close.before(button)
  close.parentElement.classList.add('has-follow')

  const key = 'xiangcaoshan.auto-follow.v1'
  let enabled = false
  try { enabled = localStorage.getItem(key) === 'on' } catch {}
  let held = false
  let cue = null
  let frame = 0
  let force = false
  let wasLong = false
  let lastCue = null
  let movingUntil = 0
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')

  const orb = document.createElement('button')
  orb.className = 'follow-orb'
  orb.type = 'button'
  orb.hidden = true
  orb.setAttribute('aria-label', '展开章节播放器')
  orb.innerHTML = '<svg aria-hidden="true" width="26" height="26" viewBox="0 0 26 26" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M3 11v4m5-8v12m5-16v20m5-15v10m5-7v4"/></svg>'
  const resume = document.createElement('button')
  resume.className = 'follow-resume'
  resume.type = 'button'
  resume.hidden = true
  resume.textContent = '回到跟读'
  player.append(orb, resume)
  const seek = player.querySelector('.chapter-player-seek')
  const inner = player.querySelector('.chapter-player-inner')
  const body = document.body
  const noMotion = () => reduced.matches
  let collapsing = false
  let collapseTimer
  let shrink

  function updateRing() {
    if (!orb.hidden) orb.style.setProperty('--played', seek.style.getPropertyValue('--chapter-played') || '0%')
  }

  function expand() {
    clearTimeout(collapseTimer)
    shrink?.cancel()
    collapsing = false
    orb.hidden = resume.hidden = true
    player.classList.remove('is-orb')
    body.classList.remove('follow-focus')
    body.classList.toggle('follow-tools', !player.hidden && enabled)
    close.setAttribute('aria-label', enabled ? '缩为跟读小球' : '收起章节播放器')
  }

  function minimize() {
    if (player.hidden || collapsing || !orb.hidden) return
    body.classList.remove('follow-tools')
    body.classList.toggle('follow-focus', !held)
    collapsing = true
    function finish() {
      const focused = inner.contains(document.activeElement)
      collapsing = false
      player.classList.add('is-orb')
      orb.hidden = false
      resume.hidden = !held
      updateRing()
      if (focused) orb.focus({preventScroll: true})
      schedule()
    }
    if (noMotion()) return finish()
    // Hide the header first. Transform the player without resizing the chapter on every frame.
    collapseTimer = setTimeout(() => {
      const rect = player.getBoundingClientRect()
      const dx = innerWidth - 42 - (rect.left + rect.width / 2)
      const dy = rect.height / 2 - 26
      shrink = player.animate([
        { transform: 'none', opacity: 1 },
        { transform: 'translate(' + dx + 'px,' + dy + 'px) scale(.16)', opacity: 0 }
      ], {duration: 200, easing: 'ease-in'})
      shrink.onfinish = finish
    }, 190)
  }

  orb.addEventListener('click', () => {
    expand()
    button.focus({preventScroll: true})
  })
  resume.addEventListener('click', () => {
    button.click()
    orb.focus({preventScroll: true})
  })
  close.addEventListener('click', event => {
    if (!enabled) return
    event.stopImmediatePropagation()
    minimize()
  }, true)
  function onMedia(name, handler) {
    for (const audio of document.querySelectorAll('.book-article audio.chapter-audio')) {
      audio.addEventListener(name, () => {
        if (audio.classList.contains('chapter-player-media')) handler(audio)
      })
    }
  }
  player.addEventListener('chapter-playback-failed', expand)
  function restartFollow() {
    if (!enabled) return
    held = false
    force = true
    movingUntil = 0
    lastCue = null
    render()
    minimize()
    schedule()
  }
  player.addEventListener('chapter-replay', restartFollow)
  document.addEventListener('chapter-audio-play-from', () => queueMicrotask(restartFollow))
  document.addEventListener('chapter-audio-progress', ({detail}) => {
    if (detail.type === 'complete') {
      listening = false
      cue = lastCue = null
      held = force = false
      render()
      expand()
    } else if (detail.type === 'clear') {
      cue = lastCue = null
    }
  })
  document.addEventListener('click', event => {
    if (enabled && !player.hidden && event.target.closest('.book-article')) minimize()
  })
  onMedia('error', expand)
  onMedia('timeupdate', updateRing)
  // A new recording starts with a play event even during continuous listening.
  // Preserve an expanded panel when seeking across the chapter's track boundaries.
  let listening = false
  onMedia('play', () => {
    if (!listening && enabled && !held) minimize()
    listening = true
  })
  onMedia('pause', audio => {
    if (audio.paused && !audio.ended) listening = false
  })

  function render() {
    player.toggleAttribute('data-following', enabled)
    resume.hidden = !held || orb.hidden
    if (!orb.hidden) body.classList.toggle('follow-focus', !held)
    button.setAttribute('aria-pressed', String(enabled && !held))
    button.toggleAttribute('data-held', held)
    button.querySelector('span').textContent = held ? '回到跟读' : '自动跟读'
    button.title = held ? '回到朗读段落并恢复滚动' : enabled ? '关闭自动跟读' : '随朗读自动滚动正文'
  }
  render()

  function move() {
    frame = 0
    const media = currentMedia()
    if (!enabled || held || collapsing || document.hidden || player.hidden ||
        document.body.classList.contains('book-menu-open') ||
        (!force && media.paused) || !cue?.element.classList.contains('audio-sync-active')) return
    const first = cue.element.getBoundingClientRect()
    // Legacy quotes can span multiple highlighted paragraphs.
    const quote = cue.element.parentElement
    let last = cue.element
    if (quote?.tagName === 'BLOCKQUOTE') {
      while (last.nextElementSibling?.classList.contains('audio-sync-active')) last = last.nextElementSibling
      if (quote.nextElementSibling?.classList.contains('audio-sync-active')) last = quote.nextElementSibling
    }
    const bottomEdge = last === cue.element ? first.bottom : last.getBoundingClientRect().bottom
    const rect = { top: first.top, bottom: bottomEdge, height: bottomEdge - first.top }
    const viewport = window.visualViewport
    const top = Math.max(viewport?.offsetTop || 0,
      document.querySelector('.book-header')?.getBoundingClientRect().bottom || 0) + 18
    const bottom = Math.min(player.getBoundingClientRect().top, innerHeight) - 22
    const space = bottom - top
    if (space < 60) return
    const long = rect.height > space
    const changed = lastCue !== cue
    lastCue = cue
    wasLong = long
    const explicit = force
    force = false
    let delta = rect.top - top
    if (long) {
      // Only paragraph timing is known. Advance in overlapping screens, never word by word.
      const elapsed = (media.currentTime - cue.start) / Math.max(0.01, cue.end - cue.start)
      const point = rect.height * Math.max(0, Math.min(1, elapsed))
      if (!explicit && !changed && performance.now() < movingUntil) return
      if (!explicit && !changed && delta + point >= 0 && delta + point < space * 0.85) return
      delta += Math.min(rect.height - space, Math.max(0, point - space * 0.25))
    } else {
      if (!explicit && rect.top >= top && rect.bottom <= bottom) return
      delta -= Math.min(space * 0.16, (space - rect.height) / 2)
    }
    if (Math.abs(delta) < 2) return
    const instant = noMotion()
    movingUntil = instant ? 0 : performance.now() + 750
    window.scrollTo({ top: Math.max(0, scrollY + delta), behavior: instant ? 'instant' : 'smooth' })
  }

  function schedule() {
    if (enabled && !held && !frame) frame = requestAnimationFrame(move)
  }
  button.addEventListener('click', () => {
    enabled = held || !enabled
    held = false
    force = enabled
    try { localStorage.setItem(key, enabled ? 'on' : 'off') } catch {}
    render()
    if (enabled) minimize()
    else expand()
    schedule()
  })
  document.addEventListener('reading-cue', event => {
    cue = event.detail
    schedule()
  })
  onMedia('playing', schedule)
  onMedia('seeked', () => {
    movingUntil = 0
    schedule()
  })
  onMedia('timeupdate', media => {
    if (wasLong && !media.paused) schedule()
  })
  document.addEventListener('visibilitychange', schedule)
  window.addEventListener('resize', schedule)
  new MutationObserver(() => {
    if (player.hidden) expand()
    else schedule()
  }).observe(player, { attributes: true, attributeFilter: ['hidden'] })

  // Track intentional reading gestures, not scroll events generated by following.
  function hold(event) {
    if (!enabled || held || player.hidden || player.contains(event.target) ||
        document.body.classList.contains('book-menu-open')) return
    if (performance.now() < movingUntil) window.scrollTo({ top: scrollY, behavior: 'instant' })
    held = true
    force = false
    render()
    minimize()
  }
  document.addEventListener('wheel', hold, { passive: true })
  document.addEventListener('touchmove', hold, { passive: true })
  document.addEventListener('keydown', event => {
    if (event.target.closest('input,textarea,select,button,[contenteditable]')) return
    if (['ArrowUp','ArrowDown','PageUp','PageDown','Home','End',' '].includes(event.key)) hold(event)
  })
})
