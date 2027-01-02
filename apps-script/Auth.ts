/**
 * 帳號與登入：沿用 Resident Services System 的做法。
 * 帳號就寫在「員工」工作表：填「帳號」與「密碼」就能登入；密碼一填完（或第一次登入時）自動加密，
 * 雜湊與鹽存在「密碼雜湊」「鹽」欄，密碼格改成「已設定」。
 * 系統職位看「系統職位」欄，空白就看「建議系統職位」欄：系統管理員／管理員／主任／副主任／填寫者。
 * 一個人可以有多個系統職位（用「、」分隔），權限取聯集；每個職位的權限見 Perms.ts。
 * 「對應總表職稱」欄（例如：副主任、護理師、社工行政）決定這個人負責「表單清單」裡哪些「負責單位」的表。
 */
var STAFF_SHEET = '員工';
var STAFF_COLS = ['姓名', '職稱', '院區', '部門', '在職', '帳號', '密碼', '系統職位', 'Email', '密碼雜湊', '鹽', '最後登入', '首次代碼雜湊', '代碼到期', '代碼錯誤次數'];
var SET_ = '已設定';
var SESS_HOURS = 12;
var FIRST_CODE_DAYS = 7;
var FIRST_CODE_MAX_FAILS = 5;
var SESSION_: Session = null!;     // 這次呼叫的登入者。api() 和 guard_() 會先檢查，後面的函式可以直接用
/** 職位等級：決定預設權限（Perms.ts）與誰能改誰的帳號。 */
var LV: Dict<number> = { '填寫者': 1, '副主任': 2, '主任': 3, '管理員': 4, '系統管理員': 5 };
var ON_RE = /^(是|Y|YES|在職|TRUE|1|啟用)?$/i;

function staffTable_() { return table_(STAFF_SHEET, STAFF_COLS); }
/** 密碼欄整欄設成文字格式（0123 這種密碼才不會被試算表改成數字）。
 *  以前每次網頁呼叫都做一次（等於每次都寫試算表），現在只在加密密碼、安裝排程時做。 */
function pwColumnText_() {
  try { var t = staffTable_(); t.sh.getRange(2, t.col['密碼'], Math.max(t.sh.getMaxRows() - 1, 1), 1).setNumberFormat('@'); } catch (e) {}
}
function nid_(x: any) { return String(x == null ? '' : x).trim().toLowerCase().split('@')[0]; }
function cleanTitle_(t: string) { return String(t || '').replace(/個人卷宗.*$/, '').replace(/^NO-?\d+$/i, '').replace(/[？?（）()]/g, '').replace(/總表未列|簽到對象/g, '').trim(); }
function splitTitles_(s: string) {
  return String(s || '').split(/[、,，\/\n\s]+/).map(cleanTitle_).filter(function (x) { return x; });
}
/** 「對應總表職稱」所在的欄：有「對應總表職稱」就用它（即使這格是空的），沒有才用「（建議）」欄。
 *  讀與寫都要用同一欄，不然改了職務，人員頁還會讀到舊的建議欄。 */
function dutyKeyOf_(o: Row) { return ('對應總表職稱' in o) ? '對應總表職稱' : '對應總表職稱（建議）'; }
function dutyColOf_(t: Table) { return t.col['對應總表職稱'] || t.col['對應總表職稱（建議）']; }

/** 全部員工（含沒有帳號的人），每個人：id, name, title, titles（對應總表職稱）, roles（全部系統職位）, role（最高的一個）, level, email, on。 */
function staff_() {
  if (MEMO_.staff) return MEMO_.staff;
  var t = staffTable_(), out: any[] = [], gone: any[] = [];
  rows_(t).forEach(function (r) {
    var name = str_(r['姓名']);
    if (str_(r['在職']) === GONE_) { if (name) gone.push({ id: nid_(r['帳號']), name: name, campus: str_(r['院區']) }); return; }
    if (!name || !str_(r['職稱']) && !str_(r['帳號'])) return;           // 備註列
    var suggest = parseRoles_(str_(r['建議系統職位']));
    var roles = str_(r['系統職位']) ? parseRoles_(str_(r['系統職位'])) : suggest;
    var titles = splitTitles_(r[dutyKeyOf_(r)]);
    out.push({
      row: r._row, id: nid_(r['帳號']), name: name, title: str_(r['職稱']), dept: str_(r['部門']), campus: str_(r['院區']),
      titles: titles, roles: roles, suggest: suggest, role: roles[0] || '', level: roles.length ? LV[roles[0]] : 0, email: str_(r['Email']),
      on: ON_RE.test(str_(r['在職'])), hash: str_(r['密碼雜湊']), salt: str_(r['鹽']),
      plain: str_(r['密碼']) && str_(r['密碼']) !== SET_ ? str_(r['密碼']) : '', last: str_(r['最後登入']),
      codeHash: str_(r['首次代碼雜湊']), codeExp: str_(r['代碼到期']), codeFails: Number(r['代碼錯誤次數']) || 0
    });
  });
  MEMO_.gone = gone;
  return (MEMO_.staff = out);
}
/** 「在職」欄寫這個＝在網站上刪除的人（deleteAccount）。 */
var GONE_ = '已刪除';
/** 已刪除、但填過或審過紀錄的人：{id, name, campus}。k＝用哪一項找。 */
function gone_(k: keyof Gone, v: string) { staff_(); return v && MEMO_.gone!.filter(function (a) { return a[k] === v; })[0] || null; }
function acctOf_(id: string) { return staff_().filter(function (a) { return a.id && a.id === id; })[0] || null; }
function staffByName_(name: string) { return staff_().filter(function (a) { return a.name === name; })[0] || null; }
/** 部門「管理員」：只用來登入與管理，不出現在任何可以選人的地方（填寫人、審核人、職務、待辦指派、日曆邀請…）。 */
var ADMIN_DEPT_ = '管理員';
function hiddenAcct_(a: Acct) { return a.dept === ADMIN_DEPT_; }
/** 可以被選、被指派、被通知的人：在職、且不在隱藏部門。 */
function pickable_() { return staff_().filter(function (a) { return a.on && !hiddenAcct_(a); }); }

