// 把以前填好的檔案放進網站的「以前的紀錄」（說明見 API.md）。在裝了 Google 雲端硬碟電腦版的電腦上執行：
//   node scripts/old-upload.ts <清單.json> <根目錄> [--try 3]
// 清單：{ url, key, files: [{ path: [資料夾…, 檔名], no, year, date, size, type }] }。有個資和臨時鑰匙，不能放進 repo。
// 只讀原檔，不會改；放過的會略過，中斷了再跑一次就好。畫面和紀錄只有編號，沒有檔名。
import { createHash } from 'node:crypto'
import { appendFileSync, readFileSync } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'

const [listFile, root, , tries] = process.argv.slice(2)
const { url, key, files } = JSON.parse(readFileSync(listFile, 'utf8'))
const todo = tries ? files.slice(0, Number(tries)) : files
const log = path.join(path.dirname(process.argv[1]), '..', '..', 'old-upload.log')
const n = { 新增: 0, 本來就有: 0, 找不到: 0, 大小不同: 0, 失敗: 0 }
let bad = 0, at = 0

// 雲端硬碟電腦版會把 Windows 不能用的字換掉，照名字找不到時改用寬鬆的比對
const plain = (s) => s.normalize('NFC').replace(/[\\/:*?"<>|_\s]+/g, '').replace(/\.$/, '').toLowerCase()
async function find(parts) {
  let dir = root
  for (const p of parts) {
    const list = await readdir(dir)
    const hit = list.find((x) => x === p) || list.find((x) => plain(x) === plain(p))
    if (!hit) return null
    dir = path.join(dir, hit)
  }
  return dir
}
async function send(f) {
  const file = await find(f.path).catch(() => null)
  if (!file) return '找不到'
  const buf = await readFile(file)
  if (buf.length !== f.size) return '大小不同'
  const meta = { id: createHash('sha256').update(buf).digest('hex'), no: f.no, name: f.path.at(-1), dir: f.path.slice(0, -1).join('/'), year: f.year, date: f.date, size: f.size, type: f.type }
  let err
  for (let i = 0; i < 4; i++) {
    if (i) await new Promise((r) => setTimeout(r, 5000 * 2 ** i))
    try {
      const r = await fetch(`${url}/old`, { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'X-Meta': encodeURIComponent(JSON.stringify(meta)) }, body: buf.toString('base64'), signal: AbortSignal.timeout(180000) })
      const x = await r.json() as any
      if (x.ok) return x.had ? '本來就有' : '新增'
      err = x.err
      if (r.status === 403 || r.status === 400) break
    } catch (e) {
      err = e.message
    }
  }
  throw new Error(err)
}
async function worker() {
  while (at < todo.length && bad < 8) {
    const i = at++
    let r
    try {
      r = await send(todo[i])
      bad = 0
    } catch (e) {
      r = '失敗'
      bad++
      console.log(`#${i} 失敗：${e.message}`)
    }
    n[r]++
    if (r !== '新增' && r !== '本來就有') appendFileSync(log, `${new Date().toISOString()} #${i} ${r}\n`)
    const done = Object.values(n).reduce((a, b) => a + b)
    if (done % 50 === 0) console.log(`${done}/${todo.length}`, JSON.stringify(n))
  }
}
await Promise.all([worker(), worker(), worker()])
console.log(bad >= 8 ? '連續失敗太多次，先停下來。' : '做完了。', JSON.stringify(n))
process.exit(n.失敗 || n.找不到 || n.大小不同 ? 1 : 0)
