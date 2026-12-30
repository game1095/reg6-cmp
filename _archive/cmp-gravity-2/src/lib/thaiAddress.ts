// @ts-nocheck
/**
 * แยกข้อความจ่าหน้าเป็นช่อง และจับคู่กับ Master Address ของ CMP
 * ใช้แทนส่วนหาชื่อ ที่อยู่ เบอร์โทร และการจับคู่ตำบล/อำเภอ/จังหวัดเดิม
 * ลำดับการจับคู่: รหัสไปรษณีย์ -> จังหวัด -> อำเภอ -> ตำบล
 * หลักสำคัญ: ไม่เดาตำบล ถ้าบนซองไม่ได้เขียนตำบล จะคืนช่องตำบลว่างพร้อมรายชื่อให้เลือก
 */
const TH = 'ก-ฮะ-ฺเ-๎';
const clean = s => String(s ?? '').normalize('NFC')
  .replace(/[๐-๙]/g, c => c.charCodeAt(0) - 0xE50).replace(/[\u200b-\u200f\ufeff]/g, '')
  .replace(/ํา/g, 'ำ').replace(/ํ([่-๋])า/g, '$1ำ').replace(/เเ/g, 'แ').replace(/[–—−]/g, '-')
  .replace(/[ \t\u00a0]+/g, ' ').replace(/ *\n */g, '\n').trim();
const PALIAS = [[/กรุงเทพ(มหานคร|ฯ)?|กทม\.?|กทม/g, 'กรุงเทพมหานคร'], [/(พระนครศรี)?อยุธยา/g, 'พระนครศรีอยุธยา'], [/(?<!ตำบล ?|ต\. ?|ต )โคราช/g, 'นครราชสีมา']];

let ROWS = [], AMPHOE = new Map(), BYZIP = new Map();
export function setMasterAddress(list) {
  ROWS = []; AMPHOE = new Map(); BYZIP = new Map(); const seen = new Map();
  for (const m of list) {
    const key = m.subdistrict + '|' + m.district + '|' + m.province; let r = seen.get(key);
    if (r) { if (!r.zips.includes(String(m.postalcode))) r.zips.push(String(m.postalcode)); continue; }
    r = { t: m.subdistrict, a: m.district, p: m.province, zips: [String(m.postalcode)] }; seen.set(key, r); ROWS.push(r);
    const k = r.a + '|' + r.p; if (!AMPHOE.has(k)) AMPHOE.set(k, []); AMPHOE.get(k).push(r);
  }
  for (const r of ROWS) for (const z of r.zips) { if (!BYZIP.has(z)) BYZIP.set(z, []); BYZIP.get(z).push(r); }
}

// ¹ = ตำบล/แขวง  ² = อำเภอ/เขต  ³ = จังหวัด
function mark(s) {
  s = clean(s).replace(/[\n,]+/g, ' ');
  for (const [re, to] of PALIAS) s = s.replace(re, to);
  return s.replace(/(?<!สาม)ตำบล|แขวง|(?<!อบ)ต\.|(?<=^|\s)ต(?=\s)/g, ' ¹')
    .replace(/อำเภอ|(?<!หลัก|คีรี)เขต|(?<!ผ|พ|พ\.)อ\.|(?<=^|\s)อ(?=\s)/g, ' ²')
    .replace(/จังหวัด|(?<!บ)จ\.(?!ป\.ร)|(?<=^|\s)จ(?=\s)/g, ' ³')
    .replace(/([¹²³])\s+/g, '$1')
    .replace(/ +/g, ' ').trim();
}
const THRE = new RegExp('[' + TH + ']'), isTh = c => !!c && THRE.test(c);
// หาชื่อในข้อความ คืนคะแนน: มีคำนำหน้า 4, อยู่เดี่ยวๆ 2, ติดคำอื่น 0
function find(K, name, m) {
  let best = 0, bare = 0;
  for (let i = K.indexOf(name); i >= 0; i = K.indexOf(name, i + 1)) {
    const pre = K[i - 1], end = !isTh(K[i + name.length]);
    if (pre === m) best = Math.max(best, end ? 4 : 2.6 + Math.min(name.length, 12) * .05);
    else if (pre === '¹' || pre === '²' || pre === '³') continue;
    else if (!isTh(pre) && end) { bare++; best = Math.max(best, 2); }
  }
  return [best, bare];
}
function lev(a, b) {
  const n = b.length; let p = Array.from({ length: n + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) { const c = [i]; for (let j = 1; j <= n; j++) c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] !== b[j - 1])); p = c; }
  return p[n];
}
const sim = (a, b) => 1 - lev(a, b) / Math.max(a.length, b.length);
const ZIP = /(?<!\d)([1-9]\d{4})(?!\d)/g;

