import { setSession } from '@/api/client'
import { handle, loginAs, PEOPLE, session } from './backend'

/** 示範版不寫進瀏覽器的儲存空間：重新整理就還原，在不給用儲存空間的預覽視窗裡也能開。 */
function memoryStorage() {
  const mem: Record<string, string> = Object.create({
    getItem(this: Record<string, string>, k: string) {
      return this[k] ?? null
    },
    setItem(this: Record<string, string>, k: string, v: string) {
      this[k] = v
    },
    removeItem(this: Record<string, string>, k: string) {
      delete this[k]
    },
  })
  try {
    const prefs = window.localStorage.getItem('rf_prefs')
    if (prefs) mem.rf_prefs = prefs
  } catch {
    /* 讀不到就用預設 */
  }
  // 給人看 Liquid Glass 用的示範版：VITE_SKIN=glass npm run demo
  const skin = import.meta.env.VITE_SKIN
  if (skin && !mem.rf_prefs) mem.rf_prefs = JSON.stringify({ skin })
  Object.defineProperty(window, 'localStorage', { value: mem, configurable: true })
}

/** 示範版：攔下 API 呼叫交給假後端，頁首上方加一條「這是示範版」和換人看的選單。 */
export function installDemo(remount: () => void) {
  memoryStorage()
  const real = window.fetch.bind(window)
  window.fetch = async (input, init) => {
    if (init?.method !== 'POST' || typeof init.body !== 'string') return real(input, init)
    const { fn, args } = JSON.parse(init.body) as { fn: string; args: unknown[] }
    return new Response(JSON.stringify(await handle(fn, args)))
  }
  setSession(session())

  const bar = document.createElement('div')
  bar.className = 'demo-bar'
  bar.setAttribute('role', 'region')
  bar.setAttribute('aria-label', '示範版工具列，不屬於系統畫面')
  bar.innerHTML = '<span>示範版，資料都是假的，重新整理會還原</span><label>現在是 <select></select></label>'
  const sel = bar.querySelector('select')!
  PEOPLE.forEach((p) => sel.add(new Option(p.says, p.id)))
  sel.onchange = () => {
    loginAs(sel.value)
    setSession(session())
    window.location.hash = 'todo'
    remount()
  }
  document.body.prepend(bar)
}
