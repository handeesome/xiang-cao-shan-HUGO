(() => {
  // Enhance the original links in place. Without JS the entire directory stays usable.
  for (const list of document.querySelectorAll('[data-directory]')) {
    const rows = Array.from(list.children)
    if (rows.length < 12) continue
    const tools = document.createElement('div')
    tools.className = 'chapter-find'
    const count = document.createElement('span')
    count.setAttribute('role', 'status')
    const input = document.createElement('input')
    input.type = 'search'
    input.placeholder = '查找章节或分卷'
    input.setAttribute('aria-label', input.placeholder)
    const normalize = value => value.normalize('NFKC').toLowerCase().replace(/[\s\p{P}]+/gu, '')
    const titles = rows.map(row => normalize(row.textContent))
    const filter = () => {
      const term = normalize(input.value)
      let results = 0
      rows.forEach((row, index) => {
        row.hidden = !titles[index].includes(term)
        if (!row.hidden) results++
      })
      count.textContent = results ? (term ? results + ' / ' : '共 ') + rows.length + ' 项' : '没有匹配项'
    }
    input.addEventListener('input', filter)
    input.addEventListener('keydown', event => {
      if (event.key === 'Escape' && !event.isComposing) {
        input.value = ''
        filter()
      }
    })
    tools.append(count, input)
    list.before(tools)
    filter()
  }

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