// ตัดวรรณยุกต์ สระบนล่าง และการันต์ ซึ่งเป็นส่วนที่ OCR ทำหล่นบ่อย
const bone = s => s.replace(/[ัิ-ฺ็-๎]/g, '');
/**
 * ซ่อมข้อความที่ OCR อ่านเพี้ยนก่อนจับคู่
 * - "ค.พุงสัง a.พุงใหญ่ 8. นคร" -> "ต.พุงสัง อ.พุงใหญ่ จ. นคร"
 * - "ตเขากะลา" (จุดหาย) และ "พยุหะ คีรี" (ชื่อถูกเว้นวรรค) เทียบกับชื่อที่มีจริงในรหัสไปรษณีย์นั้น
 */
function repair(s) {
  const W = '(?=\\s*[' + TH + ']{4})';
  s = s.replace(new RegExp('(?<=^|\\s)([ตอจ]) ?,(?=\\s*[' + TH + ']{3})', 'g'), '$1.');
  s = s.replace(new RegExp('(?<=^|[\\s\\d])[คด]\\.' + W, 'g'), 'ต.').replace(new RegExp('(?<=^|\\s)[aAoO]\\.' + W, 'g'), 'อ.')
    .replace(new RegExp('(?<!หมู่ ?|ม\\. ?|ที่ ?|ซอย ?|ซ\\. ?)(?<=\\s)[8๘]\\.(?=\\s*[' + TH + ']{4,}\\s*[1-9]\\d{4}(?!\\d))', 'g'), 'จ.')
    .replace(/(?<=^|[\s\d])ห[มน][ุู]?่?\s*(?=\d)/g, 'หมู่ ');
  const pool = [...s.matchAll(ZIP)].flatMap(m => BYZIP.get(m[1]) || []);
  for (const [f, m, pre] of [['t', 'ต', 'ตำบล|แขวง|ต\\.'], ['a', 'อ', 'อำเภอ|เขต|อ\\.'], ['p', 'จ', 'จังหวัด|จ\\.']])
    for (const n of new Set(pool.map(r => r[f]))) {
      if (n.length < 3) continue;
      s = s.replace(new RegExp('(?<![' + TH + '.])' + m + esc(n) + '(?![' + TH + '])', 'g'), m + '.' + n);
      if (n.length >= 5) s = s.replace(new RegExp('(?<=' + pre + '|\\s)' + [...n].map(esc).join(' ?') + '(?![' + TH + '])', 'g'), n);
    }
  return s;
}

