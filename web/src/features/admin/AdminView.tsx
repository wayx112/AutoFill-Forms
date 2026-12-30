import { useLayoutEffect, useState } from 'react'
import type { BootData } from '@/api/types'
import { Ic, Row } from '@/components/ui/kit'
import { BackBar } from '@/features/record/RecordView'
import { useWide } from '@/lib/useRoute'
import { AdminDutiesTab, AdminLogTab, AdminSettingsTab } from './AdminExtraTabs'
import { AdminFormsTab } from './AdminFormsTab'
import { AdminStaffTab } from './AdminStaffTab'
import { PermsView } from './PermsView'
import { adminSub, adminSubs } from './subs'

interface AdminViewProps {
  boot: BootData
  sub?: string
  /** 職位權限要直接看哪個職務 */
  duty?: string
  onNavigate: (hash: string) => void
  onBack: (fallback: string) => void
  onReplace: (hash: string) => void
  onOptsChanged: () => void
}

export function AdminView({ boot, sub, duty, onNavigate, onBack, onReplace, onOptsChanged }: AdminViewProps) {
  const [asked, setAsked] = useState<'' | 'add' | 'who'>('')
  const has = (key: string) => !boot.perms || !!boot.perms[key]
  const subs = adminSubs(boot.perms)
  const cur = adminSub(sub, boot.perms)
  // 電腦版的左邊選單已經列出每個項目，不需要總頁；舊網址直接換到人員，看不到人員的職位就換到第一個看得到的項目
  const first = (subs.find((s) => s.id === 'staff') || subs[0])?.id
  const skip = useWide() && !cur && !!first
  useLayoutEffect(() => {
    if (skip) onReplace(`admin/${first}`)
  }, [skip, first, onReplace])
  if (skip) return null
  if (!cur) {
    return (
      <>
        <div className="head">
          <h1 className="t1" tabIndex={-1}>
            管理
          </h1>
        </div>
        <ul className="rows card">
          {subs.map((s) => (
            <Row key={s.id} title={s.label} info={s.desc} onClick={() => onNavigate(`admin/${s.id}`)} />
          ))}
        </ul>
      </>
    )
  }
  return (
    <>
      <BackBar phone label="管理" onClick={() => onBack('admin')}>
        <span className="duo">
          {cur.id === 'forms' && (
            <button type="button" className="btn" onClick={() => setAsked('who')}>
              改審核人
            </button>
          )}
          {((cur.id === 'staff' && has('staff.edit')) || cur.id === 'forms') && (
            <button type="button" className="btn" onClick={() => setAsked('add')}>
              <Ic n="plus" />
              {cur.id === 'staff' ? '新增人員' : '新增項次'}
            </button>
          )}
        </span>
      </BackBar>
      {cur.id === 'perm' ? (
        <PermsView boot={boot} duty={duty} onDuties={() => onNavigate('admin/duties')} />
      ) : (
        <>
          <div className="head">
            <h1 className="t1" tabIndex={-1}>
              {cur.label}
            </h1>
          </div>
          <div className="flex min-w-0 flex-col gap-4">
            {cur.id === 'staff' && (
              <AdminStaffTab
                can={{ edit: has('staff.edit'), pw: has('staff.password'), titles: has('duties.manage'), me: boot.who.id }}
                adding={asked === 'add'}
                onAdded={() => setAsked('')}
              />
            )}
            {cur.id === 'duties' && (
              <AdminDutiesTab onPerms={(title) => onNavigate(`admin/perm/${encodeURIComponent(title)}`)} />
            )}
            {cur.id === 'forms' && (
              <AdminFormsTab
                today={boot.today}
                seeStaff={has('staff.view')}
                canDelete={has('forms.delete')}
                asked={asked}
                onDone={() => setAsked('')}
              />
            )}
            {cur.id === 'settings' && <AdminSettingsTab canLink={has('perms.manage')} onOptsChanged={onOptsChanged} />}
            {cur.id === 'log' && <AdminLogTab />}
          </div>
        </>
      )}
    </>
  )
}
