import { apiCall } from './client'

/** 還原：把某一次修改改回去。後端見 apps-script/Undo.gs；boot.features.undo 才有。 */

export interface UndoInfo {
  id: string
  at: string
  by: string
  act: string
  target: string
  /** 會改回什麼：「項目：「現在」→「改回」」；later＝那一次之後又被改過 */
  lines: { text: string; later: boolean }[]
  /** 列不下的還有幾處 */
  more: number
  notes: string[]
  /** 不能還原的原因；可以的話是空字串 */
  why: string
  rev: string
}

/** 一份紀錄的一次修改 */
export interface RecordChange {
  id: string
  at: string
  by: string
  act: string
  what: string
  /** 已經還原過 */
  done: boolean
  /** 自己有沒有權限還原 */
  can: boolean
}

export const undoInfo = (id: string) => apiCall<UndoInfo>('undoInfo', id)

/** retime＝每日提醒的時間被改回來了，排程要另外換 */
export const undoChange = (id: string, rev: string) => apiCall<{ retime?: boolean }>('undoChange', { id, rev })

/** 管理頁最近一次還沒還原的修改。id 空的＝沒有；skip＝比它新、但沒有留下修改前內容的那一次 */
export interface LastChange {
  id: string
  skip: { at: string; act: string } | null
}
export const lastChange = (area: string) => apiCall<LastChange>('lastChange', area)

export const recordChanges = (recId: string) => apiCall<RecordChange[]>('recordChanges', recId)