/** คืน {row, zip, warn[], candidates[]} โดย row = null ถ้ายังชี้ตำบลเดียวไม่ได้ */
function resolve(text) {
  const zips = [...mark(text).matchAll(ZIP)].map(m => m[1]), known = zips.filter(z => BYZIP.has(z)), zip = known.at(-1);
  if (!zip) { const r = byName(text); if (zips.length) r.warn.push('รหัส ' + zips.at(-1) + ' ไม่มีในบัญชี CMP อาจอ่านตัวเลขผิด'); return r; }
  const z = byZip(text, zip);
  // ชื่อตำบล อำเภอ จังหวัดเขียนตรงบัญชีครบทั้งสาม แต่ไม่ตรงกับรหัส แปลว่าอ่านตัวเลขรหัสผิด
  if (!z.row || z.warn.length) { const n = run(text, false), b = n.top; delete n.top; if (n.row && !b.z && b.t >= 2.6 && b.a >= 2.6 && b.p >= 2) return n; }
  return z;
}
/**
 * เริ่มจากรหัสไปรษณีย์: รหัสบอกจังหวัดและจำกัดเหลือไม่กี่ตำบล แล้วจึงเทียบชื่ออำเภอและตำบลเฉพาะในกลุ่มนั้น
 * ชื่อที่ OCR อ่านเพี้ยนมากจึงยังจับคู่ได้ และไม่หลุดไปจังหวัดอื่น
 */
function byZip(text, zip) {
  const pool = BYZIP.get(zip), K = mark(text), tok = m => (K.match(new RegExp(m + '([' + TH + ']+)')) || [])[1] || '';
  const tokT = tok('¹'), tokA = tok('²'), out = run(text, false, pool); delete out.top; out.given = zip;
  if (out.row) { out.zip = zip; return out; }
  out.warn = [];
  const near = (t, names) => {
    const same = names.filter(n => bone(n) === bone(t)); if (same.length === 1) return same[0];
    const q = names.map(n => [sim(t, n), n]).sort((x, y) => y[0] - x[0]); return q[0][0] >= .5 && (q.length < 2 || q[0][0] - q[1][0] >= .1) ? q[0][1] : ''; 
  };
  const uniq = f => [...new Set(pool.map(f))], amphoes = uniq(r => r.a), provinces = uniq(r => r.p);
  // อำเภอ
  let a = amphoes.length === 1 ? amphoes[0] : amphoes.find(n => find(K, n, '²')[0] >= 2.6) || (tokA === 'เมือง' && amphoes.find(n => n.startsWith('เมือง'))) || (tokA && near(tokA, amphoes)) || '';
  let rows = a ? pool.filter(r => r.a === a) : pool;
  // ตำบล
  let t = '', how = '';
  if (tokT) { t = near(tokT, [...new Set(rows.map(r => r.t))]); how = t && bone(t) === bone(tokT) ? '' : 'ชื่อตำบลบนซองอ่านได้ "' + tokT + '" ระบบเลือกชื่อที่ใกล้ที่สุดในรหัส ' + zip; }
  else if (pool.length === 1 && (!tokA || sim(tokA, pool[0].a) >= .5 || tokA === 'เมือง')) { t = pool[0].t; how = 'ไม่พบชื่อตำบลบนซอง แต่รหัส ' + zip + ' มีตำบลเดียว'; }
  const hit = t ? rows.filter(r => r.t === t) : [];
  if (hit.length === 1) { out.row = hit[0]; out.zip = zip; out.candidates = []; if (how) out.warn.push(how); return out; }
  out.candidates = hit.length ? hit : rows; if (provinces.length === 1) out.partial = { a, p: provinces[0] };
  if (tokT) out.warn.push('ไม่พบ "' + tokT + '" ในรหัส ' + zip);
  return out;
}
function byName(text) {
  const r = run(text, false), b = r.top;
  delete r.top;
  // รอบสองยอมให้สะกดคลาดเคลื่อน ใช้เฉพาะเมื่อรอบแรกหาไม่ครบ
  if (r.row && b.a && (b.p || b.z)) return r;
  const f = run(text, true); delete f.top;
  return f.row || !r.row ? f : r;
}
function run(text, allowFuzzy, rows = ROWS) {
  const K = mark(text), zips = [...K.matchAll(ZIP)].map(m => m[1]), zip = zips.at(-1) || '';
  const tok = m => (K.match(new RegExp(m + '([' + TH + ']+)')) || [])[1] || '';
  const tokT = tok('¹'), tokA = tok('²'), tokP = tok('³');
  const memo = new Map();
  const score = (kind, name, marker, tk) => {
    const key = kind + name; let v = memo.get(key); if (v) return v;
    let [s, bare] = find(K, name, marker), fuzzy = false;
    if (!s && tk && allowFuzzy) { const q = sim(tk, name); if (q >= .62) { s = 3 * q; fuzzy = true; } }
    memo.set(key, v = { s, bare, fuzzy }); return v;
  };
  let best = [], top = 0;
  for (const r of rows) {
    const P = score('p', r.p, '³', tokP), T = score('t', r.t, '¹', tokT);
    let A = score('a', r.a, '²', tokA);
    if (r.a === 'เมือง' + r.p || r.a === r.p) {            // "อ.เมือง" = เมืองนครสวรรค์
      const s = tokA === 'เมือง' ? 3.6 : find(K, 'เมือง', '²')[0] ? 2 : 0;
      if (s > A.s || A.fuzzy && s) A = { s, bare: 0, fuzzy: false };
    }
    let t = T.s; if (t && !T.fuzzy && t <= 2 && r.t === r.a && A.s <= 2 && T.bare < 2) t = 0;
    const p = P.s || (r.a === 'เมือง' + r.p && A.s >= 4 ? 2 : 0);
    const z = zip && r.zips.includes(zip) ? 4 : 0;
    const s = t + A.s + p + z;
    if (s <= 0 || s < top - 1e-6) continue;
    if (s > top + 1e-6) { top = s; best = []; }
    best.push({ r, t, a: A.s, p, z, fuzzy: (T.fuzzy && t > 0) || (A.fuzzy && A.s > 0) || (P.fuzzy && P.s > 0) });
  }
  const warn = [], b = best[0], out = { row: null, zip: '', warn, candidates: [], given: zip, top: b };
  if (!b || top < 4) return out;
  if (!b.t) {
    const same = b.a ? AMPHOE.get(b.r.a + '|' + b.r.p) : b.z ? best.map(x => x.r) : [];
    const one = new Set(best.map(x => x.r.a + x.r.p)).size === 1;
    out.candidates = one || !b.a ? same.slice(0, 80) : best.map(x => x.r).slice(0, 80);
    if (one) out.partial = { a: b.r.a, p: b.r.p };
    if (tokT) warn.push('ไม่พบ "' + tokT + '" ในอำเภอนี้');
    return out;
  }
  if (best.length > 1 || (!b.a && !b.z && !b.p)) { out.candidates = best.map(x => x.r).slice(0, 80); return out; }
  if (!b.a && !b.z) { out.candidates = [b.r]; return out; }
  out.row = b.r;
  if (b.fuzzy) warn.push('สะกดไม่ตรงบัญชี CMP ระบบเลือกชื่อที่ใกล้ที่สุดให้');
  if (b.z) out.zip = zip;
  else { out.zip = b.r.zips[0]; if (zip) warn.push('รหัสบนซองคือ ' + zip + ' แต่ CMP ใช้ ' + b.r.zips.join('/')); else if (b.r.zips.length > 1) warn.push('ตำบลนี้มีหลายรหัส: ' + b.r.zips.join(', ')); }
  return out;
}

