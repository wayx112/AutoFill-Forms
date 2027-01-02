import { useState } from 'react'
import { same } from './merge'

/**
 * 視窗開著時，那一筆換成了較新的版本：自己沒動過的欄位跟著換，改過的留著。
 * fields 每一項是［從資料取出這一欄、畫面上目前的值、設定它］。
 */
export function useRebase<T extends { rev?: string }>(now: T, fields: [(x: T) => unknown, unknown, (v: never) => void][]) {
  const [was, setWas] = useState(now)
  if (now.rev === was.rev) return
  setWas(now)
  for (const [of, mine, set] of fields) if (same(of(was), mine) && !same(of(now), mine)) set(of(now) as never)
}
