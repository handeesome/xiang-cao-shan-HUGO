import React, { useEffect, useLayoutEffect, useState } from "react"
import { createRoot } from "react-dom/client"
import { createPortal } from "react-dom"
import { Button } from "@base-ui/react/button"
import { Input } from "@base-ui/react/input"
import { ArrowUpDown, Bookmark, ChevronDown, CircleUserRound, LayoutGrid, List, Search } from "lucide-react"

const shelf = document.querySelector(".book-shelf--library")
const heading = document.getElementById("home-books-title")
const params = new URLSearchParams(location.search)
const collator = new Intl.Collator("zh-CN")
const normalize = text => text.normalize("NFKC").toLowerCase().replace(/[\s\p{P}]+/gu, "")
// Keep Hugo's links, responsive images and reading-progress listeners intact.
const books = Array.from(shelf.querySelectorAll(".book-cover"), node => {
  const {title, author} = node.dataset
  const id = node.querySelector("a").pathname
  const image = node.querySelector("img")
  return { node, title, author, id, image, sizes: image?.sizes, search: normalize(title + author) }
})
const authors = [...new Set(books.map(book => book.author))].sort(collator.compare)
const sorts = {default:"默认排序", title:"按书名", authorTitle:"按作者和书名", groupByAuthor:"按作者分组"}
const settingsKey = "xiangcaoshan.bookshelf.v1"
const savedKey = "xiangcaoshan.bookmarks.v1"
function read(key) {
  try { return JSON.parse(localStorage.getItem(key)) } catch { return null }
}
function write(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)) } catch {}
}
function preferences() {
  const data = read(settingsKey)
  return {
    mode: Object.hasOwn(sorts, data?.mode) ? data.mode : "default",
    selectedAuthor: authors.includes(data?.selectedAuthor) ? data.selectedAuthor : "all",
    listView: data?.listView === true
  }
}
function bookmarks() {
  const saved = read(savedKey) ?? read("ui-preview.bookmarks")
  return Array.isArray(saved) ? saved : []
}

