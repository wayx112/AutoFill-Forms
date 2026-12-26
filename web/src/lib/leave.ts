/** 填到一半、還沒存時，按選單離開要先問。填寫頁登記要怎麼問，換頁的人用 leaveTo 包起來 */
let ask: ((go: () => void) => void) | null = null

export const askBeforeLeave = (fn: typeof ask) => void (ask = fn)
export const leaveTo = (go: () => void) => (ask ? ask(go) : go())
