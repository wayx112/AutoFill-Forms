import type { CampusPlace } from '@/api/types'
import { Group, Pills, Row, St } from '@/components/ui/kit'
import { periodText } from '@/lib/format'

const ALL = '全部院區'

/** 清單裡有不只一個院區的時候，可以只看其中一個。只有一個院區的不出現，不佔位置 */
export function CampusPills({
  list,
  order,
  value,
  onChange,
}: {
  list: { campus?: string }[]
  /** 看得到的院區，照院區清單的順序 */
  order?: string[] | null
  value: string
  onChange: (campus: string) => void
}) {
  const seen = (order || []).filter((c) => list.some((x) => x.campus === c))
  if (seen.length < 2) return null
  return (
    <Pills
      label="只看哪個院區"
      value={seen.includes(value) ? value : ALL}
      options={[{ v: ALL, n: list.length }, ...seen.map((c) => ({ v: c, n: list.filter((x) => x.campus === c).length }))]}
      onChange={(v) => onChange(v === ALL ? '' : v)}
    />
  )
}

/** 選中的院區在清單裡已經沒有了，就看全部 */
export const inCampus = <T extends { campus?: string }>(list: T[], campus: string) =>
  campus && list.some((x) => x.campus === campus) ? list.filter((x) => x.campus === campus) : list

/** 總部的人填表的第一步：這一份是哪個院區的 */
export function CampusPick({ places, event, kai, onPick }: { places: CampusPlace[]; event: boolean; kai: boolean; onPick: (campus: string) => void }) {
  return (
    <Group title="哪個院區？">
      {places.map((p) => (
        <Row
          key={p.campus}
          title={p.campus}
          onClick={() => onPick(p.campus)}
          info={
            <>
              {event ? (
                <span>{p.count ? `共 ${p.count} 筆` : '還沒有紀錄'}</span>
              ) : (
                p.cur && (
                  <>
                    <span>{periodText(p.cur.label)}</span>
                    <St s={p.cur.status || (kai ? '還沒確認' : '')} />
                  </>
                )
              )}
              {p.late > 0 && <St s={`逾期 ${p.late} 期`} />}
              {!p.start && <span>還沒啟用</span>}
            </>
          }
        />
      ))}
    </Group>
  )
}