function safeEq_(a: string, b: string) {
  a = String(a == null ? '' : a); b = String(b == null ? '' : b);
  if (a.length !== b.length) return false;
  var d = 0;
  for (var i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
function legacyHash_(pw: string, salt: string) {
  var h = salt + '|' + pw;
  for (var i = 0; i < 1000; i++) {
    h = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, h + salt, Utilities.Charset.UTF_8));
  }
  return h;
}
/** 純 JS PBKDF2-HMAC-SHA256（僅在沒有原生 pbkdf2 的 Apps Script 環境下做相容後援）。 */
function pbkdf2Fallback_(pw: string, salt: string, iter: number) {
  var enc = function (s: string) {
    var out = [], i, c;
    for (i = 0; i < s.length; i++) {
      c = s.charCodeAt(i);
      if (c < 0x80) out.push(c);
      else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
      else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
        var c2 = s.charCodeAt(++i), cp = 0x10000 + ((c - 0xd800) << 10) + (c2 - 0xdc00);
        out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
      } else out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    }
    return out;
  };
  var K = [0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
  var sha = function (msg: number[]) {
    var l = msg.length, m = msg.slice(); m.push(0x80);
    while ((m.length % 64) !== 56) m.push(0);
    var hi = Math.floor(l / 0x20000000), lo = (l << 3) >>> 0;
    m.push((hi >>> 24) & 255, (hi >>> 16) & 255, (hi >>> 8) & 255, hi & 255, (lo >>> 24) & 255, (lo >>> 16) & 255, (lo >>> 8) & 255, lo & 255);
    var H = [0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19], w = new Array(64);
    for (var o = 0; o < m.length; o += 64) {
      for (var i = 0; i < 16; i++) w[i] = ((m[o+i*4]<<24)|(m[o+i*4+1]<<16)|(m[o+i*4+2]<<8)|m[o+i*4+3]) >>> 0;
      for (i = 16; i < 64; i++) {
        var s0 = ((w[i-15]>>>7)|(w[i-15]<<25)) ^ ((w[i-15]>>>18)|(w[i-15]<<14)) ^ (w[i-15]>>>3);
        var s1 = ((w[i-2]>>>17)|(w[i-2]<<15)) ^ ((w[i-2]>>>19)|(w[i-2]<<13)) ^ (w[i-2]>>>10);
        w[i] = (w[i-16] + s0 + w[i-7] + s1) >>> 0;
      }
      var a=H[0],b=H[1],c=H[2],d=H[3],e=H[4],f=H[5],g=H[6],h=H[7];
      for (i = 0; i < 64; i++) {
        var S1 = ((e>>>6)|(e<<26)) ^ ((e>>>11)|(e<<21)) ^ ((e>>>25)|(e<<7));
        var ch = (e & f) ^ (~e & g), t1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
        var S0 = ((a>>>2)|(a<<30)) ^ ((a>>>13)|(a<<19)) ^ ((a>>>22)|(a<<10));
        var maj = (a & b) ^ (a & c) ^ (b & c), t2 = (S0 + maj) >>> 0;
        h=g; g=f; f=e; e=(d+t1)>>>0; d=c; c=b; b=a; a=(t1+t2)>>>0;
      }
      H[0]=(H[0]+a)>>>0; H[1]=(H[1]+b)>>>0; H[2]=(H[2]+c)>>>0; H[3]=(H[3]+d)>>>0;
      H[4]=(H[4]+e)>>>0; H[5]=(H[5]+f)>>>0; H[6]=(H[6]+g)>>>0; H[7]=(H[7]+h)>>>0;
    }
    var out = [];
    for (i = 0; i < 8; i++) out.push((H[i]>>>24)&255, (H[i]>>>16)&255, (H[i]>>>8)&255, H[i]&255);
    return out;
  };
  var key = enc(String(pw)); if (key.length > 64) key = sha(key);
  while (key.length < 64) key.push(0);
  var ipad = key.map(function (x) { return x ^ 0x36; }), opad = key.map(function (x) { return x ^ 0x5c; });
  var hmac = function (msg: number[]) { return sha(opad.concat(sha(ipad.concat(msg)))); };
  var u = hmac(enc(String(salt)).concat([0, 0, 0, 1])), t = u.slice();
  for (var i = 1; i < iter; i++) { u = hmac(u); for (var j = 0; j < 32; j++) t[j] ^= u[j]; }
  return Utilities.base64Encode(t.map(function (x) { return x > 127 ? x - 256 : x; }));
}
/** 次數寫在雜湊裡，以後要調高只改這個數字，舊的照樣認得。Cloudflare 免費方案一次呼叫只有 10 毫秒的運算時間，
 *  改密碼要算兩次；30000 次量起來和舊的算法差不多久（各約 5 毫秒），100000 次一次就要 14 毫秒，會登不進來。 */
var PBKDF2_ITER_ = 30000;
function pbkdf2B64_(pw: string, salt: string, iter: number) {
  if (typeof Utilities.pbkdf2Sha256 === 'function') return Utilities.pbkdf2Sha256(String(pw), String(salt), iter);
  return pbkdf2Fallback_(pw, salt, iter);
}
function hash_(pw: string, salt: string) {
  return 'pbkdf2$' + PBKDF2_ITER_ + '$' + pbkdf2B64_(pw, salt, PBKDF2_ITER_);
}
function verifyPw_(pw: string, salt: string, stored: string) {
  if (!salt || !stored) return false;
  var m = String(stored).match(/^pbkdf2\$(\d+)\$(.+)$/);
  if (m) {
    var iter = Number(m[1]);
    if (iter < 1000 || iter > 100000) return false;             // Cloudflare 一次最多算 100000 次
    return safeEq_(pbkdf2B64_(pw, salt, iter), m[2]);
  }
  return safeEq_(legacyHash_(pw, salt), stored);
}
/** 員工表裡新填的密碼：加密存起來，密碼格改成「已設定」。 */
function hashPlain_() {
  var t = staffTable_(), done = 0;
  staff_().forEach(function (a) {
    if (!a.plain) return;
    var salt = Utilities.getUuid().replace(/-/g, '');
    t.sh.getRange(a.row, t.col['密碼雜湊']).setNumberFormat('@').setValue(hash_(a.plain, salt));
    t.sh.getRange(a.row, t.col['鹽']).setNumberFormat('@').setValue(salt);
    t.sh.getRange(a.row, t.col['密碼']).setNumberFormat('@').setValue(SET_);
    done++;
  });
  if (done) { MEMO_.staff = null; bumpCache_(); pwColumnText_(); }
  return done;
}
/** 簡易觸發：任何工作表被編輯就讓網站快取失效；在員工表打完密碼就立刻加密。 */
function onEdit(e: GoogleAppsScript.Events.SheetsOnEdit) {
  bumpCache_();            // 有人直接改試算表：網站快取作廢，下次讀最新資料
  try {
    var sh = e && e.range && e.range.getSheet();
    if (!sh || sh.getName() !== STAFF_SHEET) return;
    if (props_().getProperty('workerUrl')) return;   // 接了 Cloudflare：由可安裝的 onSheetEdit 加密並同步
    var t = staffTable_();
    if (e.range.getColumn() <= t.col['密碼'] && e.range.getLastColumn() >= t.col['密碼']) hashPlain_();
  } catch (err) {}
}

function secret_() {
  var s = props_().getProperty('sessSecret');
  if (!s) { s = Utilities.getUuid() + Utilities.getUuid(); props_().setProperty('sessSecret', s); }
  return s;
}
function sign_(body: string) { return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(body, secret_())); }

