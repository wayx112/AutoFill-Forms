import { ADMIN_PERMS } from '@/api/perms'

/** 管理的項目：電腦版左邊選單和手機版的管理頁共用 */
const ADMIN_SUBS = [
  { id: 'perm', label: '職位權限', desc: '每個職位能看什麼、做什麼' },
  { id: 'staff', label: '人員', desc: '帳號、職位、職務、院區' },
  { id: 'duties', label: '職務負責人', desc: '哪個職務填哪些表、誰審核' },
  { id: 'forms', label: '表單設定', desc: '欄位、週期、範本、開放填寫' },
  { id: 'settings', label: '系統設定', desc: '通知、日曆、填寫選項' },
  { id: 'log', label: '操作紀錄', desc: '誰在什麼時候改了什麼' },
] as const

type Perms = Record<string, boolean> | undefined

/** 這個人看得到的項目。舊版後端沒有細分權限，進得來管理頁就全部都有 */
export const adminSubs = (perms: Perms) => ADMIN_SUBS.filter((s) => !perms || perms[ADMIN_PERMS[s.id]])

/** 網址上的項目；舊網址 admin/templates 已併進表單設定 */
export const adminSub = (sub: string | undefined, perms: Perms) =>
  adminSubs(perms).find((s) => s.id === (sub === 'templates' ? 'forms' : sub))
