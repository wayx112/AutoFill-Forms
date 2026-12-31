// 從舊檔案的檔名看出是哪一期（apps-script/Old.gs 的 oldPeriod_）。檔名都是編的。
// 執行：TZ=Asia/Taipei node --test tests/
const test = require('node:test');
const assert = require('node:assert');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const ctx = vm.createContext({});
for (const f of ['Periods.gs', 'Old.gs']) vm.runInContext(fs.readFileSync(path.join(__dirname, '../apps-script', f), 'utf8'), ctx);
const at = (cycle, name, dir) => { const p = ctx.oldPeriod_(name, dir || '資料', cycle); return p && p.label; };
const all = (cycle, list) => { for (const [name, want, dir] of list) assert.strictEqual(at(cycle, name, dir), want, `${cycle} ${dir || ''}/${name}`); };

test('照表單的週期算進那一期', () => {
  all('每年', [['111年度計畫.pdf', '2022'], ['2021年計畫.pdf', '2021'], ['１１０年度計畫.pdf', '2021'], ['甲區110上半年度檢討.pptx', '2021'], ['1120622照片.doc', '2023'], ['112年7-9月檢討.docx', '2023']]);
  all('每月', [['114年月報表07月.doc', '2025-07'], ['202611月檢核表.pdf', '2026-11'], ['115.05月.pdf', '2026-05'], ['1120422推估.xlsx', '2023-04'], ['11204月報.xlsx', '2023-04']]);
  all('每半年', [['109年上半年度報告.pptx', '2020-H1'], ['108甲區下半年統計.docx', '2019-H2'], ['112.08.08活動.doc', '2023-H2'], ['111年7~9月分析.docx', '2022-H2'], ['104.1~6月計畫.docx', '2015-H1']]);
  all('每季', [['1131126會議.docx', '2024-Q4'], ['1090410-第1季會議.docx', '2020-Q1'], ['1090115-第4季會議.docx', '2019-Q4'], ['111年第二季.docx', '2022-Q2']]);
  all('每二年', [['114年申報.pdf', '2024~2025']]);
  assert.deepStrictEqual({ ...ctx.oldPeriod_('1120622.doc', '', '每季') }, { label: '2023-Q2', end: '2023-06-30' });
});

test('檔名寫得比表單的週期粗，或表單沒有固定週期：照檔名寫的', () => {
  all('每日', [['112年紀錄表.docx', '2023'], ['112年5月紀錄.docx', '2023-05'], ['111.03.15名單.doc', '2022-03-15']]);
  all('每月', [['112年監測.xlsx', '2023'], ['108年上半年.doc', '2019-H1'], ['112年10-11月照片.docx', '2023-10~11'], ['112年2~5月.docx', '2023-02~05']]);
  all('', [['(院內)1100920活動.docx', '2021-09-20'], ['2024.09.08活動.jpg', '2024-09-08'], ['103年3月份檢討.doc', '2014-03'], ['名冊112年度.xlsx', '2023']]);
});

test('檔名沒寫年份：看放在哪個資料夾', () => {
  all('每月', [['9月月報.xls', '2026-09', '月報/115年'], ['9月月報.xls', null, '月報'], ['收容概況1.xlsx', null, '月報/115年'], ['9月月報.xls', null, '108-112年資料']]);
  all('每年', [['S__90169353.jpg', '2021', '應變/110桌上演練'], ['S__54566922.jpg', '2019', '照片/1080429照片'], ['計畫-111.docx', '2022'], ['112簡報.pptx', '2023', '112年照片'], ['112簡報.pptx', null, '111年照片']]);
  all('', [['報告單- (1).docx', '2020-02-06', '事件/109.02.06'], ['計畫表.doc', null, '112年資料'], ['110消防 下18.jpg', '2021-07-02', '110-資料/1100702照片']]);
});

test('不清楚的不猜', () => {
  all('每年', [['108-111年度總表.doc', null], ['110年113年分析.xls', null], ['照片2017-18.jpg', null], ['S__55656454.jpg', null], ['計畫書.pdf', null], ['乙區111起調整.xlsx', null], ['119演練.doc', null], ['1080522與1090522.doc', null]]);
  // LINE 相簿檔名最後是下載那天
  all('', [['LINE_ALBUM_活動_260407_14.jpg', null], ['LINE_ALBUM_1140228活動_260407_1.jpg', '2025-02-28']]);
  // 公文前面的數字是文號：1120203 不是 2 月 3 日
  all('', [['1120203契約書.pdf', null, '公文記錄/112年收發文/公文存檔'], ['2025012契約書(114年).pdf', '2025', '公文記錄/公文存檔']]);
});
