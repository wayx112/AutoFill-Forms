/**
 * 表單欄位設定（第一批 5 張範例表單）。
 * 以「表單清單」的表單名稱（第一行）對應；也可以在「表單清單」的「欄位設定」欄貼上同格式的 JSON 覆蓋。
 *
 * 欄位類型 type：
 *   text 單行、textarea 多行、number 數字（unit 單位）、date 日期、time 時間、
 *   radio 單選、checks 複選、select 下拉（options）、
 *   staff 選同仁（multi:true 可多選）、files 附件（照片、掃描檔）、note 說明文字、
 *   checklist 檢查項目（items 每項一列，options 為結果選項，noteOn 選到哪個結果要寫說明）、
 *   table 表格（cols 欄位；rows 固定列名，或 add:true 可自行加列）。
 * 填寫規則（送審時檢查，填寫時當下提示）：number 的 min／max／int（只能整數）；
 *   text、textarea 的 maxLen（最多字數）、digits（只能數字）、pattern（正規表示式）＋ patternMsg（格式錯誤時顯示的話）；
 *   date 的 min／max（YYYY-MM-DD，或寫 "today"）。
 * 其他：req 必填、wide 佔整列、hint 提示、auto:'me'（帶入填寫人）/'today'/'now'、show:{k, in:[…]} 依其他欄位顯示。
 * 表單層級：summary 列表顯示的摘要欄位、periodKey 事件型以哪個日期欄當期別、monthExport 每日表可輸出月彙整、noExport 不輸出檔案（沒有「輸出」按鍵）。
 */
var OK3 = ['符合', '不符合', '不適用'];
var FORM_DEFS: Dict<Schema> = {};

FORM_DEFS['日常火源自行檢查表'] = {
  monthExport: true,
  summary: ['result'],
  sections: [
    { title: '檢查資料', fields: [
      { k: 'date', label: '檢查日期', type: 'date', auto: 'today', req: true },
      { k: 'time', label: '檢查時間', type: 'time', auto: 'now', req: true },
      { k: 'who', label: '檢查人', type: 'text', auto: 'me', req: true }
    ] },
    { title: '檢查項目', fields: [
      { k: 'items', label: '檢查結果', type: 'checklist', options: ['正常', '異常'], noteOn: '異常', req: true, items: [
        { k: 'f1', g: '用火', label: '廚房爐具使用完畢已關閉，瓦斯開關已關' },
        { k: 'f2', g: '用火', label: '瓦斯管線、桶裝瓦斯無洩漏、無異味' },
        { k: 'f3', g: '用火', label: '爐具周邊無堆放可燃物，排油煙設備無油垢堆積' },
        { k: 'f4', g: '用火', label: '佛堂香爐、燭火、神明燈有人看顧，周邊無可燃物' },
        { k: 'f5', g: '用火', label: '吸菸者菸蒂確實熄滅，無人在禁菸區吸菸' },
        { k: 'f6', g: '用電', label: '插頭、插座、延長線無破損、過熱或焦黑' },
        { k: 'f7', g: '用電', label: '延長線未串接、未超過負載' },
        { k: 'f8', g: '用電', label: '電暖器、電熱水瓶等電熱器具周圍無可燃物' },
        { k: 'f9', g: '用電', label: '無人使用的電器已關閉電源' },
        { k: 'f10', g: '避難', label: '易燃物品（酒精、油料等）妥善存放' },
        { k: 'f11', g: '避難', label: '安全門、走廊、樓梯等避難通道暢通' },
        { k: 'f12', g: '避難', label: '防火門保持關閉，無物品阻擋' }
      ] },
      { k: 'result', label: '本日結果', type: 'radio', options: ['全部正常', '有異常已處理', '有異常待處理'], req: true },
      { k: 'fix', label: '異常處理情形', type: 'textarea', wide: true, show: { k: 'result', in: ['有異常已處理', '有異常待處理'] } }
    ] }
  ]
};