// ---- เบอร์โทร ----
const PHONE = /(?<!\d)(?:\+?66[-. ]?0?|0)[-. ]?(?:[689](?:[-. ]?\d){8}|[23457](?:[-. ]?\d){7})(?!\d)/g;
const phoneFix = s => { let d = clean(s).replace(/(ต่อ|ext\.?)\s*\d+.*$/i, '').replace(/\D/g, ''); if (d.length > 10 && d.startsWith('66')) d = '0' + d.slice(2).replace(/^0/, ''); return d; };
const phoneOk = d => /^(0[689]\d{8}|0[23457]\d{7})$/.test(d);
// เบอร์ที่ไม่เข้าเกณฑ์ CMP เช่น 017-872-2664 ยังต้องอ่านออกมาให้เห็น ไม่ปล่อยให้ไปปนในที่อยู่
const ANYTEL = /(?<![\d/-])0\d{1,2}[-. ]\d{3}[-. ]?\d{3,4}(?![\d/-])|(?<=(?:โทร|เบอร์|มือถือ|tel|phone|mobile)[^\d\n]{0,12})0\d(?:[-. ]?\d){6,8}(?![\d/-])/gi;
const LONE = new RegExp('(?:^|(?<=\\s))(?:(?:เบอร์\\s*)?(?:หมายเลข)?(?:โทรศัพท์|โทร|มือถือ|เบอร์|tel|phone|mobile)?\\s*[.:]*|[^\\s\\d:]{1,6}\\s*[:：])\\s*☎(?:\\s*ต่อ\\s*[\\d-]+)?', 'gi');
function phones(s) { return [...clean(s).matchAll(PHONE)].map(m => phoneFix(m[0])).filter(phoneOk); }

