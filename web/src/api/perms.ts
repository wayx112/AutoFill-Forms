import { apiCall } from './client'

/**
 * 職位權限的項目、上下層和預設等級，照新版後端的權限表（22 項）。
 * 讀寫的函式名稱等後端定案，只要改這個檔。
 */
export interface Perm {
  key: string
  group: string
  label: string
  /** 預設從哪個等級開始有：1 填寫者、2 副主任、3 主任、4 管理員、5 系統管理員 */
  lv: number
  /** 要先有這一項才能開 */
  needs?: string
  /** 只有系統管理員能有 */
  locked?: boolean
}

const p = (key: string, group: string, label: string, lv: number, needs?: string, locked?: boolean): Perm => ({
  key,
  group,
  label,
  lv,
  needs,
  locked,
})

export const PERMS: Perm[] = [
  p('forms.fill', '表單與紀錄', '填寫自己負責的表單', 1),
  p('records.export', '表單與紀錄', '輸出 PDF／Word', 1),
  p('forms.viewAll', '表單與紀錄', '查看全部表單與紀錄', 3),
  p('forms.fillAll', '表單與紀錄', '填寫全部表單（代填）', 3, 'forms.viewAll'),
  p('records.editAny', '表單與紀錄', '修改待複核、已核可的紀錄', 5, 'forms.viewAll'),
  p('records.deleteAny', '表單與紀錄', '刪除別人未核可的紀錄', 5, 'forms.viewAll'),
  p('review.do', '審核', '審核自己督促的表單', 2),
  p('review.coedit', '審核', '審核時代為修改', 2, 'review.do'),
  p('review.all', '審核', '審核全部表單', 3, 'review.do'),
  p('review.historyAll', '審核', '查看全部審核紀錄', 3, 'review.do'),
  p('review.self', '審核', '審核自己填寫的紀錄', 4, 'review.do'),
  p('review.check', '審核', '複核', 4, 'review.do'),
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

export const ROLES = ['填寫者', '副主任', '主任', '管理員', '系統管理員'] as const
export type RoleName = (typeof ROLES)[number]
/** 系統管理員固定全開，避免把自己鎖在外面 */
export const LOCKED_ROLE: RoleName = '系統管理員'

export type Grants = Record<RoleName, string[]>

export const defaultGrants = (): Grants =>
  Object.fromEntries(
    ROLES.map((r, i) => [r, PERMS.filter((x) => i + 1 >= x.lv).map((x) => x.key)]),
  ) as Grants

export interface PermsPage {
  grants: Grants
  people: Partial<Record<RoleName, number>>
}

export async function loadPerms(connected: boolean): Promise<PermsPage> {
  if (!connected) return { grants: defaultGrants(), people: {} }
  return apiCall<PermsPage>('getPerms')
}

export const savePerms = (grants: Grants) => apiCall<PermsPage>('savePerms', { grants })

/** 開一項會連上層一起開，關一項會連下層一起關；回傳一起變動的項目 */
export function togglePerm(list: string[], key: string, on: boolean): { next: string[]; also: string[] } {
  const g = new Set(list)
  const also: string[] = []
  if (on) {
    g.add(key)
    let cur = PERMS.find((x) => x.key === key)
    while (cur?.needs) {
      const up = PERMS.find((x) => x.key === cur!.needs)
      if (up && !g.has(up.key)) {
        g.add(up.key)
        also.push(up.label)
      }
      cur = up
    }
  } else {
    const off = (k: string) => {
      g.delete(k)
      PERMS.filter((x) => x.needs === k && g.has(x.key)).forEach((x) => {
        also.push(x.label)
        off(x.key)
      })
    }
    off(key)
  }
  return { next: PERMS.filter((x) => g.has(x.key)).map((x) => x.key), also }
}

/** 這個職位看得到的主選單 */
export function menusOf(list: string[]): { label: string; on: boolean }[] {
  const has = (k: string) => list.includes(k)
  return [
    { label: '首頁', on: true },
    { label: '表單中心', on: true },
    { label: '審核', on: has('review.do') },
    { label: '總覽', on: has('overview.view') },
    { label: '管理', on: PERMS.some((x) => x.group === '管理' && has(x.key)) },
  ]
}