FORM_DEFS['廚房管理及膳食衛生自主檢查表'] = {
  summary: ['result'],
  sections: [
    { title: '檢查資料', fields: [
      { k: 'date', label: '檢查日期', type: 'date', auto: 'today', req: true },
      { k: 'who', label: '檢查人', type: 'text', auto: 'me', req: true },
      { k: 'cook', label: '當班廚工', type: 'staff', multi: true }
    ] },
    { title: '檢查項目', fields: [
      { k: 'items', label: '檢查結果', type: 'checklist', options: OK3, noteOn: '不符合', req: true, items: [
        { k: 'p1', g: '人員衛生', label: '廚工持有效健康檢查證明，無傷口、感染或腸胃不適' },
        { k: 'p2', g: '人員衛生', label: '工作時穿戴整潔工作衣帽、口罩，未配戴飾品、指甲修剪整齊' },
        { k: 'p3', g: '人員衛生', label: '調理前、如廁後確實洗手' },
        { k: 'p4', g: '人員衛生', label: '持有丙級廚師證照，並完成每年 8 小時衛生講習' },
        { k: 'e1', g: '環境設施', label: '地面、牆壁、天花板清潔，排水良好無積水' },
        { k: 'e2', g: '環境設施', label: '紗窗紗門完整，無蟑螂、老鼠、蚊蠅出沒痕跡' },
        { k: 'e3', g: '環境設施', label: '洗手設備（清潔劑、擦手紙）齊全' },
        { k: 'e4', g: '環境設施', label: '垃圾桶加蓋，廚餘每日清運' },
        { k: 'd1', g: '設備器具', label: '冷藏 7°C 以下、冷凍 -18°C 以下，並每日記錄溫度' },
        { k: 'd2', g: '設備器具', label: '刀具、砧板生熟食分開使用並標示' },
        { k: 'd3', g: '設備器具', label: '餐具洗淨後經有效殺菌，存放於清潔處' },
        { k: 'd4', g: '設備器具', label: '抽油煙機、排油煙管清潔無油垢' },
        { k: 'm1', g: '食材管理', label: '食材來源可追溯，有進貨紀錄' },
        { k: 'm2', g: '食材管理', label: '食材標示清楚、未逾有效期限，先進先出' },
        { k: 'm3', g: '食材管理', label: '生熟食分開存放，冷藏食物加蓋或包覆' },
        { k: 'm4', g: '食材管理', label: '每餐留樣冷藏保存 48 小時' },
        { k: 'm5', g: '食材管理', label: '清潔劑、消毒劑與食品分開存放並標示' }
      ] },
      { k: 'result', label: '檢查結果', type: 'radio', options: ['全部符合', '有不符合事項'], req: true }
    ] },
    { title: '不符合事項改善', fields: [
      { k: 'fix', label: '改善追蹤', type: 'table', add: true, wide: true, show: { k: 'result', eq: '有不符合事項' }, cols: [
        { k: 'item', label: '不符合項目', type: 'text' },
        { k: 'act', label: '改善措施', type: 'text' },
        { k: 'due', label: '預定完成日', type: 'date' },
        { k: 'done', label: '完成情形', type: 'select', options: ['已完成', '改善中'] }
      ] },
      { k: 'memo', label: '備註', type: 'textarea', wide: true },
      { k: 'photos', label: '照片', type: 'files', wide: true }
    ] }
  ]
};