// เลขพัสดุมาตรฐาน S10 พร้อมหลักตรวจสอบ
function trackOk(s) {
  const m = /^[A-Z]{2}(\d{8})(\d)[A-Z]{2}$/.exec(s); if (!m) return false;
  const w = [8, 6, 4, 2, 3, 5, 9, 7], n = 11 - [...m[1]].reduce((a, d, i) => a + d * w[i], 0) % 11;
  return +m[2] === (n === 10 ? 0 : n === 11 ? 5 : n);
}

const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function stripRegion(s, res) {
  const cut = (pre, names) => { for (const n of names) if (n) s = s.replace(new RegExp('(?:' + pre + ')\\s*' + esc(n) + '(?![' + TH + '])', 'g'), ' '); };
  const m = mark(s), tk = c => (m.match(new RegExp(c + '([' + TH + ']+)')) || [])[1];
  const r = res.row || res.partial || {};
  const alias = r.p === 'กรุงเทพมหานคร' ? ['กรุงเทพฯ', 'กรุงเทพ', 'กทม.', 'กทม'] : r.p === 'พระนครศรีอยุธยา' ? ['อยุธยา'] : r.p === 'นครราชสีมา' ? ['โคราช'] : [];
  const muang = r.a && r.a.startsWith('เมือง') ? ['เมือง ' + r.p, 'เมือง'] : [];
  cut('ตำบล|แขวง|(?<!อบ)ต\\.?', [r.t, tk('¹')]); cut('อำเภอ|เขต|อ\\.?', [r.a, ...muang, tk('²')]); cut('จังหวัด|(?<!บ)จ\\.?', [r.p, ...alias, tk('³')]);
  for (const n of [r.a, ...muang, r.p, ...alias, r.t]) if (n) s = s.replace(new RegExp('(?<![' + TH + '.])' + esc(n) + '(?![' + TH + '])\\s*$'), ' ').replace(/[\s,]+$/, '');
  // ชื่อจังหวัด/อำเภอท้ายข้อความที่สะกดเพี้ยนเล็กน้อย (เช่นจาก OCR)
  const w = s.trim().split(/\s+/), z = w.at(-1); if (w.length > 1 && z.length > 4 && [r.p, r.a].some(n => n && sim(z, n) >= .75)) s = w.slice(0, -1).join(' ');
  return s;
}
const LABEL = /^(?:กรุณาส่ง|กรุณานำส่ง|ผู้รับ|ผู้ส่ง|นามผู้รับ|นามผู้ส่ง|ชื่อ-?(?:นาม)?สกุล|ชื่อ|ที่อยู่|จาก|ถึง|เรียน|ส่งถึง|to\b|from\b)\s*[:：]?\s*/i;
const START = /(?:บ้านเลขที่|เลขที่|หมู่ที่|หมู่บ้าน|หมู่|ม\.\s*\d|ซอย|ซ\.|ถนน|ถ\.|อาคาร|(?<![\dA-Za-z])\d+(?:[/-]\d+)*(?:\s|$|[ก-ฮ]))/;

