import { storage } from '@/api/client'
import type { RecordData } from '@/schemas/formSchema'

/**
 * 填到一半、還沒存的內容，只留在這台裝置，24 小時內可以接著填。
 * 填寫頁（RecordView）負責存和放回來，清單用 localDrafts 標出哪幾張有。
 */
export interface Kept {
  data: RecordData
  at: number
  /** 開始填的時候後端的內容，才知道哪些格子是自己改的 */
  base?: RecordData
  /** 哪一張表；已經有紀錄編號的，從 key 看不出來 */
  no?: string
}

/** 清單上的標示。後端存過的叫「草稿」，兩種要分得出來 */
export const UNSAVED = '有草稿，還沒存'

const DAY_MS = 86_400_000
export const isFresh = (k: Kept) => Date.now() - k.at < DAY_MS

interface Which {
  /** 紀錄編號；還沒存過的沒有 */
  id?: string
  no: string
  cycle?: string
  label?: string
}
const nameOf = (r: Which) => r.id || [r.no, r.cycle, r.label].join('/')
export const draftKey = (who: string, r: Which) => `rf_d_${who}_${nameOf(r)}`

export function localDrafts(who: string) {
  const pre = `rf_d_${who}_`
  const all = new Map<string, Kept>()
  try {
    for (const k of Object.keys(localStorage)) {
      const v = k.startsWith(pre) ? storage.get<Kept>(k) : null
      if (v && isFresh(v)) all.set(k.slice(pre.length), v)
    }
  } catch {
    /* 瀏覽器不給用儲存空間，就當作沒有 */
  }
  return {
    count: all.size,
    /** 這一份有沒有 */
    of: (r: Which) => all.get(nameOf(r)),
    /** 這張表的任何一份有沒有 */
    ofForm: (no: string) => [...all].some(([k, v]) => v.no === no || k.startsWith(`${no}/`)),
  }
}