FORM_DEFS['發電機消防泵浦發動測試紀錄'] = {
  summary: ['gResult', 'pResult'],
  sections: [
    { title: '測試資料', fields: [
      { k: 'date', label: '測試日期', type: 'date', auto: 'today', req: true },
      { k: 'time', label: '測試時間', type: 'time', auto: 'now' },
      { k: 'who', label: '測試人', type: 'text', auto: 'me', req: true }
    ] },
    { title: '緊急發電機', fields: [
      { k: 'gStart', label: '啟動方式', type: 'radio', options: ['自動', '手動'], req: true },
      { k: 'gResult', label: '啟動情形', type: 'radio', options: ['正常', '異常'], req: true },
      { k: 'gMin', label: '運轉時間', type: 'number', unit: '分鐘', req: true, min: 0 },
      { k: 'gVolt', label: '輸出電壓', type: 'number', unit: 'V' },
      { k: 'gHz', label: '頻率', type: 'number', unit: 'Hz' },
      { k: 'gOil', label: '燃油存量', type: 'radio', options: ['充足', '需補充'] },
      { k: 'gLube', label: '機油', type: 'radio', options: ['正常', '需補充'] },
      { k: 'gWater', label: '冷卻水', type: 'radio', options: ['正常', '需補充'] },
      { k: 'gBatt', label: '電瓶', type: 'radio', options: ['正常', '異常'] },
      { k: 'gNoise', label: '異音或震動', type: 'radio', options: ['無', '有'] }
    ] },
    { title: '消防泵浦', fields: [
      { k: 'pStart', label: '啟動方式', type: 'radio', options: ['自動', '手動'], req: true },
      { k: 'pResult', label: '啟動情形', type: 'radio', options: ['正常', '異常'], req: true },
      { k: 'pMin', label: '運轉時間', type: 'number', unit: '分鐘' },
      { k: 'pPress', label: '出水壓力', type: 'number', unit: 'kgf/cm²' },
      { k: 'pTank', label: '水箱水位', type: 'radio', options: ['正常', '不足'] },
      { k: 'pNoise', label: '異音或震動', type: 'radio', options: ['無', '有'] }
    ] },
    { title: '異常處理', fields: [
      { k: 'fix', label: '異常情形與處理', type: 'textarea', wide: true, hint: '有任何異常請寫明處理方式；需叫修請註明廠商與日期' },
      { k: 'photos', label: '照片', type: 'files', wide: true }
    ] }
  ]
};

FORM_DEFS['內部品質檢討會議記錄'] = {
  summary: ['date', 'chair'],
  sections: [
    { title: '會議資料', fields: [
      { k: 'date', label: '會議日期', type: 'date', req: true },
      { k: 'start', label: '開始時間', type: 'time' },
      { k: 'end', label: '結束時間', type: 'time' },
      { k: 'place', label: '地點', type: 'text' },
      { k: 'chair', label: '主席', type: 'staff', req: true },
      { k: 'who', label: '紀錄', type: 'text', auto: 'me', req: true },
      { k: 'attend', label: '出席人員', type: 'staff', multi: true, wide: true, req: true },
      { k: 'absent', label: '請假／缺席', type: 'text', wide: true },
      { k: 'notice', label: '會議公告', type: 'note', wide: true, text: '會議內部公告、簽到表與照片請在最下方「附件」上傳。' }
    ] },
    { title: '上次會議決議追蹤', fields: [
      { k: 'track', label: '決議事項追蹤', type: 'table', add: true, wide: true, cols: [
        { k: 'item', label: '決議事項', type: 'text' },
        { k: 'owner', label: '負責人', type: 'text' },
        { k: 'how', label: '執行情形', type: 'text' },
        { k: 'st', label: '狀態', type: 'select', options: ['已完成', '持續追蹤', '解除列管'] }
      ] }
    ] },
    { title: '品質指標檢討', fields: [
      { k: 'qi', label: '本季品質指標', type: 'table', wide: true, rows: ['跌倒發生密度', '壓傷盛行率', '身體約束發生密度', '感染發生密度', '非計畫性住院比率', '非計畫性體重改變'], cols: [
        { k: 'val', label: '本季數值', type: 'text' },
        { k: 'note', label: '分析與改善', type: 'text' }
      ] }
    ] },
    { title: '報告與討論', fields: [
      { k: 'report', label: '報告事項', type: 'textarea', wide: true },
      { k: 'disc', label: '討論事項', type: 'table', add: true, wide: true, cols: [
        { k: 'case', label: '案由', type: 'text' },
        { k: 'desc', label: '說明', type: 'text' },
        { k: 'res', label: '決議', type: 'text' },
        { k: 'owner', label: '負責人', type: 'text' },
        { k: 'due', label: '完成期限', type: 'date' }
      ] },
      { k: 'motion', label: '臨時動議', type: 'textarea', wide: true },
      { k: 'remark', label: '主席裁示', type: 'textarea', wide: true }
    ] },
    { title: '附件', fields: [
      { k: 'files', label: '會議公告、簽到表、照片', type: 'files', wide: true }
    ] }
  ]
};