/** 公開：帳號密碼登入。成功回傳登入憑證（12 小時有效）；同一帳號錯 10 次鎖 10 分鐘。 */
function login(id: string, pw: string) {
  closed_();
  id = nid_(id);
  pw = String(pw || '');
  var c = CacheService.getScriptCache(), fk = 'lf_' + id, fails = Number(c.get(fk) || 0), all = Number(c.get('lf_all') || 0);
  if (fails >= 10 || all >= 1000) throw new Error('locked');
  var a = acctOf_(id);
  if (a && a.plain) { hashPlain_(); a = acctOf_(id); }
  var why = !a ? 'no_account' : !a.on ? 'off_duty' : !a.salt || !a.hash ? 'no_pw' : !pw || !verifyPw_(pw, a.salt, a.hash) ? 'wrong_pw' : '';
  if (why) {
    c.put(fk, String(fails + 1), 600);
    c.put('lf_all', String(all + 1), 600);
    // 對外一律回 bad_login，不揭露帳號是否存在、是否在職、有無密碼；真正原因只寫入修改紀錄
    log_('登入失敗', id, why);
    throw new Error('bad_login');
  }
  if (!a.level) throw new Error('no_role');
  c.remove(fk);
  try { var t = staffTable_(); t.sh.getRange(a.row, t.col['最後登入']).setValue(new Date()); bumpCache_(); } catch (e) {}
  return ticket_(a, stamp_(a));
}
/** 發登入憑證（12 小時有效）：帳號|到期|stamp|簽章。 */
function ticket_(a: Acct, stamp: string) {
  var exp = Date.now() + SESS_HOURS * 3600e3, body = [a.id, exp, stamp].join('|');
  return { token: body + '|' + sign_(body), id: a.id, name: a.name, role: a.role, exp: exp };
}
/** 憑證裡的記號，和現在的不同就失效：用密碼登入的看密碼有沒有重設過；用 Google 登入的（g: 開頭）再加上 Email 有沒有換過。 */
function stamp_(a: Pick<Acct, 'salt'> & { email?: string }, google?: boolean) { return google ? 'g:' + revOf_([mailKey_(a.email!), a.salt]) : a.salt.slice(0, 8); }

/** 比對用的 Email：不分大小寫；Gmail 也不看點（a.b@gmail.com 和 ab@gmail.com 是同一個信箱）。不是 Email 就回空字串。 */
function mailKey_(x: string) {
  var m = String(x || '').trim().toLowerCase().split('@');
  if (m.length !== 2 || !m[0] || !m[1]) return '';
  return /^(gmail|googlemail)\.com$/.test(m[1]) ? m[0].replace(/\./g, '') + '@gmail.com' : m.join('@');
}
/**
 * 用 Google 帳號登入。只能由 worker/src/index.ts 驗證過 Google 的權杖之後呼叫，不可以登記到 Api.ts：
 * 這裡直接相信傳進來的 Email，登記了就等於任何人報一個 Email 就能登入。
 * u＝{email, own}（見 worker/src/google.ts）。在職的人裡剛好只有一位填這個 Email 才放行；
 * 對外一律回 google_denied，真正原因只寫入修改紀錄。
 * 還沒有人填這個 Email（第一次用）：回 google_new，請本人輸入管理員給的 4 位數代碼；帶著 code 再來一次就接上，
 * 之後不用再輸入。id、live 見 googleLink_。
 */
function googleLogin_(u: GoogleUser, code: string, id: string, live: string[]) {
  closed_();
  var key = mailKey_(u.email), hit = function () { return staff_().filter(function (x) { return x.on && key && mailKey_(x.email) === key; }); };
  var list = hit();
  if (list.length === 1 && list[0].plain) { hashPlain_(); list = hit(); }
  if (u.own && !list.length) return googleLink_(u, code, id, live);
  var a = list[0], why = !u.own ? 'Google 不能保證這個信箱是本人的（不是 Gmail，也不是機構的 Google 帳號）'
    : list.length > 1 ? '有 ' + list.length + ' 位在職人員填同一個 Email：' + list.map(function (x) { return x.name; }).join('、')
    : !a.id ? a.name + ' 還沒有帳號' : !a.level ? a.name + ' 還沒有職位' : '';
  if (why) {
    log_('登入失敗', u.email, 'Google 登入：' + why);
    throw new Error('google_denied');
  }
  try { var t = staffTable_(); t.sh.getRange(a.row, t.col['最後登入']).setValue(new Date()); bumpCache_(); } catch (e) {}
  return ticket_(a, stamp_(a, true));
}
/**
 * 第一次用 Google：憑代碼找到是哪一位，把這個 Email 填到他的資料。
 * 平常只要代碼。沒說帳號時猜一次等於每一組代碼都猜了一次，所以 Worker 替每一組各記一次（和 firstLogin 一樣最多 5 次）；
 * live＝還沒記滿的那幾組。記滿的要連帳號 id 一起填（code_id），這時就和 firstLogin 用同一套次數和作廢規則。
 */
function googleLink_(u: GoogleUser, code: string, id: string, live: string[]) {
  if (!code) throw new Error('google_new');
  var a: any, all = codesNow_();
  if (id) a = checkCode_(id, code, true);
  else {
    var open = all.filter(function (x) { return live.indexOf(codeSalt_(x)) >= 0; }), hit = open.filter(function (x) { return codeIs_(x, code); });
    a = hit[0];
    if (hit.length !== 1) {
      if (open.length) log_('登入失敗', u.email, 'Google 登入：代碼不對');
      throw new Error(hit.length || open.length < all.length ? 'code_id' : 'wrong_code');
    }
  }
  return withLock_(function () {
    var t = staffTable_(), put = function (c: string, v: any) { t.sh.getRange(a.row, t.col[c]).setNumberFormat('@').setValue(v); };
    put('Email', u.email);
    t.sh.getRange(a.row, t.col['最後登入']).setValue(new Date());
    clearFirstCode_(t, a.row);
    MEMO_.staff = null;
    bumpCache_();
    log_('接上 Google 帳號', a.name, u.email + (a.email && a.email !== u.email ? '（原本的 Email：' + a.email + '）' : ''));
    var now = acctOf_(a.id);
    return ticket_(now, stamp_(now, true));
  });
}
function parseTs_(s: string) {
  var m = String(s || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/);
  if (!m) return 0;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6] || 0)).getTime();
}
function fmtTs_(ms: number) { return Utilities.formatDate(new Date(ms), tz_(), 'yyyy-MM-dd HH:mm:ss'); }
function gen4Code_() {
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + '|' + Date.now() + '|' + Math.random(), Utilities.Charset.UTF_8);
  var n = (((bytes[0] & 0xff) << 24) | ((bytes[1] & 0xff) << 16) | ((bytes[2] & 0xff) << 8) | (bytes[3] & 0xff)) >>> 0;
  return String(n % 10000).padStart(4, '0');
}
/** 代碼在員工表裡存成「鹽|簽章」。只有 4 位數，普通雜湊一試就試得出來，所以用只有後端知道的金鑰簽。 */
function codeSig_(code: string, salt: string) { return sign_('code|' + salt + '|' + code); }
function codeSalt_(a: Acct) { return a.codeHash.split('|')[0]; }
function codeIs_(a: Acct, code: string) { return /^\d{4}$/.test(code) && safeEq_(a.codeHash, codeSalt_(a) + '|' + codeSig_(code, codeSalt_(a))); }
/** 現在還能用代碼的人。 */
function codesNow_() { return staff_().filter(function (a) { return a.on && a.id && a.level && a.codeHash && parseTs_(a.codeExp) > Date.now(); }); }
function clearFirstCode_(t: Table, row: number) {
  ['首次代碼雜湊', '代碼到期', '代碼錯誤次數'].forEach(function (c) {
    if (t.col[c]) t.sh.getRange(row, t.col[c]).setNumberFormat('@').setValue('');
  });
}
/** 產生一次性的 4 位數字代碼（7 天有效，錯 5 次作廢，只回傳這一次）：第一次用 Google 登入時輸入，或自己設第一個密碼。
 *  已經有密碼的人只能拿來接上 Google，密碼不變。 */