/** ข้อความรวมช่องเดียวของคนหนึ่งคน -> {name, tel, address, res} */
function person(raw) {
  let s = repair(clean(raw).replace(/^"|"$/g, '').replace(/\((0\d{1,2})\)[ -]*(?=\d)/g, '$1-'));
  let tel = phones(s)[0] || '', telWarn = '';
  if (!tel) {
    const odd = [...s.matchAll(ANYTEL)].map(m => m[0].replace(/\D/g, ''))[0];
    if (odd) { tel = odd; telWarn = 'เบอร์โทร ' + odd + ' ไม่ตรงเกณฑ์ CMP (มือถือ 10 หลักขึ้นต้น 06 08 09 หรือเบอร์บ้าน 9 หลักขึ้นต้น 02-05 07) กรุณาตรวจกับซอง'; s = s.replace(ANYTEL, '☎'); }
  }
  s = s.replace(PHONE, '☎').replace(LONE, ' ').replace(/☎/g, ' ');
  const res = resolve(s);
  const z = res.given; if (z) { const i = s.lastIndexOf(z); s = s.slice(0, i) + ' ' + s.slice(i + 5); }
  s = s.replace(/รหัสไปรษณีย์\s*:?/g, ' ');
  const lines = s.split('\n').map(l => l.replace(LABEL, '').replace(LABEL, '').replace(/^[\s,;:]+|[\s,;:]+$/g, '')).filter(Boolean);
  let name = '', rest = '';
  const first = lines[0] || '', at = first.search(START);
  if (lines.length > 1 && at !== 0) {
    if (at > 0 && /[\s,]/.test(first[at - 1])) { name = first.slice(0, at); rest = [first.slice(at), ...lines.slice(1)].join(' '); }
    else { name = first; rest = lines.slice(1).join(' '); }
  } else {
    const one = lines.join(' '), i = one.search(START), j = one.search(/ตำบล|แขวง|(?<!อบ)ต\.|อำเภอ|เขต|อ\./);
    const k = i > 0 ? i : j > 0 ? j : -1;
    if (k > 0) { name = one.slice(0, k); rest = one.slice(k); } else rest = one;
  }
  const address = stripRegion(rest, res).replace(LABEL, '').replace(/\s+/g, ' ').replace(/(^[\s,;:]+|[\s,;:.]+$)/g, '');
  return { name: name.replace(LABEL, '').replace(/(^[\s,;:]+|[\s,;:]+$)/g, ''), tel, telWarn, address, res };
}

/**
 * @param {string} text ข้อความของผู้รับหรือผู้ส่งฝ่ายเดียว
 * @returns {{name:string, telephone:string, address:string, subdistrict:string, district:string, province:string, postalcode:string,
 *   confidence:'exact'|'fuzzy'|'missing', candidates:{subdistrict:string,district:string,province:string,postalcode:string}[], warnings:string[]}}
 */
export function parseThaiLabel(text) {
  if (!ROWS.length) throw new Error('ต้องเรียก setMasterAddress() ก่อน');
  const t = clean(text).replace(/(?:^|\n)[^\n]*(?:\bN[O0]N[ -]?COD\b|\bCOD\b|ไม่เก็บเงินค่าสินค้า|เก็บเงินปลายทาง)[^\n]*/gi, '').replace(/\b[A-Z]{2}\d{9}[A-Z]{2}\b/g, ' ');
  const { name, tel, telWarn, address, res } = person(t), part = res.partial;
  const full = (r, z) => ({ subdistrict: r.t, district: r.a, province: r.p, postalcode: z });
  return {
    name, telephone: tel, address,
    subdistrict: res.row?.t || '', district: res.row?.a || part?.a || '', province: res.row?.p || part?.p || '', postalcode: res.row ? res.zip : res.given || '',
    confidence: !res.row ? 'missing' : res.warn.length ? 'fuzzy' : 'exact',
    candidates: res.candidates.flatMap((r) => (r.zips.includes(res.given) ? [res.given] : r.zips).map((z) => full(r, z))), warnings: telWarn ? [...res.warn, telWarn] : res.warn,
  };
}
