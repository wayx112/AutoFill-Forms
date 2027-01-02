/** 「負責單位」「督促協助單位」和指定同仁這幾欄的文字拆成一個一個 */
export function splitToks(s: string): string[] {
  return String(s || '')
    .split(/[、,，/／\n]+/)
    .map((x) => x.trim())
    .filter(Boolean)
}

/** 與職務負責人同步的職稱清洗：去除「個人卷宗NO-xx」、括號備註與非職稱字樣 */
export function cleanTitle(s: string): string {
  const t = String(s || '')
    .replace(/個人卷宗.*$/g, '')
    .replace(/NO-?\d+/gi, '')
    .replace(/[？?（(][^）)]*[）)]/g, '')
    .replace(/[？?（）()]/g, '')
    .replace(/總表未列|簽到對象/g, '')
    .replace(/\s+/g, '')
    .trim()
  if (!t || /^(-|—|無)$/.test(t)) return ''
  return t
}

export function parseUnitList(s: string): string[] {
  const out: string[] = []
  splitToks(s).forEach((raw) => {
    const c = cleanTitle(raw)
    if (c && !out.includes(c)) out.push(c)
  })
  return out
}