function issueFirstCode(rowOrId: any) {
  guard_('issueFirstCode');
  return withLock_(function () {
    MEMO_.staff = null;
    var a = accountByRef_(rowOrId);
    if (!a) throw new Error('no_account');
    needRank_(a);
    if (!a.id) throw new Error('need_id');
    if (!a.on) throw new Error('off_duty');
    if (!a.level) throw new Error('no_role');
    if (used_(a)) need_('staff.password');                        // 已經有人在用的帳號：拿到代碼就能用他的帳號
    return issueCode_(a);
  });
}
/** 重設一個已有密碼的帳號，回到「首次登入」：清掉舊密碼（舊登入立即失效），並產生新的 4 位代碼。 */
function resetToFirstLogin(rowOrId: any) {
  guard_('resetToFirstLogin');
  return withLock_(function () {
    MEMO_.staff = null;
    var a = accountByRef_(rowOrId);
    if (!a) throw new Error('no_account');
    needRank_(a);
    if (a.id === SESSION_.id) throw new Error('self_reset');
    if (!a.id) throw new Error('need_id');
    if (!a.on) throw new Error('off_duty');
    if (!a.level) throw new Error('no_role');
    var t = staffTable_();
    ['密碼雜湊', '鹽', '密碼'].forEach(function (c) {
      if (t.col[c]) t.sh.getRange(a.row, t.col[c]).setNumberFormat('@').setValue('');
    });
    MEMO_.staff = null;
    log_('重設為首次登入', a.name, '帳號 ' + a.id + '（舊密碼與登入已失效）');
    return issueCode_(accountByRef_(a.row));
  });
}
/** 數字（列號）只當列號；字串一律當帳號。純數字帳號（例如 1234）不會被誤認成列號。 */
function accountByRef_(rowOrId: any) {
  return typeof rowOrId === 'number'
    ? staff_().filter(function (x) { return x.row === rowOrId; })[0]
    : acctOf_(nid_(rowOrId));
}
/** 寫入新代碼（呼叫端需已持有鎖）。回傳的 code 只給這一次。 */
function issueCode_(a: Acct) {
  {
    var t = staffTable_();
    var code: any, salt = Utilities.getUuid().replace(/-/g, ''), live = codesNow_();
    do code = gen4Code_(); while (live.some(function (x) { return codeIs_(x, code); }));      // 只輸入代碼就要認得出是誰，不能和別人的一樣
    var expStr = fmtTs_(Date.now() + FIRST_CODE_DAYS * 86400e3);
    t.sh.getRange(a.row, t.col['首次代碼雜湊']).setNumberFormat('@').setValue(salt + '|' + codeSig_(code, salt));
    t.sh.getRange(a.row, t.col['代碼到期']).setNumberFormat('@').setValue(expStr);
    t.sh.getRange(a.row, t.col['代碼錯誤次數']).setNumberFormat('@').setValue('0');
    MEMO_.staff = null;
    bumpCache_();
    var emailed = false;
    if (a.email && typeof useMail_ === 'function' && useMail_()) {
      try {
        mail_(a.email, '首次登入代碼', [
          '您好，' + escH_(a.name) + '：',
          '您的系統帳號為 <b>' + escH_(a.id) + '</b>，登入代碼為 <b style="font-size:20px;letter-spacing:2px">' + code + '</b>。',
          (/@(gmail|googlemail)\.com$/i.test(a.email) ? '請在登入畫面按「使用 Google 帳號登入」，選這個 Gmail 就能進入，不用輸入代碼。'
            : '請在登入畫面按「使用 Google 帳號登入」，選好帳號後輸入代碼，之後就不用再輸入。') +
            (a.hash ? '原本的密碼不變。' : '不用 Google 的話，請按「第一次登入」，用帳號和代碼設定密碼（至少 6 個字）。') + '代碼 7 天內有效、用過即失效，輸入錯誤 5 次會自動作廢。'
        ]);
        emailed = true;
      } catch (e) {}
    }
    log_('首次代碼', a.name, '帳號 ' + a.id + '（7 天有效' + (emailed ? '，已寄信' : '') + '）');
    return { id: a.id, name: a.name, code: code, expires: expStr, emailed: emailed };
  }
}
/** 帳號和代碼都對才回傳這個人。錯 5 次該組代碼作廢，並沿用 10 次鎖定。withPw＝已經有密碼的人也可以（接上 Google）。 */
function checkCode_(id: string, code: string, withPw?: boolean) {
  var c = CacheService.getScriptCache(), fk = 'lf_' + id, fails = Number(c.get(fk) || 0), all = Number(c.get('lf_all') || 0);
  if (fails >= 10 || all >= 1000) throw new Error('locked');
  var bumpLf = function () { c.put(fk, String(fails + 1), 600); c.put('lf_all', String(all + 1), 600); };
  var a = acctOf_(id);
  if (a && a.plain) { hashPlain_(); a = acctOf_(id); }
  // 不揭露帳號是否存在或狀態，一律回 wrong_code
  if (!a || !a.on || !a.level || (a.hash && !withPw) || !a.codeHash) {
    bumpLf();
    throw new Error('wrong_code');
  }
  var expMs = parseTs_(a.codeExp);
  if (!expMs || Date.now() > expMs) {
    withLock_(function () { clearFirstCode_(staffTable_(), a.row); MEMO_.staff = null; bumpCache_(); });
    bumpLf();
    throw new Error('expired_code');
  }
  if (!codeIs_(a, code)) {
    var invalidated = false;
    withLock_(function () {
      MEMO_.staff = null;
      var cur = acctOf_(id), t = staffTable_();
      if (!cur || !cur.codeHash) return;
      var nf = (cur.codeFails || 0) + 1;
      if (nf >= FIRST_CODE_MAX_FAILS) { clearFirstCode_(t, cur.row); invalidated = true; }
      else t.sh.getRange(cur.row, t.col['代碼錯誤次數']).setNumberFormat('@').setValue(String(nf));
      MEMO_.staff = null;
      bumpCache_();
    });
    bumpLf();
    throw new Error(invalidated ? 'expired_code' : 'wrong_code');
  }
  c.remove(fk);
  return a;
}
/** 公開：首次登入自行設定密碼（驗證 4 位一次性代碼，通過後直接回傳登入憑證）。 */
function firstLogin(id: string, code: string, newPw: string) {
  closed_();
  id = nid_(id);
  code = String(code || '').trim();
  newPw = String(newPw || '');
  checkCode_(id, code);
  if (newPw.length < 6) throw new Error('bad_pw');
  return withLock_(function () {
    MEMO_.staff = null;
    var cur = acctOf_(id), t = staffTable_();
    if (!cur || !cur.on || !cur.level || cur.hash || !cur.codeHash) throw new Error('wrong_code');
    var salt = Utilities.getUuid().replace(/-/g, '');
    t.sh.getRange(cur.row, t.col['密碼雜湊']).setNumberFormat('@').setValue(hash_(newPw, salt));
    t.sh.getRange(cur.row, t.col['鹽']).setNumberFormat('@').setValue(salt);
    t.sh.getRange(cur.row, t.col['密碼']).setNumberFormat('@').setValue(SET_);
    t.sh.getRange(cur.row, t.col['最後登入']).setValue(new Date());
    clearFirstCode_(t, cur.row);
    MEMO_.staff = null;
    bumpCache_();
    log_('首次設密碼', cur.id, '');
    return ticket_(cur, stamp_({ salt: salt }));
  });
}
/** 驗證登入憑證：簽章正確、沒過期、沒登出過、帳號仍在職、密碼沒被重設過（用 Google 登入的，Email 也沒換過）。 */
function session_(tok: string) {
  var p = String(tok || '').split('|');
  if (p.length !== 4 || !(Number(p[1]) >= Date.now()) || !safeEq_(sign_(p.slice(0, 3).join('|')), p[3])) return null;
  var a = acctOf_(p[0]);
  if (!a || !a.on || !a.level || !safeEq_(stamp_(a, p[2].indexOf('g:') === 0), p[2])) return null;
  if (outs_(a.id).indexOf(outMark_(p)) >= 0) return null;
  TOKEN_ = p;
  return sessionOf_(a);
}
/** 這次呼叫用的登入憑證（拆開的四段），登出時用。 */
var TOKEN_: any = null;
/** 登出過的憑證記在指令碼屬性 out:<帳號>，寫成「到期.簽章前 16 碼」，逗號分開。到期的本來就不能用，讀的時候略過、下次登出時清掉。 */
function outs_(id: string) {
  return String(props_().getProperty('out:' + id) || '').split(',').filter(function (x) { return Number(x.split('.')[0]) > Date.now(); });
}
function outMark_(p: string[]) { return p[1] + '.' + p[3].slice(0, 16); }
/** 登出：這一張登入憑證馬上失效。同一個人在別台裝置上的登入不受影響；要全部登出就重設密碼。 */
function logout() {
  guard_('logout');
  if (TOKEN_) props_().setProperty('out:' + SESSION_.id, outs_(SESSION_.id).concat(outMark_(TOKEN_)).slice(-200).join(','));
  return { ok: true };
}
function sessionOf_(a: Acct) { return { id: a.id, name: a.name, role: a.role, roles: a.roles, level: a.level, titles: a.titles, campus: a.campus, email: a.email }; }

