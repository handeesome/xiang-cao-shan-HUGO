(() => {
  document.addEventListener('keydown', event => {
    if (event.key !== '/' || event.ctrlKey || event.altKey || event.metaKey ||
        event.target.closest('input,textarea,select,[contenteditable]') ||
        document.querySelector('dialog[open],.book-menu-open')) return
    const search = document.querySelector('.site-search input')
    if (!search?.getClientRects().length) return
    event.preventDefault()
    search.focus()
  })
})()
