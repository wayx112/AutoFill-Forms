/**
 * 全站統一膠囊下拉選單面板（還原 v2.22.1 UiKit.html 的 .dd-menu）：
 * 攔截所有 <select>（支援 <optgroup> 與 React controlled select）以圓角膠囊浮動面板呈現，附 ✓ 勾選與平滑進場動畫。
 */
export function initPillDropdown() {
  if (typeof document === 'undefined' || (window as unknown as { __afDdInit?: boolean }).__afDdInit) {
    return
  }
  ;(window as unknown as { __afDdInit?: boolean }).__afDdInit = true

  interface OptItem {
    idx: number
    text: string
    disabled: boolean
    selected: boolean
    isGroup?: boolean
  }

  let cur: HTMLSelectElement | null = null
  let menu: HTMLDivElement | null = null
  let items: OptItem[] = []
  let els: HTMLDivElement[] = []
  let hl = -1
  let uid = 0

  const nativeValSetter = Object.getOwnPropertyDescriptor(
    HTMLSelectElement.prototype,
    'value',
  )?.set

  function collectItems(sel: HTMLSelectElement): OptItem[] {
    const out: OptItem[] = []
    let optIdx = 0
    Array.from(sel.children).forEach((child) => {
      if (child.tagName === 'OPTGROUP') {
        const grp = child as HTMLOptGroupElement
        if (grp.label) {
          out.push({ idx: -1, text: grp.label, disabled: true, selected: false, isGroup: true })
        }
        Array.from(grp.children).forEach((o) => {
          const opt = o as HTMLOptionElement
          out.push({
            idx: optIdx,
            text: opt.text,
            disabled: opt.disabled || grp.disabled,
            selected: optIdx === sel.selectedIndex,
          })
          optIdx++
        })
      } else if (child.tagName === 'OPTION') {
        const opt = child as HTMLOptionElement
        out.push({
          idx: optIdx,
          text: opt.text,
          disabled: opt.disabled,
          selected: optIdx === sel.selectedIndex,
        })
        optIdx++
      }
    })
    return out
  }

  function paint() {
    els.forEach((el, k) => el.classList.toggle('hl', k === hl))
    if (cur && els[hl]) cur.setAttribute('aria-activedescendant', els[hl].id)
    else if (cur) cur.removeAttribute('aria-activedescendant')
    els[hl]?.scrollIntoView({ block: 'nearest' })
  }

  function place() {
    if (!cur || !menu) return
    // 選單只是一格右邊的箭頭時（data-dd），面板對齊整格
    const r = (cur.closest('[data-dd]') ?? cur).getBoundingClientRect()
    const vw = document.documentElement.clientWidth
    const vh = window.innerHeight
    const below = vh - r.bottom - 8
    const above = r.top - 8
    const room = Math.max(below, above)
    menu.style.maxHeight = `${Math.max(160, Math.min(340, room))}px`
    menu.style.width = `${Math.max(r.width, 160)}px`
    const h = menu.offsetHeight
    const top = below >= h || below >= above ? r.bottom + 6 : Math.max(8, r.top - h - 6)
    menu.style.top = `${top}px`
    menu.style.left = `${Math.max(8, Math.min(r.left, vw - menu.offsetWidth - 8))}px`
  }

  function close(refocus: boolean) {
    if (!cur) return
    const s = cur
    cur = null
    if (menu) {
      menu.remove()
      menu = null
    }
    els = []
    items = []
    hl = -1
    s.removeAttribute('aria-expanded')
    s.removeAttribute('aria-activedescendant')
    s.removeAttribute('aria-controls')
    if (refocus) s.focus({ preventScroll: true })
  }

  function choose(k: number) {
    const it = items[k]
    const sel = cur
    if (!it || it.disabled || it.idx < 0 || !sel) return
    const nextVal = sel.options[it.idx]?.value ?? ''
    const changed = sel.selectedIndex !== it.idx
    close(true)
    if (changed) {
      if (nativeValSetter) nativeValSetter.call(sel, nextVal)
      else sel.selectedIndex = it.idx
      sel.dispatchEvent(new Event('input', { bubbles: true }))
      sel.dispatchEvent(new Event('change', { bubbles: true }))
    }
  }

  function open(sel: HTMLSelectElement) {
    if (sel.disabled || sel.multiple || sel.size > 1) return
    if (cur !== sel) {
      close(false)
      cur = sel
      menu = document.createElement('div')
      menu.className = 'dd-menu'
      menu.setAttribute('role', 'listbox')
      menu.id = `dd-${++uid}`
      document.body.appendChild(menu)
      sel.setAttribute('aria-expanded', 'true')
      sel.setAttribute('aria-haspopup', 'listbox')
      sel.setAttribute('aria-controls', menu.id)
    }
    items = collectItems(sel)
    if (!items.length || !menu) {
      close(false)
      return
    }
    menu.innerHTML = ''
    els = []
    items.forEach((it, k) => {
      const d = document.createElement('div')
      d.id = `${menu!.id}-${k}`
      if (it.isGroup) {
        d.className = 'dd-grp'
        d.textContent = it.text
      } else {
        d.className = 'dd-opt'
        d.setAttribute('role', 'option')
        d.setAttribute('aria-selected', it.selected ? 'true' : 'false')
        if (it.disabled) d.setAttribute('aria-disabled', 'true')
        d.dataset.k = String(k)
        d.textContent = it.text || '\u00a0'
      }
      els.push(d)
      menu!.appendChild(d)
    })
    hl = Math.max(
      0,
      items.findIndex((it) => it.selected && !it.disabled),
    )
    place()
    paint()
  }

  function step(dir: 1 | -1) {
    const n = items.length
    if (!n) return
    for (let i = 0; i < n; i++) {
      hl = hl < 0 ? (dir > 0 ? 0 : n - 1) : (hl + dir + n) % n
      if (!items[hl]?.disabled) break
    }
  }

  document.addEventListener(
    'mousedown',
    (e) => {
      const t = e.target as HTMLElement | null
      if (!t) return
      if (menu && menu.contains(t)) {
        e.preventDefault()
        const d = t.closest<HTMLElement>('.dd-opt')
        if (d && d.getAttribute('aria-disabled') !== 'true') choose(Number(d.dataset.k))
        return
      }
      const s = t.closest<HTMLSelectElement>('select')
      if (s && !s.disabled && !s.multiple && s.size <= 1) {
        if (e.button !== 0) return
        e.preventDefault()
        if (cur === s) close(true)
        else {
          open(s)
          s.focus({ preventScroll: true })
        }
        return
      }
      if (cur) close(false)
    },
    true,
  )

  document.addEventListener(
    'keydown',
    (e) => {
      if (!cur) {
        const s = document.activeElement
        if (
          s &&
          s.tagName === 'SELECT' &&
          (e.key === ' ' || e.key === 'Enter' || e.key === 'ArrowDown' || e.key === 'ArrowUp')
        ) {
          e.preventDefault()
          open(s as HTMLSelectElement)
        }
        return
      }
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation() // 只關選單，不要連外面的視窗也一起關
        close(true)
      } else if (e.key === 'ArrowDown') {
        e.preventDefault()
        step(1)
        paint()
      } else if (e.key === 'ArrowUp') {
        e.preventDefault()
        step(-1)
        paint()
      } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        choose(hl)
      } else if (e.key === 'Tab') {
        close(false)
      }
    },
    true,
  )

  window.addEventListener('resize', () => {
    if (cur) place()
  })
  window.addEventListener(
    'scroll',
    (e) => {
      if (cur && menu && e.target !== menu && !(e.target instanceof Node && menu.contains(e.target))) {
        close(false)
      }
    },
    true,
  )
}