/** 自己改密碼。 */
function changePassword(oldPw: string, newPw: string) {
  guard_('changePassword');
  newPw = String(newPw || '');
  if (newPw.length < 6) throw new Error('bad_pw');
  var a = acctOf_(SESSION_.id);
  if (!a || !verifyPw_(String(oldPw || ''), a.salt, a.hash)) throw new Error('bad_login');
  return withLock_(function () {
    var t = staffTable_(), salt = Utilities.getUuid().replace(/-/g, '');
    t.sh.getRange(a.row, t.col['密碼雜湊']).setNumberFormat('@').setValue(hash_(newPw, salt));
    t.sh.getRange(a.row, t.col['鹽']).setNumberFormat('@').setValue(salt);
    MEMO_.staff = null;
    log_('改密碼', a.id, '');
    return ticket_(a, stamp_({ salt: salt }));
  });
}

/** 這個帳號已經有人在用：設過密碼，或登入過（可能只用 Google 登入，沒有密碼）。 */
function used_(a: Acct) { return !!(a.hash || a.plain || a.last); }
/** 一位人員的版本代號（最後登入、代碼這些系統自己寫的不算）。 */
function accountRev_(a: Acct) { return revOf_([a.row, a.id, a.name, a.title, a.dept, a.campus, a.titles, a.roles, a.email, a.on, !!(a.hash || a.plain)]); }
/** 人員管理：列出全部員工（不含密碼雜湊）。 */
function listAccounts() {
  guard_('listAccounts');
  return staff_().map(function (a) {
    return { row: a.row, rev: accountRev_(a), id: a.id, name: a.name, title: a.title, dept: a.dept, campus: a.campus, titles: a.titles.join('、'), role: a.role, roles: a.roles,
             email: a.email, on: a.on, hasPw: !!(a.hash || a.plain), hasCode: !!(a.codeHash && parseTs_(a.codeExp) > Date.now()), last: a.last.slice(0, 16) };
  });
}
function listStaffPage() {
  guard_('listStaffPage');
  return { list: listAccounts(), campuses: campusList_(), hq: HQ_, org: setting_('機構名稱'), duties: allDuties_().map(function (d) { return d.title; }) };
}
/** 人員管理：新增或修改；有填密碼才重設（舊的登入會失效，且需要「重設別人的密碼」權限）。
 *  職位用 o.roles（陣列）；o.role（單一職位）是舊版前端用的。 */
