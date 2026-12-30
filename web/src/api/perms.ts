import { apiCall } from './client'

/** 職位權限：讀寫都集中在這裡。後端只讓系統管理員呼叫。 */
export interface Perm {
  key: string
  group: string
  label: string
  /** 要先有這一項才能開 */
  needs?: string
  /** 只有系統管理員能有，不能改 */
  locked?: boolean
}

export interface Role {
  /** 存檔用的代號；職務前面有「職務：」 */
  name: string
  /** 是職務的話，這裡是職務名稱 */
  duty?: string
  /** 1 填寫者、2 副主任、3 主任、4 管理員、5 系統管理員、0 職務 */
  level: number
  people?: number
  /** 固定全開，避免把自己鎖在外面 */
  locked?: boolean
}

/** 職位名稱 → 有的權限 */
export type Grant = Record<string, string[]>

export interface PermsPage {
  /** 存檔時要送回去，後端才知道中間有沒有別人改過 */
  rev: string
  roles: Role[]
  items: Perm[]
  grant: Grant
  defaults: Grant
}

/* 後端還沒接上時，用這份讓畫面可以看、可以試（第四個值是預設從哪個等級開始有） */
const p = (key: string, group: string, label: string, lv: number, needs?: string, locked?: boolean) => ({
  key,
  group,
  label,
  lv,
  needs,
  locked,
})
const ITEMS = [
  p('forms.fill', '表單與紀錄', '填寫自己負責的表單', 1),
  p('records.export', '表單與紀錄', '輸出 PDF／Word', 1),
  p('forms.viewAll', '表單與紀錄', '查看全部表單與紀錄', 3),
  p('forms.fillAll', '表單與紀錄', '填寫全部表單（代填）', 3, 'forms.viewAll'),
  p('records.editAny', '表單與紀錄', '修改待複核、已核可的紀錄', 5, 'forms.viewAll'),
  p('records.deleteAny', '表單與紀錄', '刪除別人未核可的紀錄', 5, 'forms.viewAll'),
  p('records.old', '表單與紀錄', '查看以前的紀錄', 3),
  p('records.folder', '表單與紀錄', '打開表單的雲端資料夾', 2),
  p('review.do', '審核', '審核自己督促的表單', 2),
  p('review.coedit', '審核', '審核時代為修改', 2, 'review.do'),
  p('review.all', '審核', '審核全部表單', 3, 'review.do'),
  p('review.historyAll', '審核', '查看全部審核紀錄', 3, 'review.do'),
  p('review.campuses', '審核', '看和審核其他院區的資料', 4, 'review.do'),
  p('review.self', '審核', '審核自己填寫的紀錄', 4, 'review.do'),
  p('review.check', '審核', '複核', 4, 'review.do'),
  p('review.bulk', '審核', '一鍵審核（一次核可多份）', 2, 'review.do'),
  p('overview.view', '總覽', '查看總覽', 3),
  p('staff.view', '管理', '查看人員', 5),
  p('staff.edit', '管理', '新增、修改人員', 5, 'staff.view'),
  p('staff.password', '管理', '重設別人的密碼', 5, 'staff.edit'),
  p('duties.manage', '管理', '管理職務負責人', 5),
  p('forms.manage', '管理', '管理表單設定', 5),
  p('forms.delete', '管理', '刪除表單項次', 5, 'forms.manage'),
  p('logs.view', '管理', '查看操作紀錄', 5),
  p('settings.manage', '管理', '管理系統設定', 5),
  p('perms.manage', '管理', '管理職位權限與資料庫連線', 5, undefined, true),
]

export function samplePerms(): PermsPage {
  const roles = ['填寫者', '副主任', '主任', '管理員', '系統管理員'].map((name, i) => ({ name, level: i + 1, locked: i === 4 }))
  const all = () =>
    Object.fromEntries(roles.map((r) => [r.name, ITEMS.filter((x) => r.level >= x.lv).map((x) => x.key)]))
  return { rev: '', roles, items: ITEMS.map(({ lv: _lv, ...x }) => x), grant: all(), defaults: all() }
}

export const loadPerms = async (connected: boolean) => (connected ? apiCall<PermsPage>('getPerms') : samplePerms())

const same = (a: string[] = [], b: string[] = []) => a.length === b.length && a.every((k) => b.includes(k))

/** 只送有改的職位，每個送完整清單；不能改的職位和項目不送 */
export function changedGrant(page: PermsPage, next: Grant): Grant {
  const fixed = new Set(page.items.filter((x) => x.locked).map((x) => x.key))
  return Object.fromEntries(
    page.roles
      .filter((r) => !r.locked && !same(next[r.name], page.grant[r.name]))
      .map((r) => [r.name, next[r.name].filter((k) => !fixed.has(k))]),
  )
}

export const savePerms = (page: PermsPage, next: Grant) =>
  apiCall<PermsPage>('savePerms', { rev: page.rev, grant: changedGrant(page, next) })

/** 開一項會連上層一起開，關一項會連下層一起關；回傳一起變動的項目 */
export function togglePerm(items: Perm[], list: string[], key: string, on: boolean): { next: string[]; also: string[] } {
  const g = new Set(list)
  const also: string[] = []
  if (on) {
    g.add(key)
    let cur = items.find((x) => x.key === key)
    while (cur?.needs) {
      const up = items.find((x) => x.key === cur!.needs)
      if (up && !g.has(up.key)) {
        g.add(up.key)
        also.push(up.label)
      }
      cur = up
    }
  } else {
    const off = (k: string) => {
      g.delete(k)
      items
        .filter((x) => x.needs === k && g.has(x.key))
        .forEach((x) => {
          also.push(x.label)
          off(x.key)
        })
    }
    off(key)
  }
  return { next: items.filter((x) => g.has(x.key)).map((x) => x.key), also }
}

/** 換成後端最新的一份，還沒存的勾選照樣套上去（上下層一起開關的規則也照走） */
export function rebaseGrant(from: PermsPage, mine: Grant, to: PermsPage): Grant {
  return Object.fromEntries(
    to.roles.map(({ name }) => {
      const was = from.grant[name] || []
      const now = mine[name] || was
      const flips = to.items.filter((x) => was.includes(x.key) !== now.includes(x.key))
      // 先關再開：關上層會連下層一起關，自己另外打開的才不會被關掉
      const list = [...flips.filter((x) => !now.includes(x.key)), ...flips.filter((x) => now.includes(x.key))].reduce(
        (l, x) => togglePerm(to.items, l, x.key, now.includes(x.key)).next,
        to.grant[name] || [],
      )
      return [name, list]
    }),
  )
}

/** 管理頁的每個分頁要有哪個權限才看得到 */
export const ADMIN_PERMS = {
  perm: 'perms.manage',
  staff: 'staff.view',
  duties: 'duties.manage',
  forms: 'forms.manage',
  settings: 'settings.manage',
  log: 'logs.view',
} as const

/** 這個職位看得到的主選單 */
export function menusOf(list: string[]): { label: string; on: boolean }[] {
  const has = (k: string) => list.includes(k)
  return [
    { label: '首頁', on: true },
    { label: '表單中心', on: true },
    { label: '審核', on: has('review.do') },
    { label: '總覽', on: has('overview.view') },
    { label: '管理', on: Object.values(ADMIN_PERMS).some(has) },
  ]
}
