(() => {
  const form = document.querySelector('.site-search')
  const input = form?.querySelector('input')
  const app = document.getElementById('music-app')
  const normalize = s => s.normalize('NFKC').toLowerCase().replace(/[\s\p{P}]+/gu,'')
  const results = document.createElement('section')
  results.className = 'local-results'
  results.hidden = true
  const status = document.createElement('p')
  status.setAttribute('role','status')
  const list = document.createElement('div')
  results.append(status,list)
  const toolbar = document.querySelector('.music-toolbar')
  const family = document.querySelector('.family-books')
  const rows = [...document.querySelectorAll('.family-list li')]
  const anchor = toolbar || app || family
  if (!input || !anchor) return
  anchor.before(results)
  const matches = text => normalize(text).includes(normalize(input.value))

  let library
  async function songs() {
    const res = await fetch('/.netlify/functions/music-library?index=1')
    if (!res.ok) throw Error()
    const { groups, pageSize } = await res.json()
    const values = []
    const folders = new Set()
    for (const { folder, names } of groups) {
      let path = ''
      for (const name of folder.split('/').filter(Boolean)) {
        path += name + '/'
        if (folders.has(path)) continue
        folders.add(path)
        values.push([name, '进入歌集 ›', { folder: path }])
      }
      names.forEach((name, i) => {
        const page = Math.floor(i / pageSize) + 1
        values.push([name.replace(/\.mp4$/i, ''), folder.slice(0, -1) || '诗歌',
          { v: folder + name, folder, page, sort: 'numeric' }])
      })
    }
    return values
  }
  let sequence=0
  async function search() {
    const seq=++sequence
    const active=!!normalize(input.value)
    if(!app) {
      const all=!active || matches(family.querySelector('h2').textContent)
      for(const row of rows) row.hidden=!all&&!matches(row.textContent)
      results.hidden=rows.some(row=>!row.hidden)
      status.textContent='没有找到匹配的童书或章节。'
      return
    }
    results.hidden=!active
    if(toolbar) toolbar.hidden=active
    app.hidden=active
    if(!active) return
    app.querySelector('video')?.pause()
    status.textContent='正在搜索…'
    list.replaceChildren()
    try {
      const entries=await (library ||= songs())
      if(sequence!==seq) return
      for(const [title,label,params] of entries) {
        if(!matches(title)) continue
        const link=document.createElement('a')
        link.href='/music/?'+new URLSearchParams(params)
        const small=document.createElement('small')
        small.textContent=label
        link.append(title,small)
        list.append(link)
      }
      status.textContent=list.children.length?'搜索结果':'没有找到匹配的诗歌或歌集。'
    } catch {
      library=null
      if(seq===sequence) status.textContent='诗歌目录加载失败，请按回车重试。'
    }
  }
  input.addEventListener('input',search)
  input.addEventListener('keydown',e=>{
    if(e.key==='Escape'){ input.value=''; search() }
  })
  form.addEventListener('submit',async e=>{
    e.preventDefault()
    await search()
    const first=app?list.querySelector('a'):family.querySelector('li:not([hidden]) a')
    ;(first || status).scrollIntoView({block:'center'})
    first?.focus({preventScroll:true})
  })
  window.addEventListener('pageshow',search)
})()