function saveAccount(o: Input) {
  guard_('saveAccount');
  o = o || {};
  var id = nid_(o.id), name = String(o.name || '').trim().slice(0, 40), pw = String(o.pw || '');
  var given = (Array.isArray(o.roles) ? o.roles : String(o.role || '').split(/[、,，]+/))
    .map(function (x: any) { return String(x).trim(); }).filter(function (x: any) { return x; });
  var email = String(o.email || '').trim().slice(0, 100);
  if (id && !/^[a-z0-9_.-]{2,40}$/.test(id)) throw new Error('bad_id');
  if (!name) throw new Error('bad_name');
  if (!given.every(isRole_)) throw new Error('bad_role');
  given = parseRoles_(given.join('、'));
  if (pw && pw.length < 6) throw new Error('bad_pw');
  if (pw && !id) throw new Error('need_id');
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('bad_email');
  return withLock_(function () {
    MEMO_.staff = null;
    var t = staffTable_(), list = staff_();
    var row = Number(o.row) || 0;
    var cur = row ? list.filter(function (a) { return a.row === row; })[0] || null : null;
    if (cur) {
      needRank_(cur);
      checkRev_(o.rev, accountRev_(cur));
      // 改帳號等於讓對方登不進來，還能用空出來的帳號另開一個；換 Email 等於換成另一個 Google 帳號能登入。
      // 所以都和重設密碼一樣要「重設別人的密碼」
      if ((pw || id !== cur.id || email.toLowerCase() !== cur.email.toLowerCase()) && used_(cur)) need_('staff.password');
      // 舊版前端只認得一個職位：職位沒改時，保留原本的全部職位
      if (!Array.isArray(o.roles) && given.length === 1 && given[0] === cur.role) given = cur.roles;
    } else if (row) {                                             // 原本那一列已經不在了，不要變成新增
      if (o.rev) conflict_();
      throw new Error('no_account');
    }
    // 職務決定能填、能審哪些表，所以要有「管理職務負責人」才能改（不然可以改自己的職務拿到別的表）
    var titles = o.titles == null ? null : splitTitles_(o.titles).join('、');
    if (titles === (cur ? cur.titles.join('、') : '')) titles = null;
    if (titles != null) {
      need_('duties.manage');
      var had = cur ? cur.titles : [], got = splitTitles_(titles);
      checkDuty_(had.concat(got).filter(function (x: string) { return had.indexOf(x) < 0 || got.indexOf(x) < 0; }));
    }
    // 院區決定看得到哪些資料：自己只看得到一個院區的人，不能把人（包括自己）改到總部或別的院區
    var campus = o.campus == null ? null : String(o.campus).trim().slice(0, 20);
    if (campus != null && !allCampus_(SESSION_) && campusBy_({ campus: campus }) !== campusBy_(cur || SESSION_)) throw new Error('campus_only');
    if (id && list.some(function (a) { return a.id === id && a.row !== row; })) throw new Error('dup_id');
    // 已刪除的人用過的帳號：他的紀錄還認這個帳號，換一個人用就會變成那個人的。同一個人（同名）加回來可以
    var old = id && !(cur && cur.id === id) && gone_('id', id);
    if (old && old.name !== name) throw new Error('gone_id');
    var next = given.length ? given : cur ? cur.suggest : [];      // 職位留空＝照「建議系統職位」
    checkNewRoles_(next, cur ? cur.roles : []);
    if (cur && cur.on && cur.roles.indexOf(TOP_ROLE) >= 0 && (o.on === false || !id || next.indexOf(TOP_ROLE) < 0) &&
        !list.some(function (a) { return a.row !== row && a.on && a.id && a.roles.indexOf(TOP_ROLE) >= 0; })) throw new Error('last_admin');
    var made = !row;
    if (made) row = newRow_(t.sh);
    var before = rowNow_(t, row);
    var put = function (c: string, v: any) { if (t.col[c]) t.sh.getRange(row, t.col[c]).setNumberFormat('@').setValue(v); };
    put('姓名', name);
    if (o.title != null) put('職稱', String(o.title).trim().slice(0, 30));
    if (o.dept != null) put('部門', String(o.dept).trim().slice(0, 30));
    if (campus != null) put('院區', campus);
    put('帳號', id);
    put('系統職位', given.join('、'));
    put('Email', email);
    put('在職', o.on === false ? '否' : '是');
    if (titles != null) {
      var tc = dutyColOf_(t);
      if (!tc) { MEMO_['tbl_' + STAFF_SHEET] = null; t = table_(STAFF_SHEET, STAFF_COLS.concat(['對應總表職稱'])); tc = t.col['對應總表職稱']; }
      t.sh.getRange(row, tc).setNumberFormat('@').setValue(titles);
    }
    if (pw) {
      var salt = Utilities.getUuid().replace(/-/g, '');
      put('密碼雜湊', hash_(pw, salt)); put('鹽', salt); put('密碼', SET_);
      clearFirstCode_(t, row);
    }
    MEMO_.staff = null;
    // 新增的人還原時不刪，只改成不在職
    var after = rowNow_(t, row), d = { s: STAFF_SHEET, id: id, name: name, row: row, pw: !!pw, made: made, c: made ? {} : cellDiff_(before, after, STAFF_UNDO) };
    if (made && o.on !== false) d.c['在職'] = ['否', cellSum_(after['在職'])];
    log_('人員', name, (id ? '帳號 ' + id + '，' : '') + '職位 ' + (given.join('、') || '（依建議）') + (pw ? '，重設密碼' : ''), Object.keys(d.c).length ? { type: 'staff', data: d } : null);
    return listAccounts();
  });
}

/** 密碼和代碼的欄位：不存進還原資料。 */
var STAFF_SECRET = ['密碼', '密碼雜湊', '鹽', '首次代碼雜湊', '代碼到期', '代碼錯誤次數'];
/**
 * 刪除人員（o.row、o.rev）：從名單上拿掉，馬上不能登入；負責的職務、指定他填寫或審核的表單也一起拿掉。填過的紀錄都留著。
 * 那一列不抽掉，只清空、「在職」寫「已刪除」：網站用列號認人，抽掉的話後面的人會全部往前移，別人開著的畫面就會改到別人。
 * 填過或審過紀錄的多留姓名、帳號、院區，那些紀錄才知道算哪個院區（campusOf_）。
 */