function Tool({label, children, ...props}) {
  return <Button title={label} aria-label={label} className="site-icon" {...props}>{children}</Button>
}
function Filter({label, value, options, icon, onChange}) {
  return <label className="shelf-filter">
    {icon}<span>{options[value]}</span><ChevronDown/>
    <select aria-label={label} value={value} onChange={event => onChange(event.target.value)}>
      {Object.entries(options).map(([key, name]) => <option value={key} key={key}>{name}</option>)}
    </select>
  </label>
}
function Library() {
  const [options, setOptions] = useState(() => {
    const initial = preferences()
    // A search from another section should span the whole library.
    if (params.get("q") || params.get("saved") === "1") initial.selectedAuthor = "all"
    return initial
  })
  const [saved, setSaved] = useState(bookmarks)
  const [only, setOnly] = useState(params.get("saved") === "1")
  const [query, search] = useState(params.get("q") || "")
  const [notice, announce] = useState("")
  const { mode, selectedAuthor, listView } = options
  useEffect(() => {
    const url = new URL(location.href)
    if (query) url.searchParams.set("q", query)
    else url.searchParams.delete("q")
    if (only) url.searchParams.set("saved", "1")
    else url.searchParams.delete("saved")
    if (url.href !== location.href) history.replaceState(history.state, "", url)
  }, [only, query])
  const update = patch => {
    const next = {...options, ...patch}
    setOptions(next)
    write(settingsKey, next)
  }
  const toggle = book => {
    const remove = saved.includes(book.id)
    const next = remove ? saved.filter(id => id !== book.id) : [...saved, book.id]
    setSaved(next)
    write(savedKey, next)
    announce((remove ? "已取消收藏" : "已收藏") + "《" + book.title + "》")
  }
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => announce(""), 1700)
    return () => clearTimeout(timer)
  }, [notice])
  useEffect(() => {
    const refresh = event => {
      if (event.type === "pageshow" && !event.persisted) return
      if (!event.key || event.key === savedKey) setSaved(bookmarks())
      if (!event.key || event.key === settingsKey) setOptions(preferences())
    }
    window.addEventListener("pageshow", refresh)
    window.addEventListener("storage", refresh)
    return () => {
      window.removeEventListener("pageshow", refresh)
      window.removeEventListener("storage", refresh)
    }
  }, [])
  function reset(favorites = false) {
    announce("")
    search("")
    setOnly(favorites)
    update({selectedAuthor:"all"})
  }
  const clearFilters = () => {
    reset()
    document.querySelector(".site-search input").focus()
  }
  const term = normalize(query)
  const matches = books.filter(book =>
    (!only || saved.includes(book.id)) &&
    (selectedAuthor === "all" || selectedAuthor === book.author) &&
    book.search.includes(term)
  )
  useLayoutEffect(() => {
    const group = mode === "groupByAuthor" && new Set(matches.map(book => book.author)).size > 1
    if (mode !== "default") matches.sort((a,b) =>
      (mode !== "title" && collator.compare(a.author,b.author)) || collator.compare(a.title,b.title)
    )
    const lostFocus = shelf.contains(document.activeElement)
    const fragment = document.createDocumentFragment()
    let previous
    for (const book of matches) {
      if (group && previous !== book.author) {
        const label = document.createElement("h3")
        label.className = "book-author-group"
        label.textContent = book.author
        fragment.append(label)
      }
      previous = book.author
      if (book.image) book.image.sizes = listView ? "56px" : book.sizes
      fragment.append(book.node)
    }
    shelf.classList.toggle("book-shelf--list", listView)
    shelf.replaceChildren(fragment)
    if (lostFocus) document.querySelector("#shelf-saved button").focus({preventScroll:true})
    heading.querySelector("span").textContent = only ? "我的收藏" : term ? "搜索结果" : selectedAuthor === "all" ? "全部书籍" : "作者作品"
    heading.querySelector("small").textContent = matches.length + " 本"
    document.body.classList.toggle("shelf-focused", !!term || only)
  }, [mode, selectedAuthor, listView, term, only, only ? saved : null])

  return <>
    {createPortal(<div className="site-search" role="search">
      <Search/>
      <Input type="search" aria-label="搜索书名或作者" placeholder="搜索书名或作者"
        value={query} onChange={event => search(event.target.value)}
        onKeyDown={event => {
          if (event.key === "Escape") search("")
          if (event.key === "Enter" && !event.nativeEvent.isComposing) {
            const result = shelf.querySelector("a") || document.querySelector(".shelf-empty button")
            result?.focus()
          }
        }}/>
      {!query && <kbd>/</kbd>}
    </div>, document.getElementById("shelf-search"))}
    {createPortal(<Tool label="我的收藏" aria-pressed={only} onClick={() => reset(!only)}>
      <Bookmark fill={only ? "currentColor" : "none"}/>
    </Tool>, document.getElementById("shelf-saved"))}
    {createPortal((term || only || selectedAuthor !== "all") &&
      <Button className="text-action" onClick={clearFilters}>清除筛选</Button>,
      document.getElementById("shelf-reset"))}
    <Filter label="按作者筛选" icon={<CircleUserRound/>} value={selectedAuthor}
      options={{all:"全部作者", ...Object.fromEntries(authors.map(name => [name,name]))}}
      onChange={selectedAuthor => update({selectedAuthor})}/>
    <Filter label="书架排序" icon={<ArrowUpDown/>} value={mode} options={sorts} onChange={mode => update({mode})}/>
    <div className="shelf-views" role="group" aria-label="书架视图">
      <Tool label="网格视图" aria-pressed={!listView} onClick={() => update({listView:false})}><LayoutGrid/></Tool>
      <Tool label="列表视图" aria-pressed={listView} onClick={() => update({listView:true})}><List/></Tool>
    </div>
    {books.map(book => {
      const active = saved.includes(book.id)
      return createPortal(<Tool label={(active ? "取消收藏" : "收藏")+"《"+book.title+"》"}
        aria-pressed={active} onClick={() => toggle(book)}>
        <Bookmark fill={active ? "currentColor" : "none"}/>
      </Tool>, book.node, book.id)
    })}
    {createPortal(<>
      {!matches.length && <div className="shelf-empty">
        <p>{only && !saved.length ? "点书名旁的书签，收藏想读的书。" : "没有找到匹配的书籍，试试其他书名或作者。"}</p>
        <Button onClick={clearFilters}>查看全部书籍</Button>
      </div>}

    </>, document.getElementById("shelf-feedback"))}
    {createPortal(<div className="shelf-notice" role="status">{notice}</div>, document.body)}
  </>
}
document.addEventListener("DOMContentLoaded", () => {
  createRoot(document.getElementById("shelf-controls")).render(<Library/>)
})