FORM_DEFS['異常事件通報單'] = {
  periodKey: 'evDate',
  summary: ['name', 'cat'],
  sections: [
    { title: '基本資料', fields: [
      { k: 'repDate', label: '通報日期', type: 'date', auto: 'today', req: true },
      { k: 'name', label: '當事人姓名', type: 'text', req: true },
      { k: 'bed', label: '床號', type: 'text' },
      { k: 'inDate', label: '入住日期', type: 'date' },
      { k: 'age', label: '年齡', type: 'number', unit: '歲' },
      { k: 'sex', label: '性別', type: 'radio', options: ['男', '女'] },
      { k: 'hx', label: '疾病史', type: 'textarea', wide: true },
      { k: 'evDate', label: '發生日期', type: 'date', req: true },
      { k: 'evTime', label: '發生時間', type: 'time', req: true }
    ] },
    { title: '事件類別', fields: [
      { k: 'cat', label: '事件類別（可複選）', type: 'checks', wide: true, req: true,
        options: ['未假離院', '跌倒', '照護失誤', '管路滑脫', '自我傷害', '財物損失', '其他'] },
      // (一) 未假離院
      { k: 'a1', label: '未假離院', type: 'radio', options: ['逾時未歸', '不假外出', '未結帳離院', '其他'], show: { k: 'cat', in: ['未假離院'] } },
      { k: 'a2', label: '曾經發生', type: 'radio', options: ['否', '是'], show: { k: 'cat', in: ['未假離院'] } },
      { k: 'a3', label: '發生次數', type: 'number', unit: '次', show: { k: 'a2', eq: '是' } },
      { k: 'a4', label: '入住時已告知外出需請假之規則', type: 'radio', options: ['否', '是'], show: { k: 'cat', in: ['未假離院'] } },
      // (二) 跌倒
      { k: 'b1', label: '跌倒地點', type: 'radio', options: ['浴廁', '走廊', '坐椅旁', '床旁（有床欄）', '床旁（無床欄）', '室外', '活動區', '其他'], wide: true, show: { k: 'cat', in: ['跌倒'] } },
      { k: 'b2', label: '當時陪伴人員', type: 'radio', options: ['無', '有'], show: { k: 'cat', in: ['跌倒'] } },
      { k: 'b3', label: '跌倒原因', type: 'checks', options: ['地板濕滑', '躁動', '體弱無力', '復健期練習走路', '使用藥物', '未約束妥當', '其他'], wide: true, show: { k: 'cat', in: ['跌倒'] } },
      { k: 'b4', label: '跌倒結果', type: 'radio', options: ['無礙', '輕度擦傷／淤血', '傷口需縫合', '骨折', '其他'], wide: true, show: { k: 'cat', in: ['跌倒'] } },
      // (三) 照護失誤
      { k: 'c1', label: '照護失誤類型', type: 'radio', options: ['給藥錯誤', '皮膚受損', '其他'], show: { k: 'cat', in: ['照護失誤'] } },
      { k: 'c2', label: '應給醫囑處方（名稱、劑量、途徑、頻率）', type: 'text', wide: true, show: { k: 'c1', eq: '給藥錯誤' } },
      { k: 'c3', label: '實給醫囑處方', type: 'text', wide: true, show: { k: 'c1', eq: '給藥錯誤' } },
      { k: 'c4', label: '皮膚受損', type: 'radio', options: ['擦傷破皮', '燙傷', '壓瘡', '其他'], show: { k: 'c1', eq: '皮膚受損' } },
      { k: 'c5', label: '部位', type: 'text', show: { k: 'c1', eq: '皮膚受損' } },
      { k: 'c6', label: '大小', type: 'text', unit: 'cm', show: { k: 'c1', eq: '皮膚受損' } },
      { k: 'c7', label: '傷害源', type: 'text', show: { k: 'c1', eq: '皮膚受損' } },
      { k: 'c8', label: '照護失誤結果', type: 'radio', options: ['無礙', '病況變化'], show: { k: 'cat', in: ['照護失誤'] } },
      // (四) 管路滑脫
      { k: 'd1', label: '管路種類', type: 'radio', options: ['鼻胃管', '導尿管', '引流管', '其他'], show: { k: 'cat', in: ['管路滑脫'] } },
      { k: 'd2', label: '固定方式', type: 'radio', options: ['棉繩', '宜拉膠布', '人工薄膜', '紙膠', '縫線', '其他'], wide: true, show: { k: 'cat', in: ['管路滑脫'] } },
      { k: 'd3', label: '曾經發生滑脫', type: 'radio', options: ['無', '有'], show: { k: 'cat', in: ['管路滑脫'] } },
      { k: 'd4', label: '曾滑脫次數', type: 'number', unit: '次', show: { k: 'd3', eq: '有' } },
      { k: 'd5', label: '本次脫出原因', type: 'radio', options: ['自拔', '固定不良', '牽扯', '其他'], show: { k: 'cat', in: ['管路滑脫'] } },
      { k: 'd6', label: '脫出前四小時使用藥物', type: 'checks', options: ['無', '鎮定劑', '止痛劑', '肌肉鬆弛', '其他'], wide: true, show: { k: 'cat', in: ['管路滑脫'] } },
      // (五) 自我傷害
      { k: 'e1', label: '自我傷害', type: 'radio', options: ['自殺', '自殺企圖', '拒絕服藥', '其他'], show: { k: 'cat', in: ['自我傷害'] } },
      { k: 'e2', label: '自我傷害結果', type: 'radio', options: ['無礙', '病況變化'], show: { k: 'cat', in: ['自我傷害'] } },
      // (六) 財物損失
      { k: 'f1', label: '財物損失', type: 'radio', options: ['遺失', '損壞', '其他'], show: { k: 'cat', in: ['財物損失'] } },
      { k: 'f2', label: '物品品項', type: 'text', wide: true, show: { k: 'cat', in: ['財物損失'] } },
      // (七) 其他
      { k: 'g1', label: '其他事件說明', type: 'textarea', wide: true, show: { k: 'cat', in: ['其他'] } },
      { k: 'desc', label: '事件經過', type: 'textarea', wide: true, req: true }
    ] },
    { title: '生命徵象（跌倒、照護失誤、管路滑脫、自我傷害時填寫）', fields: [
      { k: 'vb', label: '生命徵象', type: 'table', wide: true, rows: ['發生前', '發生後'], cols: [
        { k: 't', label: '時間', type: 'time' },
        { k: 'temp', label: '體溫 °C', type: 'text' },
        { k: 'pulse', label: '脈搏 次/分', type: 'text' },
        { k: 'resp', label: '呼吸 次/分', type: 'text' },
        { k: 'bp', label: '血壓 mmHg', type: 'text' },
        { k: 'spo2', label: 'SpO2 %', type: 'text' },
        { k: 'cons', label: '意識', type: 'select', options: ['清醒', '混亂', '嗜睡', '昏迷', '其他'] }
      ] }
    ] },
    { title: '家屬聯繫', fields: [
      { k: 'famTime', label: '聯絡時間', type: 'text', hint: '例：2027-01-05 12:00' },
      { k: 'fam', label: '家屬', type: 'text' },
      { k: 'contact', label: '聯絡人', type: 'text', auto: 'me' },
      { k: 'famNote', label: '聯繫內容摘要', type: 'textarea', wide: true }
    ] },
    { title: '填寫', fields: [
      { k: 'who', label: '填寫人', type: 'text', auto: 'me', req: true },
      { k: 'photos', label: '附件（照片等）', type: 'files', wide: true }
    ] }
  ]
};