function deleteAccount(o: Input) {
  guard_('deleteAccount');
  o = o || {};
  return withLock_(function () {
    MEMO_ = {};                                                   // 等鎖的時候別人可能改過
    var a = staff_().filter(function (x) { return x.row === Number(o.row); })[0];
    if (!a) throw new Error('no_account');
    if (a.id && a.id === SESSION_.id) throw new Error('self_delete');      // 系統管理員只有系統管理員能刪，不能刪自己就一定還有一位
    needRank_(a);
    checkRev_(o.rev, accountRev_(a));
    if (used_(a)) need_('staff.password');                        // 和改別人的帳號一樣：對方登不進來，帳號也空出來了
    if (a.titles.length) { need_('duties.manage'); checkDuty_(a.titles); }
    var kept = recRows_().some(function (r) { return a.id && (r.by === a.id || r.reviewerId === a.id) || r.byName === a.name; });
    var t = staffTable_(), was = rowNow_(t, a.row), left: Dict<string> = { '在職': GONE_ };
    if (kept) ['姓名', '帳號', '院區'].forEach(function (h) { left[h] = cellText_(was[h]); });
    var items = dropAssign_(a);
    t.sh.getRange(a.row, 1, 1, t.w).setNumberFormat('@').setValues([t.head.map(function (h) { return left[h] || ''; })]);
    STAFF_SECRET.forEach(function (h) { delete was[h]; });
    MEMO_ = {};
    log_('刪除人員', a.name, a.id ? '帳號 ' + a.id : '', { type: 'staffDel', data: { row: a.row, cells: was, used: used_(a), pw: !!(a.hash || a.plain), items: items } });
    return listAccounts();
  });
}
/** 把一個人從「指派」拿掉，回傳還原用的 items。拿掉後沒有人的，就照負責單位、督促單位。 */
function dropAssign_(a: Acct) {
  var t = table_(ASSIGN_SHEET, ASSIGN_HEAD), items: UndoItem[] = [], only = staff_().filter(function (x) { return x.name === a.name; }).length === 1;
  rows_(t).forEach(function (r) {
    var seen = watch_(t, r._row);
    ['填寫人', '審核人'].forEach(function (h) {
      var list = str_(r[h]).split(/[、,，\s]+/).filter(Boolean);
      var rest = list.filter(function (x) { return !(a.id && nid_(x) === a.id || only && x === a.name); });
      if (rest.length < list.length) t.sh.getRange(r._row, t.col[h]).setNumberFormat('@').setValue(rest.join('、'));
    });
    items = items.concat(seen().items);
  });
  return items;
}

/** 職務的高低，由上到下；用字比對，之後新增的「照服組長」「副院長」這些也排得進去。沒列到的排最後。 */
var DUTY_RANK = [/負責人|董事長|理事長/, /執行長/, /總監/, /院長/, /主任/, /護理長/, /督導|長$/, /管理人/, /護理師/, /藥劑?師/, /營養師/, /治療師/, /社工/, /會計/, /行政|人事/, /照服員|照顧/, /司機/, /廚/, /清潔/];
/** 數字小的在上面。「副○○」緊接在「○○」後面。 */
function dutyRank_(t: string) {
  for (var i = 0; i < DUTY_RANK.length; i++) if (DUTY_RANK[i].test(t)) return i * 2 + (/^副/.test(t) ? 1 : 0);
  return DUTY_RANK.length * 2;
}
/** 設定裡的「職務清單」：在網站上新增的職務，還沒有表單、還沒有人負責也留得住。 */
var DUTY_LIST = '職務清單';
/** 設定某個職稱由哪些人負責，回傳 {names: 負責的人, items: 還原用}。all＝連選人名單上看不到的人也一起改。 */
function putDuty_(title: string, want: any, all?: any) {
  var t = staffTable_(), tc = dutyColOf_(t), names: string[] = [], items: UndoItem[] = [];
  if (!tc) { MEMO_['tbl_' + STAFF_SHEET] = null; t = table_(STAFF_SHEET, STAFF_COLS.concat(['對應總表職稱'])); tc = t.col['對應總表職稱']; }
  staff_().forEach(function (a) {
    if (hiddenAcct_(a) && !all) return;                           // 畫面上看不到的人不動
    var has = a.titles.indexOf(title) >= 0, on = want.indexOf(a.row) >= 0 && a.on;
    if (on) names.push(a.name);
    if (has === on) return;
    var list = on ? a.titles.concat([title]) : a.titles.filter(function (x: any) { return x !== title; });
    var seen = watch_(t, a.row);
    t.sh.getRange(a.row, tc).setNumberFormat('@').setValue(list.join('、'));
    items = items.concat(seen().items);
  });
  return { names: names, items: items };
}
/** 存「職務清單」，回傳還原用的 items；沒變就是空的。 */
function putDutyList_(list: string[]): UndoItem[] {
  var was = setting_(DUTY_LIST), v = list.join('、');
  if (v === was) return [];
  saveSetting_(DUTY_LIST, v);
  return [{ s: SETTINGS_SHEET, k: DUTY_LIST, name: '', c: { '值': [was, cellSum_(v)] } }];
}

/** 加到職位權限的職務。 */
function permDuties_() { return Object.keys(permOverrides_()).filter(function (k) { return k.indexOf(DUTY_) === 0; }).map(function (k) { return k.slice(DUTY_.length); }); }
/** 全部職務：表單清單「負責單位／督促協助單位」裡出現的每個職稱、「職務清單」、職位權限和人員身上的。照職務高低排，一樣高的負責的表多的在前。 */
function allDuties_() {
  var map: Dict = {};
  var add = function (t: string, f: Form, kind: 'resp' | 'sup') {
    var d = map[t] || (map[t] = { title: t, resp: 0, respSys: 0, sup: 0 });
    if (kind === 'resp') { d.resp++; if (f.sys) d.respSys++; } else d.sup++;
  };
  forms_().forEach(function (f) {
    splitTitles_(f.resp).forEach(function (t) { add(t, f, 'resp'); });
    splitTitles_(f.sup).forEach(function (t) { if (splitTitles_(f.resp).indexOf(t) < 0) add(t, f, 'sup'); });
  });
  staff_().reduce(function (l, a) { return l.concat(a.titles); }, splitTitles_(setting_(DUTY_LIST)).concat(permDuties_()))
    .forEach(function (t: any) { if (!map[t]) map[t] = { title: t, resp: 0, respSys: 0, sup: 0 }; });
  return Object.keys(map).map(function (k) { return map[k]; })
    .sort(function (x, y) { return dutyRank_(x.title) - dutyRank_(y.title) || y.respSys - x.respSys || y.resp - x.resp || y.sup - x.sup || x.title.localeCompare(y.title); });
}
/** 職務負責人頁：每個職務，以及目前對應到誰。
 *  能改職位權限的人才看得到 perms 和每個職務的 perm（勾了哪些；沒有這個欄位＝沒有加到職位權限）。 */
