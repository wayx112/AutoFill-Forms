import { Briefcase, FileText, History, Settings, Users } from 'lucide-react'
import { AdminDutiesTab, AdminLogTab, AdminSettingsTab } from './AdminExtraTabs'
import { AdminFormsTab } from './AdminFormsTab'
import { AdminStaffTab } from './AdminStaffTab'

const SUBS = [
  { id: 'staff', label: '人員', desc: '帳號、院區、部門', icon: Users },
  { id: 'duties', label: '職務負責人', desc: '誰負責哪些表', icon: Briefcase },
  { id: 'forms', label: '表單設定', desc: '開放填寫、欄位建構器、排程、範本', icon: FileText },
  { id: 'settings', label: '系統設定', desc: '填寫選項、通知、院區', icon: Settings },
  { id: 'log', label: '修改紀錄', desc: '誰在何時改了什麼', icon: History },
] as const

interface AdminViewProps {
  sub?: string
  today: string
  onNavigate: (hash: string) => void
  onOptsChanged: () => void
}

export function AdminView({ sub, today, onNavigate, onOptsChanged }: AdminViewProps) {
  const normalized = sub === 'templates' ? 'forms' : sub || 'staff'
  const current = SUBS.find((s) => s.id === normalized) || SUBS[0]

  return (
    <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[216px_minmax(0,1fr)]">
      <nav
        aria-label="管理項目"
        className="flex flex-wrap gap-2 border-b border-[var(--line)] pb-3 lg:sticky lg:top-24 lg:flex-col lg:border-b-0 lg:pb-0"
      >
        {SUBS.map((s) => {
          const active = s.id === current.id
          const Icon = s.icon
          return (
            <button
              key={s.id}
              type="button"
              aria-current={active ? 'page' : undefined}
              onClick={() => onNavigate(`admin/${s.id}`)}
              className={`flex cursor-pointer items-center gap-2.5 rounded-full px-4 py-2.5 text-left transition active:scale-[0.98] lg:w-full lg:rounded-xl ${
                active
                  ? 'border border-transparent bg-[var(--lime)] font-bold text-[var(--accent)] lg:border-0'
                  : 'border border-[var(--line)] bg-[var(--soft)] text-[var(--ink)] hover:bg-[var(--fill)] lg:border-0 lg:bg-transparent'
              }`}
            >
              <span className="inline-flex size-5 shrink-0 items-center justify-center">
                <Icon className="size-[1.125rem]" />
              </span>
              <span className="min-w-0 truncate text-[1rem] leading-snug">{s.label}</span>
            </button>
          )
        })}
      </nav>

      <section key={current.id} className="af-enter flex min-w-0 flex-col gap-4">
        <h2 className="m-0 text-[1.5rem] font-bold text-[var(--ink)]">{current.label}</h2>
        {current.id === 'staff' && <AdminStaffTab />}
        {current.id === 'duties' && <AdminDutiesTab />}
        {current.id === 'forms' && <AdminFormsTab today={today} />}
        {current.id === 'settings' && <AdminSettingsTab onOptsChanged={onOptsChanged} />}
        {current.id === 'log' && <AdminLogTab />}
      </section>
    </div>
  )
}