function listDuties() {
  guard_('listDuties');
  var staff = pickable_(), g = grants_(), top = can_('perms.manage'), listed = permDuties_(), duties = allDuties_();
  duties.forEach(function (d) {
    d.people = staff.filter(function (a) { return a.on && a.titles.indexOf(d.title) >= 0; }).map(function (a) { return a.row; });
    if (top && listed.indexOf(d.title) >= 0) d.perm = PERMS_.filter(function (p) { return g[dutyKey_(d.title)][p.key]; }).map(function (p) { return p.label; });
  });
  return {
    duties: duties, perms: top,
    staff: staff.map(function (a) {
      return { row: a.row, name: a.name, title: a.title, dept: a.dept, campus: a.campus, titles: a.titles.join('、'), canReview: permits_(keysOf_(a), 'review.do') };
    })
  };
}
/** 設定某個職稱由哪些人負責（o.title、o.rows＝員工列號）。只改「對應總表職稱」欄。o.perm＝要不要列在職位權限頁，沒給就不變。 */
function saveDuty(o: Input) {
  guard_('saveDuty');
  o = o || {};
  var title = cleanTitle_(o.title);
  if (!title || /[、,，\/\s]/.test(title)) throw new Error('bad_title');
  if (o.rows != null && !Array.isArray(o.rows)) throw new Error('bad_request');
  var want = (o.rows || []).map(Number);
  return withLock_(function () {
    MEMO_ = {};                                                   // 等鎖的時候別人可能改過
    checkDuty_([title]);
    var gr = listDutyPerm_(title, o.perm), r = putDuty_(title, want);
    MEMO_ = {};
    log_('職務', title, '負責人：' + (r.names.join('、') || '（無）') + (gr ? o.perm ? '；加到職位權限' : '；從職位權限拿掉' : ''), cellsUndo_(gr ? 'perms.manage' : 'duties.manage', r.items, gr));
    return listDuties();
  });
}
/** 新增職務（o.title，o.rows＝負責的人，可以不給；o.perm＝true 就列在職位權限頁）。名稱會寫進表單的「負責單位」和員工的職務，兩邊都用「、」分隔，所以不能有分隔符號。 */
function addDuty(o: Input) {
  guard_('addDuty');
  o = o || {};
  var title = String(o.title || '').trim();
  if (!title || title.length > 30 || title !== cleanTitle_(title) || /[、,，\/／\s]/.test(title)) throw new Error('bad_title');
  if (o.rows != null && !Array.isArray(o.rows)) throw new Error('bad_request');
  return withLock_(function () {
    MEMO_ = {};                                                   // 等鎖的時候別人可能改過
    if (listDuties().duties.some(function (d) { return d.title === title; })) throw new Error('dup_title');
    var gr = listDutyPerm_(title, o.perm);
    var list = putDutyList_(splitTitles_(setting_(DUTY_LIST)).concat([title])), r = putDuty_(title, (o.rows || []).map(Number));
    MEMO_ = {};
    log_('新增職務', title, '負責人：' + (r.names.join('、') || '（無）') + (gr ? '；加到職位權限' : ''), cellsUndo_(gr ? 'perms.manage' : 'duties.manage', list.concat(r.items), gr));
    return listDuties();
  });
}
/** 移除職務（o.title）：還有表單的負責單位或督促單位是它就不行。人員的職務和它的權限一起拿掉。 */
function deleteDuty(o: Input) {
  guard_('deleteDuty');
  var title = cleanTitle_((o || {}).title);
  return withLock_(function () {
    MEMO_ = {};
    var d = listDuties().duties.filter(function (x) { return x.title === title; })[0];
    if (!d) throw new Error('no_duty');
    if (d.resp || d.sup) throw new Error('duty_used');
    checkDuty_([title]);
    var none: Dict = {}; none[dutyKey_(title)] = null;
    var gr = putDutyPerms_(none);
    var list = putDutyList_(splitTitles_(setting_(DUTY_LIST)).filter(function (x) { return x !== title; })), r = putDuty_(title, [], true);
    MEMO_ = {};
    log_('移除職務', title, '', cellsUndo_('duties.manage', list.concat(r.items), gr));
    return listDuties();
  });
}

/** 改職務名稱（o.from → o.to）：表單清單的「負責單位」「督促協助單位」與員工的「對應總表職稱」一起改。
 *  新增職務留下的「職務清單」和職務的權限也一起改。新名稱已經存在就併入（同一張表、同一個人不會重複，權限照新名稱原本的）。例：社工行政 → 社工。 */
function renameDuty(o: Input) {
  guard_('renameDuty');
  o = o || {};
  var from = cleanTitle_(o.from), to = cleanTitle_(o.to);
  if (!from || !to || /[、,，\/\s]/.test(to)) throw new Error('bad_title');
  if (from === to) return listDuties();
  // 把一段「、」分隔的職稱字串中的 from 換成 to，去除重複。沒有變動時回傳 null。
  var swap = function (raw: Cell) {
    var parts = String(raw || '').split(/[、,，\/\n\s]+/).filter(function (x) { return x; });
    var hit = false, out: any[] = [];
    parts.forEach(function (p) {
      var c = cleanTitle_(p);
      if (c === from) { hit = true; c = to; }
      if (c && out.indexOf(c) < 0) out.push(c);
    });
    return hit ? out.join('、') : null;
  };
  return withLock_(function () {
    MEMO_ = {};
    checkDuty_([from, to]);
    var nForms = 0, nStaff = 0, items: any[] = [], mine = own_(permOverrides_(), dutyKey_(from)), move: Dict = {}, gr = null;
    var joined = listDuties().duties.some(function (d) { return d.title === to; });
    var ft = table_(FORMS_SHEET, ['序號', '負責單位', '督促協助單位']);
    rows_(ft).forEach(function (r) {
      if (!str_(r['序號'])) return;
      ['負責單位', '督促協助單位'].forEach(function (c) {
        var v = swap(r[c]);
        if (v == null) return;
        var seen = watch_(ft, r._row);
        ft.sh.getRange(r._row, ft.col[c]).setNumberFormat('@').setValue(v);
        items = items.concat(seen().items);
        nForms++;
      });
    });
    var t = staffTable_();
    var tc = dutyColOf_(t);
    if (!tc) { MEMO_['tbl_' + STAFF_SHEET] = null; t = table_(STAFF_SHEET, STAFF_COLS.concat(['對應總表職稱'])); tc = t.col['對應總表職稱']; }
    staff_().forEach(function (a) {
      if (a.titles.indexOf(from) < 0) return;
      var list: any[] = [];
      a.titles.forEach(function (x: any) { x = x === from ? to : x; if (list.indexOf(x) < 0) list.push(x); });
      var seen = watch_(t, a.row);
      t.sh.getRange(a.row, tc).setNumberFormat('@').setValue(list.join('、'));
      items = items.concat(seen().items);
      nStaff++;
    });
    var kept = swap(setting_(DUTY_LIST));
    if (kept != null) items = items.concat(putDutyList_(kept.split('、')));
    if (mine) {
      move[dutyKey_(from)] = null;
      if (!joined) move[dutyKey_(to)] = mine;
      gr = putDutyPerms_(move);
    }
    MEMO_ = {};
    log_('職務改名', from, '改為「' + to + '」：表單 ' + nForms + ' 格、人員 ' + nStaff + ' 位' + (mine && joined ? '，權限照「' + to + '」原本的' : ''), cellsUndo_('duties.manage', items, gr));
    return listDuties();
  });
}
