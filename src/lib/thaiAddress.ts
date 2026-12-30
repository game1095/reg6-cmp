// @ts-nocheck
/**
 * แยกข้อความจ่าหน้าเป็นช่อง และจับคู่กับ Master Address ของ CMP
 * ลำดับการจับคู่: รหัสไปรษณีย์ -> จังหวัด -> อำเภอ -> ตำบล
 * หลักสำคัญ: ไม่เดาตำบล ถ้าบนซองไม่ได้เขียนตำบล จะคืนช่องตำบลว่างพร้อมรายชื่อให้เลือก
 *
 * อัปเกรดตาม function.md (Privacy-First):
 * - Weighted Thai Confusion Cost (ลดต้นทุนอักษรไทย/ตัวเลขที่ OCR สับสนบ่อย)
 * - Inverted Index Lookup (zip, province, bone(district), bone(subdistrict))
 * - Zip-Confusion Recovery (ลองรหัสไปรษณีย์ต่าง 1 หลักเมื่อพื้นที่ขัดแย้ง โดยไม่เดาตำบลเอง)
 */
import {
  EN_PROVINCE_ALIASES,
  matchEnglishToThaiPlace,
  thaiToPhoneticKey,
} from './thaiRomanize';

const TH = 'ก-ฮะ-ฺเ-๎';
const clean = s => String(s ?? '').normalize('NFC')
  .replace(/[๐-๙]/g, c => c.charCodeAt(0) - 0xE50).replace(/[\u200b-\u200f\ufeff]/g, '')
  .replace(/ํา/g, 'ำ').replace(/ํ([่-๋])า/g, '$1ำ').replace(/เเ/g, 'แ').replace(/[–—−]/g, '-')
  .replace(/[ \t\u00a0]+/g, ' ').replace(/ *\n */g, '\n').trim();
const PALIAS = [
  [/กรุงเทพ(มหานคร|ฯ)?|กทม\.?|กทม/g, 'กรุงเทพมหานคร'],
  [/(พระนครศรี)?อยุธยา/g, 'พระนครศรีอยุธยา'],
  [/(?<!ตำบล ?|ต\. ?|ต )โคราช/g, 'นครราชสีมา'],
];

// ตัดวรรณยุกต์ สระบนล่าง และการันต์ ซึ่งเป็นส่วนที่ OCR ทำหล่นบ่อย
const bone = s => String(s ?? '').replace(/[ัิ-ฺ็-๎]/g, '');

// ---- Weighted Thai Confusion Cost (จำกัดเฉพาะคู่ตัวอักษรที่ OCR สับสนจริง เพื่อไม่จับคู่ตำบลผิด) ----
const CONF_GROUPS = [
  ['ดตค', 0.45],
  ['บปษ', 0.45],
  ['พผฝฟ', 0.45],
  ['ขชซ', 0.45],
  ['นมณ', 0.48],
  ['กถภ', 0.45],
  ['เแ', 0.35],
  ['ิี', 0.35],
  ['ุู', 0.35],
  ['่้', 0.35],
  ['0Oo', 0.35],
  ['1Il', 0.35],
  ['5S', 0.35],
  ['8B', 0.35],
];
const CONF_COST = new Map();
for (const [grp, cost] of CONF_GROUPS) {
  for (let i = 0; i < grp.length; i++) {
    for (let j = i + 1; j < grp.length; j++) {
      const k1 = grp[i] + grp[j], k2 = grp[j] + grp[i];
      const prev = CONF_COST.get(k1);
      if (prev === undefined || cost < prev) {
        CONF_COST.set(k1, cost);
        CONF_COST.set(k2, cost);
      }
    }
  }
}
const subCost = (a, b) => (a === b ? 0 : (CONF_COST.get(a + b) ?? 1));

function wlev(a, b) {
  const m = a.length, n = b.length;
  if (!m) return n;
  if (!n) return m;
  let p = new Float64Array(n + 1);
  let c = new Float64Array(n + 1);
  for (let j = 0; j <= n; j++) p[j] = j;
  for (let i = 1; i <= m; i++) {
    c[0] = i;
    const ai = a[i - 1];
    for (let j = 1; j <= n; j++) {
      const del = p[j] + 1;
      const ins = c[j - 1] + 1;
      const sub = p[j - 1] + subCost(ai, b[j - 1]);
      c[j] = del < ins ? (del < sub ? del : sub) : (ins < sub ? ins : sub);
    }
    const tmp = p; p = c; c = tmp;
  }
  return p[n];
}
export const weightedSim = (a, b) => {
  const m = Math.max(a.length, b.length);
  return m ? Math.max(0, 1 - wlev(a, b) / m) : 1;
};
const sim = weightedSim;

// ---- Inverted Indexes (สร้างครั้งเดียวตอนโหลด Master Address) ----
let ROWS = [], AMPHOE = new Map(), BYZIP = new Map();
let BYPROV = new Map(), BYBONE_PROV = new Map(), BYBONE_DIST = new Map(), BYBONE_SUB = new Map();
let PROVINCE_LIST = [];

function addToIndex(map, key, row) {
  if (!key) return;
  let list = map.get(key);
  if (!list) { list = []; map.set(key, list); }
  list.push(row);
}

export function setMasterAddress(list) {
  ROWS = [];
  AMPHOE = new Map();
  BYZIP = new Map();
  BYPROV = new Map();
  BYBONE_PROV = new Map();
  BYBONE_DIST = new Map();
  BYBONE_SUB = new Map();
  const seen = new Map();
  for (const m of list) {
    const key = m.subdistrict + '|' + m.district + '|' + m.province;
    let r = seen.get(key);
    if (r) {
      if (!r.zips.includes(String(m.postalcode))) r.zips.push(String(m.postalcode));
      continue;
    }
    r = {
      t: m.subdistrict,
      a: m.district,
      p: m.province,
      bt: bone(m.subdistrict),
      ba: bone(m.district),
      bp: bone(m.province),
      lt: thaiToPhoneticKey(m.subdistrict),
      la: thaiToPhoneticKey(m.district),
      lp: thaiToPhoneticKey(m.province),
      zips: [String(m.postalcode)],
    };
    seen.set(key, r);
    ROWS.push(r);
    const k = r.a + '|' + r.p;
    if (!AMPHOE.has(k)) AMPHOE.set(k, []);
    AMPHOE.get(k).push(r);
  }
  for (const r of ROWS) {
    for (const z of r.zips) addToIndex(BYZIP, z, r);
    addToIndex(BYPROV, r.p, r);
    addToIndex(BYBONE_PROV, r.bp, r);
    addToIndex(BYBONE_DIST, r.ba, r);
    addToIndex(BYBONE_SUB, r.bt, r);
  }
  PROVINCE_LIST = [...BYPROV.keys()];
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
const ZIP = /(?<!\d)([1-9]\d{4})(?!\d)/g;

/**
 * ซ่อมข้อความที่ OCR อ่านเพี้ยนก่อนจับคู่
 */
function repair(s) {
  const W = '(?=\\s*[' + TH + ']{4})';
  s = s.replace(new RegExp('(?<=^|\\s)([ตอจ]) ?,(?=\\s*[' + TH + ']{3})', 'g'), '$1.');
  s = s.replace(new RegExp('(?<=^|[\\s\\d])[คด]\\.' + W, 'g'), 'ต.').replace(new RegExp('(?<=^|\\s)[aAoO]\\.' + W, 'g'), 'อ.')
    .replace(new RegExp('(?<!หมู่ ?|ม\\. ?|ที่ ?|ซอย ?|ซ\\. ?)(?<=\\s)[8๘]\\.(?=\\s*[' + TH + ']{4,}\\s*[1-9]\\d{4}(?!\\d))', 'g'), 'จ.')
    .replace(/(?<=^|[\s\d])ห[มน][ุู]?[่้]?\s*(?=\d)/g, 'หมู่ ')
    .replace(/ถน[นมบห]{1,2}(?=\s*[ก-ฮเแโใไ])/g, 'ถนน')
    .replace(/(?<=^|[\s\d/])[ซชขร]{1,2}[่้]อย(?=\s*[ก-ฮเ-ไ\d])/g, 'ซอย')
    .replace(/(?<=\d\s+)[รชขซ]{1,2}อย(?=\s*[ก-ฮเ-ไ\d])/g, 'ซอย')
    .replace(/(?<=^|[\s\d/])[รชขซ]{1,2}อย(?=[ก-ฮเ-ไ]{2,}\s*\d)/g, 'ซอย')
    .replace(/(?<=\d\s+)[แเ][ยขบ][กค](?=\s*\d)/g, 'แยก')
    .replace(/(?<=ถนน\s*[ก-ฮะ-๎]{2,})[ใไ][a-zA-Zตดค](?=\s|$)/g, 'ใต้')
    .replace(/(?<=[ก-ฮะ-๎]{2,})ใ[aAdD](?=\s|$)/g, 'ใต้')
    .replace(/(?<=^|[\s\d])แ[ขซชรค]{1,2}[วร]ง(?=\s*[ก-ฮเ-ไ])/g, 'แขวง')
    .replace(/(?<=[ก-ฮะ-๎])เข[ดค](?=\s*[ก-ฮเ-ไ]{2,})/g, ' เขต')
    .replace(/(?<=^|[\s\n])(?:เ[ขซ][ตด]|เข[ตดค])(?=\s*[ก-ฮเ-ไ]{2,})/g, 'เขต')
    .replace(/(?<=[A-Za-z]{2})ก(?![ก-๙])/g, 'n');
  const pool = [...s.matchAll(ZIP)].flatMap(m => BYZIP.get(m[1]) || []);
  for (const [f, m, pre] of [['t', 'ต', 'ตำบล|แขวง|ต\\.'], ['a', 'อ', 'อำเภอ|เขต|อ\\.'], ['p', 'จ', 'จังหวัด|จ\\.']])
    for (const n of new Set(pool.map(r => r[f]))) {
      if (n.length < 3) continue;
      s = s.replace(new RegExp('(?<![' + TH + '.])' + m + esc(n) + '(?![' + TH + '])', 'g'), m + '.' + n);
      if (n.length >= 5) s = s.replace(new RegExp('(?<=' + pre + '|\\s)' + [...n].map(esc).join(' ?') + '(?![' + TH + '])', 'g'), n);
    }
  return s;
}

/**
 * จำกัดชุดข้อมูล candidate ผ่าน Inverted Index ก่อนสแกนทั้งหมด (ลดเวลาค้นหาลงหลายเท่า)
 */
function narrowRowsByIndex(K, tokT, tokA, tokP, zip) {
  const bucket = new Set();
  if (zip && BYZIP.has(zip)) for (const r of BYZIP.get(zip)) bucket.add(r);
  if (tokP) {
    const bp = bone(tokP);
    if (BYPROV.has(tokP)) for (const r of BYPROV.get(tokP)) bucket.add(r);
    else if (BYBONE_PROV.has(bp)) for (const r of BYBONE_PROV.get(bp)) bucket.add(r);
  }
  for (const p of PROVINCE_LIST) {
    if (K.includes(p)) for (const r of BYPROV.get(p)) bucket.add(r);
  }
  if (tokA) {
    const ba = bone(tokA);
    if (BYBONE_DIST.has(ba)) for (const r of BYBONE_DIST.get(ba)) bucket.add(r);
  }
  if (tokT) {
    const bt = bone(tokT);
    if (BYBONE_SUB.has(bt)) for (const r of BYBONE_SUB.get(bt)) bucket.add(r);
  }
  return bucket.size > 0 && bucket.size < ROWS.length * 0.65 ? [...bucket] : null;
}

// ลำดับเลขที่ OCR มักสับสนกับแต่ละหลัก (ใช้ใน Zip-Confusion Recovery)
const DIGIT_NEIGHBORS = {
  '0': ['8', '6', '9', '5', '1', '2', '3', '4', '7'],
  '1': ['7', '4', '0', '2', '3', '5', '6', '8', '9'],
  '2': ['7', '3', '8', '0', '1', '4', '5', '6', '9'],
  '3': ['8', '5', '2', '9', '0', '1', '4', '6', '7'],
  '4': ['1', '9', '7', '0', '2', '3', '5', '6', '8'],
  '5': ['6', '8', '3', '9', '0', '1', '2', '4', '7'],
  '6': ['5', '8', '0', '9', '1', '2', '3', '4', '7'],
  '7': ['1', '2', '4', '9', '0', '3', '5', '6', '8'],
  '8': ['0', '3', '6', '9', '5', '1', '2', '4', '7'],
  '9': ['8', '0', '6', '4', '5', '3', '1', '2', '7'],
};

/**
 * Zip-Confusion Recovery:
 * เมื่อรหัสไปรษณีย์ไม่อยู่ในบัญชี CMP หรือไม่ตรงกับชื่อตำบล/อำเภอที่เขียนบนซอง
 * ลองเปลี่ยนเลข 1 ตำแหน่ง (ให้ความสำคัญตำแหน่งที่ charConfs ต่ำและใช้ top2 ก่อน)
 * ยอมรับเฉพาะเมื่อมีรหัสเพื่อนบ้านที่จับคู่กับพื้นที่บนซองได้ตรงเป๊ะและไม่กำกวม (ไม่เดาตำบลเองเด็ดขาด)
 */
function recoverZipNeighbor(text, origZip, zipHint) {
  if (!/^[1-9]\d{4}$/.test(origZip)) return null;
  const K = mark(text);
  const tok = m => (K.match(new RegExp(m + '([' + TH + ']+)')) || [])[1] || '';
  const tokT = tok('¹'), tokA = tok('²'), tokP = tok('³');
  // ต้องมีเบาะแสพื้นที่ (ตำบล/อำเภอ/จังหวัด) อย่างน้อย 1 อย่างบนซอง มิฉะนั้นห้ามเดา
  if (!tokT && !tokA && !tokP) return null;

  const positions = [0, 1, 2, 3, 4];
  const confs = zipHint?.charConfs;
  if (Array.isArray(confs) && confs.length === 5) {
    positions.sort((i, j) => (confs[i] ?? 1) - (confs[j] ?? 1));
  }

  const tried = new Set([origZip]);
  const candidates = [];

  const testCandidate = (candZip, priorityBonus) => {
    if (tried.has(candZip) || !BYZIP.has(candZip)) return;
    tried.add(candZip);
    const pool = BYZIP.get(candZip);
    // ตรวจว่าชื่อพื้นที่บนซองตรงกับ pool ของรหัสเพื่อนบ้านนี้จริง
    const res = byZip(text.replace(origZip, candZip), candZip);
    if (!res.row) return;
    // ห้ามยอมรับกรณีเดาตำบลจากการมีตำบลเดียวโดยไม่มีชื่อตำบลหรืออำเภอตรง
    const subOk = tokT
      ? (bone(res.row.t) === bone(tokT) || sim(tokT, res.row.t) >= 0.72)
      : find(K, res.row.t, '¹')[0] >= 2;
    const distOk = tokA
      ? (bone(res.row.a) === bone(tokA) || sim(tokA, res.row.a) >= 0.72 || (tokA === 'เมือง' && res.row.a.startsWith('เมือง')))
      : find(K, res.row.a, '²')[0] >= 2;
    const provOk = tokP
      ? (bone(res.row.p) === bone(tokP) || sim(tokP, res.row.p) >= 0.72)
      : find(K, res.row.p, '³')[0] >= 2;

    if (!subOk) return;
    if (!distOk && !provOk) return;

    const score = (subOk ? 3 : 0) + (distOk ? 2 : 0) + (provOk ? 2 : 0) + priorityBonus - (res.warn.length ? 0.5 : 0);
    candidates.push({ candZip, res, score });
  };

  for (let rank = 0; rank < positions.length; rank++) {
    const pos = positions[rank];
    const origDigit = origZip[pos];
    const top2Digit = zipHint?.top2?.[pos];
    const posBonus = Array.isArray(confs) && confs.length === 5 && confs[pos] < 0.75 ? 1.0 : 0;

    if (top2Digit && /^\d$/.test(top2Digit) && top2Digit !== origDigit && (pos > 0 || top2Digit !== '0')) {
      const cand = origZip.slice(0, pos) + top2Digit + origZip.slice(pos + 1);
      testCandidate(cand, 1.5 + posBonus);
    }

    for (const d of DIGIT_NEIGHBORS[origDigit] || []) {
      if (pos === 0 && d === '0') continue;
      const cand = origZip.slice(0, pos) + d + origZip.slice(pos + 1);
      testCandidate(cand, posBonus);
    }
  }

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.score - a.score);
  // หากมีหลายรหัสเพื่อนบ้านได้คะแนนเท่ากัน (กำกวม) ไม่เดา
  if (candidates.length > 1 && Math.abs(candidates[0].score - candidates[1].score) < 0.25) return null;

  const best = candidates[0];
  best.res.warn = [
    ...best.res.warn,
    `รหัสไปรษณีย์อ่านได้ "${origZip}" ระบบแก้เป็น ${best.candZip} ตามพื้นที่บนซอง (กรุณาตรวจ)`,
  ];
  best.res.given = origZip;
  return best.res;
}

// ---- English / Bilingual Thailand Master Address Resolver ----
const EN_REGION_LABEL_RX = /\b(?:sub[- ]?district|khwaeng|kwaeng|tambon|tambol|district|khet|amphoe|amphur|province|changwat|thailand|postal\s*code|post\s*code|zip\s*code|zip|tel\.?|phone|mobile)\b/gi;

function extractEnglishPhrases(text) {
  const cleaned = clean(text)
    .replace(EN_REGION_LABEL_RX, ' , ')
    .replace(/\b(?:no\.?|moo|soi|yaek|yak|rd\.?|road|st\.?|street|ave\.?|avenue|bldg\.?|building|fl\.?|floor|rm\.?|room|unit|apt\.?|suite|tower|condo|mr\.?|mrs\.?|ms\.?|miss|dr\.?|khun|to|from|attn\.?|ship|deliver)\b/gi, ' , ');
  const phrases = new Set();
  const segments = cleaned.split(/[\n,;/|]+/);
  for (const seg of segments) {
    const words = (seg.match(/[A-Za-z]+/g) || []).filter(w => w.length >= 2);
    if (!words.length) continue;
    // Full segment + 1/2/3-word sliding windows (handles "Yannawa Sathorn Bangkok" without commas)
    if (words.length <= 4) phrases.add(words.join(' '));
    for (let i = 0; i < words.length; i++) {
      for (let len = 1; len <= 3 && i + len <= words.length; len++) {
        const sub = words.slice(i, i + len).join(' ');
        if (sub.replace(/\s+/g, '').length >= 3) phrases.add(sub);
      }
    }
  }
  return [...phrases];
}

function bestPhraseForPlace(phrases, thaiName, phoneticKey) {
  let bestScore = 0;
  let bestPhrase = '';
  for (const ph of phrases) {
    const sc = matchEnglishToThaiPlace(ph, thaiName, phoneticKey);
    if (sc > bestScore || (sc === bestScore && sc > 0 && ph.length > bestPhrase.length)) {
      bestScore = sc;
      bestPhrase = ph;
    }
  }
  return { score: bestScore, phrase: bestPhrase };
}

/**
 * Resolve Thailand domestic addresses written in English or mixed Thai+English
 * against CMP Master Address (postalcode-first, never guesses subdistrict).
 */
function resolveEnglishAddress(text, zip) {
  if (!/[A-Za-z]{3,}/.test(text)) return null;
  const phrases = extractEnglishPhrases(text);
  if (!phrases.length) return null;

  const isMuangPhrase = ph => /^(?:mueang|muang)\b/i.test(ph);

  const scorePool = (pool, knownZip) => {
    const scored = [];
    for (const r of pool) {
      const sub = bestPhraseForPlace(phrases, r.t, r.lt);
      let dist = bestPhraseForPlace(phrases, r.a, r.la);
      if (r.a.startsWith('เมือง') && dist.score < 0.85) {
        const muangPh = phrases.find(isMuangPhrase);
        if (muangPh) {
          const restProv = muangPh.replace(/^(?:mueang|muang)\s*/i, '');
          const sc = restProv ? matchEnglishToThaiPlace(restProv, r.p, r.lp) : 0.82;
          if (sc >= 0.78) dist = { score: Math.max(dist.score, sc), phrase: muangPh };
        }
      }
      const prov = bestPhraseForPlace(phrases, r.p, r.lp);
      scored.push({ r, sub, dist, prov });
    }

    const subMin = knownZip ? 0.78 : 0.84;
    const distMin = knownZip ? 0.76 : 0.82;
    const provMin = 0.82;

    const strongSubs = scored
      .filter(x => x.sub.score >= subMin)
      .sort((a, b) => {
        const totalA =
          a.sub.score * 2 +
          Math.min(0.45, a.sub.phrase.length * 0.025) +
          (a.dist.score >= distMin ? a.dist.score * 1.4 : 0) +
          (a.prov.score >= provMin ? a.prov.score * 0.5 : 0);
        const totalB =
          b.sub.score * 2 +
          Math.min(0.45, b.sub.phrase.length * 0.025) +
          (b.dist.score >= distMin ? b.dist.score * 1.4 : 0) +
          (b.prov.score >= provMin ? b.prov.score * 0.5 : 0);
        return totalB - totalA;
      });

    if (strongSubs.length > 0) {
      const top = strongSubs[0];
      const second = strongSubs.find(x => x.r.t !== top.r.t || x.r.a !== top.r.a);
      const longerSpecificPhrase =
        second &&
        top.sub.phrase.length > second.sub.phrase.length + 2 &&
        top.sub.phrase.toLowerCase().includes(second.sub.phrase.toLowerCase());
      const clearWin =
        !second ||
        top.sub.score - second.sub.score >= 0.08 ||
        (top.dist.score >= distMin && second.dist.score < distMin) ||
        Boolean(longerSpecificPhrase);
      if (clearWin && (knownZip || top.dist.score >= distMin || top.prov.score >= provMin)) {
        const matched = [top.sub.phrase, top.dist.score >= distMin ? top.dist.phrase : '', top.prov.score >= provMin ? top.prov.phrase : ''].filter(Boolean);
        return {
          row: top.r,
          zip: knownZip || top.r.zips[0],
          warn: [],
          candidates: [],
          given: knownZip || '',
          enMatchedPhrases: matched,
        };
      }
    }

    if (knownZip) {
      const uniqProv = [...new Set(pool.map(r => r.p))];
      const matchedDist = scored
        .filter(x => x.dist.score >= distMin)
        .sort((a, b) => b.dist.score - a.dist.score)[0];
      const matchedProv = scored
        .filter(x => x.prov.score >= provMin)
        .sort((a, b) => b.prov.score - a.prov.score)[0];

      // Single-subdistrict zip with matching district/province
      if (pool.length === 1 && (matchedDist || matchedProv)) {
        return {
          row: pool[0],
          zip: knownZip,
          warn: ['ไม่พบชื่อตำบลบนซอง แต่รหัส ' + knownZip + ' มีตำบลเดียว'],
          candidates: [],
          given: knownZip,
          enMatchedPhrases: [matchedDist?.dist.phrase, matchedProv?.prov.phrase].filter(Boolean),
        };
      }

      // No subdistrict written: return partial district/province + exact candidates (NEVER guess subdistrict)
      const distName = matchedDist?.r.a || ([...new Set(pool.map(r => r.a))].length === 1 ? pool[0].a : '');
      const candRows = distName ? pool.filter(r => r.a === distName) : pool;
      return {
        row: null,
        zip: '',
        warn: [],
        candidates: candRows,
        partial: uniqProv.length === 1 ? { a: distName, p: uniqProv[0] } : undefined,
        given: knownZip,
        enMatchedPhrases: [matchedDist?.dist.phrase, matchedProv?.prov.phrase].filter(Boolean),
      };
    }

    return null;
  };

  if (zip && BYZIP.has(zip)) {
    return scorePool(BYZIP.get(zip), zip);
  }

  // No Thai zip: try matching an English province first (e.g. "Yannawa, Sathorn, Bangkok")
  let matchedProvName = '';
  for (const ph of phrases) {
    const compact = ph.toLowerCase().replace(/[^a-z]/g, '');
    if (EN_PROVINCE_ALIASES[compact]) {
      matchedProvName = EN_PROVINCE_ALIASES[compact];
      break;
    }
  }
  if (!matchedProvName) {
    let bestP = { name: '', score: 0 };
    for (const pName of PROVINCE_LIST) {
      const sample = BYPROV.get(pName)?.[0];
      if (!sample) continue;
      const hit = bestPhraseForPlace(phrases, pName, sample.lp);
      if (hit.score > bestP.score) bestP = { name: pName, score: hit.score };
    }
    if (bestP.score >= 0.86) matchedProvName = bestP.name;
  }

  if (matchedProvName && BYPROV.has(matchedProvName)) {
    return scorePool(BYPROV.get(matchedProvName), '');
  }
  return null;
}

/** คืน {row, zip, warn[], candidates[]} โดย row = null ถ้ายังชี้ตำบลเดียวไม่ได้ */
function resolve(text, zipHints) {
  const zips = [...mark(text).matchAll(ZIP)].map(m => m[1]), known = zips.filter(z => BYZIP.has(z)), zip = known.at(-1);
  if (!zip) {
    const lastUnknownZip = zips.at(-1);
    if (lastUnknownZip) {
      const hint = zipHints?.find(h => h.zip === lastUnknownZip);
      const recovered = recoverZipNeighbor(text, lastUnknownZip, hint);
      if (recovered) return recovered;
    }
    const r = byName(text);
    if (!r.row) {
      const enRes = resolveEnglishAddress(text, '');
      if (enRes && enRes.row) {
        if (zips.length) enRes.warn.push('รหัส ' + zips.at(-1) + ' ไม่มีในบัญชี CMP อาจอ่านตัวเลขผิด');
        return enRes;
      }
    }
    if (zips.length) r.warn.push('รหัส ' + zips.at(-1) + ' ไม่มีในบัญชี CMP อาจอ่านตัวเลขผิด');
    return r;
  }
  const z = byZip(text, zip);
  // หากอ่านซองภาษาอังกฤษ/สองภาษาแล้วรอบไทยยังหาตำบลไม่เจอ ลองจับคู่ Master Address จากชื่อภาษาอังกฤษในรหัสไปรษณีย์นี้
  if (!z.row && /[A-Za-z]{3,}/.test(text)) {
    const enRes = resolveEnglishAddress(text, zip);
    if (enRes) return enRes;
  }
  // ชื่อตำบล อำเภอ จังหวัดเขียนตรงบัญชีครบทั้งสาม แต่ไม่ตรงกับรหัส แปลว่าอ่านตัวเลขรหัสผิด
  if (!z.row || z.warn.length) {
    const n = run(text, false), b = n.top;
    delete n.top;
    if (n.row && !b.z && b.t >= 2.6 && b.a >= 2.6 && b.p >= 2) return n;
  }
  // หากยังหาไม่เจอในรหัสนี้ (และซองเขียนตำบล/อำเภอมาชัด) ลอง Zip-Confusion Recovery 1 หลัก
  if (!z.row) {
    const hint = zipHints?.find(h => h.zip === zip);
    const recovered = recoverZipNeighbor(text, zip, hint);
    if (recovered) return recovered;
  }
  return z;
}

/**
 * เริ่มจากรหัสไปรษณีย์: รหัสบอกจังหวัดและจำกัดเหลือไม่กี่ตำบล แล้วจึงเทียบชื่ออำเภอและตำบลเฉพาะในกลุ่มนั้น
 */
function byZip(text, zip) {
  const pool = BYZIP.get(zip), K = mark(text), tok = m => (K.match(new RegExp(m + '([' + TH + ']+)')) || [])[1] || '';
  const tokT = tok('¹'), tokA = tok('²'), out = run(text, false, pool); delete out.top; out.given = zip;
  if (out.row) { out.zip = zip; return out; }
  out.warn = [];
  const near = (t, names) => {
    const same = names.filter(n => bone(n) === bone(t));
    if (same.length === 1) return same[0];
    const q = names.map(n => [sim(t, n), n]).sort((x, y) => y[0] - x[0]);
    return q[0][0] >= .5 && (q.length < 2 || q[0][0] - q[1][0] >= .1) ? q[0][1] : '';
  };
  const uniq = f => [...new Set(pool.map(f))], amphoes = uniq(r => r.a), provinces = uniq(r => r.p);
  // อำเภอ
  let a = amphoes.length === 1 ? amphoes[0] : amphoes.find(n => find(K, n, '²')[0] >= 2.6) || (tokA === 'เมือง' && amphoes.find(n => n.startsWith('เมือง'))) || (tokA && near(tokA, amphoes)) || '';
  let rows = a ? pool.filter(r => r.a === a) : pool;
  // ตำบล
  let t = '', how = '';
  if (tokT) {
    t = near(tokT, [...new Set(rows.map(r => r.t))]);
    how = t && bone(t) === bone(tokT) ? '' : 'ชื่อตำบลบนซองอ่านได้ "' + tokT + '" ระบบเลือกชื่อที่ใกล้ที่สุดในรหัส ' + zip;
  } else if (pool.length === 1 && (!tokA || sim(tokA, pool[0].a) >= .5 || tokA === 'เมือง')) {
    t = pool[0].t;
    how = 'ไม่พบชื่อตำบลบนซอง แต่รหัส ' + zip + ' มีตำบลเดียว';
  }
  const hit = t ? rows.filter(r => r.t === t) : [];
  if (hit.length === 1) { out.row = hit[0]; out.zip = zip; out.candidates = []; if (how) out.warn.push(how); return out; }
  out.candidates = hit.length ? hit : rows;
  if (provinces.length === 1) out.partial = { a, p: provinces[0] };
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

  // ใช้ Inverted Index จำกัดชุดค้นหาเมื่อกำลังค้นใน ROWS ทั้งหมด (และ fallback เต็มเฉพาะเมื่อ allowFuzzy ไม่เจอ)
  let searchRows = rows;
  let usedNarrow = false;
  if (rows === ROWS) {
    const narrowed = narrowRowsByIndex(K, tokT, tokA, tokP, zip);
    if (narrowed) { searchRows = narrowed; usedNarrow = true; }
  }

  const scan = (list) => {
    const memo = new Map();
    const score = (kind, name, marker, tk) => {
      const key = kind + name; let v = memo.get(key); if (v) return v;
      let [s, bare] = find(K, name, marker), fuzzy = false;
      if (!s && tk && allowFuzzy) { const q = sim(tk, name); if (q >= .62) { s = 3 * q; fuzzy = true; } }
      memo.set(key, v = { s, bare, fuzzy }); return v;
    };
    let best = [], top = 0;
    for (const r of list) {
      const P = score('p', r.p, '³', tokP), T = score('t', r.t, '¹', tokT);
      let A = score('a', r.a, '²', tokA);
      if (r.a === 'เมือง' + r.p || r.a === r.p) {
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
    return { best, top };
  };

  let { best, top } = scan(searchRows);
  if (usedNarrow && allowFuzzy && (!best.length || top < 5)) {
    const full = scan(ROWS);
    if (full.top > top) { best = full.best; top = full.top; }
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
  else {
    out.zip = b.r.zips[0];
    if (zip) warn.push('รหัสบนซองคือ ' + zip + ' แต่ CMP ใช้ ' + b.r.zips.join('/'));
    else if (b.r.zips.length > 1) warn.push('ตำบลนี้มีหลายรหัส: ' + b.r.zips.join(', '));
  }
  return out;
}

// ---- เบอร์โทร ----
const PHONE = /(?<!\d)(?:\+?66[-. ]?0?|0)[-. ]?(?:[689](?:[-. ]?\d){8}|[23457](?:[-. ]?\d){7})(?!\d)/g;
const phoneFix = s => { let d = clean(s).replace(/(ต่อ|ext\.?)\s*\d+.*$/i, '').replace(/\D/g, ''); if (d.length > 10 && d.startsWith('66')) d = '0' + d.slice(2).replace(/^0/, ''); return d; };
const phoneOk = d => /^(0[689]\d{8}|0[23457]\d{7})$/.test(d);
const ANYTEL = /(?<![\d/-])0\d{1,2}[-. ]\d{3}[-. ]?\d{3,4}(?![\d/-])|(?<=(?:โทร|เบอร์|มือถือ|tel|phone|mobile)[^\d\n]{0,12})0\d(?:[-. ]?\d){6,8}(?![\d/-])/gi;
const LONE = new RegExp('(?:^|(?<=\\s))(?:(?:เบอร์\\s*)?(?:หมายเลข)?(?:โทรศัพท์|โทร|มือถือ|เบอร์|tel|phone|mobile)?\\s*[.:]*|[^\\s\\d:]{1,6}\\s*[:：])\\s*☎(?:\\s*ต่อ\\s*[\\d-]+)?', 'gi');
function phones(s) { return [...clean(s).matchAll(PHONE)].map(m => phoneFix(m[0])).filter(phoneOk); }

// ซ่อมชื่อถนน/ซอยที่ OCR อ่านเพี้ยน 1 ตัวอักษร โดยเทียบกับชื่ออำเภอ/ตำบล/จังหวัดที่ยืนยันแล้วบนซองเดียวกัน
// เช่น "ถนนลาทรใต้" เมื่อเขตบนซองคือ "สาทร" -> "ถนนสาทรใต้" (ปลอดภัย ไม่แตะชื่อคน)
const STREET_CONF_PAIR = new Set([
  'ลส', 'สล', 'ดต', 'ตด', 'คด', 'ดค', 'คต', 'ตค', 'บป', 'ปบ',
  'ขช', 'ชข', 'ขซ', 'ซข', 'ชซ', 'ซช', 'นม', 'มน', 'กถ', 'ถก',
  'กภ', 'ภก', 'ถภ', 'ภถ', 'ทห', 'หท', 'รซ', 'ซร', 'ผพ', 'พผ',
]);

const TH_COMBINING = /[ัิ-ฺ็-๎]/;

function isConfusedStreetMatch(a, b) {
  if (b.length < 4) return false;
  // 1) Same length: 1 confused Thai consonant substitution (e.g. ลาทร -> สาทร)
  if (a.length === b.length) {
    let diffs = 0;
    for (let i = 0; i < a.length; i++) {
      if (a[i] === b[i]) continue;
      diffs++;
      if (diffs > 1 || !STREET_CONF_PAIR.has(a[i] + b[i])) return false;
    }
    return diffs === 1;
  }
  // 2) CTC double-decode extra char (e.g. สลาทร -> สาทร, ลสาทร -> สาทร, ส่าทร -> สาทร)
  if (a.length === b.length + 1) {
    for (let i = 0; i < a.length; i++) {
      if (a.slice(0, i) + a.slice(i + 1) !== b) continue;
      const ch = a[i];
      if (TH_COMBINING.test(ch)) return true;
      const prev = a[i - 1] || '';
      const next = a[i + 1] || '';
      if (ch === prev || ch === next) return true;
      if ((prev && STREET_CONF_PAIR.has(prev + ch)) || (next && STREET_CONF_PAIR.has(ch + next))) {
        return true;
      }
    }
  }
  // 3) Same consonant skeleton with 1 missing combining mark (e.g. missing tone mark)
  if (a.length === b.length - 1 && bone(a) === bone(b)) {
    return true;
  }
  return false;
}

export function repairAddressWithRegion(address, region) {
  if (!address || !region) return address || '';
  const refs = [
    ...new Set(
      [region.district, region.subdistrict, region.province].filter(
        n => n && n.length >= 4 && !n.startsWith('เมือง'),
      ),
    ),
  ];
  if (!refs.length) return address;
  const suffixes = ['ใต้', 'เหนือ', 'ตะวันออก', 'ตะวันตก', 'ตัดใหม่', 'นอก', 'ใน', ''];
  return address.replace(/(ถนน|ถ\.|ซอย|ซ\.)(\s*)([ก-ฮะ-๎]{4,})/g, (m, kw, sp, tok) => {
    for (const ref of refs) {
      if (tok === ref || tok.startsWith(ref)) return m;
      for (const suf of suffixes) {
        if (suf && !tok.endsWith(suf)) continue;
        const base = suf ? tok.slice(0, -suf.length) : tok;
        if (isConfusedStreetMatch(base, ref)) {
          return kw + sp + ref + suf;
        }
      }
    }
    return m;
  });
}

function repairStreetWithRegion(address, res) {
  const r = res.row || res.partial;
  if (!r || !address) return address;
  return repairAddressWithRegion(address, { subdistrict: r.t, district: r.a, province: r.p });
}

const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function stripRegion(s, res) {
  const cut = (pre, names) => { for (const n of names) if (n) s = s.replace(new RegExp('(?:' + pre + ')\\s*' + esc(n) + '(?![' + TH + '])', 'g'), ' '); };
  const m = mark(s), tk = c => (m.match(new RegExp(c + '([' + TH + ']+)')) || [])[1];
  const r = res.row || res.partial || {};
  const alias = r.p === 'กรุงเทพมหานคร' ? ['กรุงเทพฯ', 'กรุงเทพ', 'กทม.', 'กทม'] : r.p === 'พระนครศรีอยุธยา' ? ['อยุธยา'] : r.p === 'นครราชสีมา' ? ['โคราช'] : [];
  const muang = r.a && r.a.startsWith('เมือง') ? ['เมือง ' + r.p, 'เมือง'] : [];
  cut('ตำบล|แขวง|แ[ขซชรค]{1,2}[วร]?ง?|แร|(?<!อบ)ต\\.?', [r.t, tk('¹')]);
  cut('อำเภอ|เขต|เ[ขซ][ตด]|เข[ตดค]|อ\\.?', [r.a, ...muang, tk('²')]);
  cut('จังหวัด|(?<!บ)จ\\.?', [r.p, ...alias, tk('³')]);
  for (const n of [r.a, ...muang, r.p, ...alias, r.t]) if (n) s = s.replace(new RegExp('(?<![' + TH + '.])' + esc(n) + '(?![' + TH + '])\\s*$'), ' ').replace(/[\s,]+$/, '');
  const w = s.trim().split(/\s+/), z = w.at(-1);
  if (w.length > 1 && z.length > 4 && [r.p, r.a].some(n => n && sim(z, n) >= .75)) s = w.slice(0, -1).join(' ');
  // ลบเศษคำนำหน้าพื้นที่ที่ OCR อ่านขาดตอนท้ายที่อยู่หลังตัดชื่อแขวง/ตำบล/เขตออกแล้ว (เช่น "แร", "แขว", "เซต")
  if (r.t || r.a || r.p) {
    s = s.replace(/(?:^|\s)(?:แขวง|แขว|แขร|แข|แรวง|แร|ตำบล|ตำ|เขต|เข|เซต|อำเภอ|อำ|จังหวัด|จัง|ต\.?|อ\.?|จ\.?)\s*$/g, ' ');
  }
  // ลอกชื่อพื้นที่ภาษาอังกฤษจากด้านท้ายออกทีละชั้น (กันไม่ให้ไปตัดชื่อถนน/ซอยด้านหน้า เช่น "Sathorn Soi 13" ยังอยู่ครบ)
  if (res.enMatchedPhrases?.length || (r.p && /[A-Za-z]/.test(s))) {
    const enKws = '(?:sub[- ]?district|khwaeng|kwaeng|tambon|tambol|district|khet|amphoe|amphur|province|changwat)';
    const peelTerms = [
      'thailand',
      'bangkok',
      'bkk',
      ...(r.a?.startsWith('เมือง') ? ['mueang', 'muang'] : []),
      ...(res.enMatchedPhrases || []),
    ]
      .filter(Boolean)
      .sort((a, b) => b.length - a.length);

    let changed = true;
    let guard = 0;
    while (changed && guard++ < 8) {
      changed = false;
      const before = s;
      s = s.replace(/[\s,;/.-]+$/, '');
      // Strip trailing standalone country/region keywords
      s = s.replace(new RegExp('(?:^|[\\s,;/])(?:thailand|th|' + enKws + ')\\s*$', 'i'), ' ');
      for (const term of peelTerms) {
        const rx = new RegExp(
          '(?:^|[\\s,;/])(?:' + enKws + '\\s+)?' + esc(term) + '(?:\\s+' + enKws + ')?\\s*$',
          'i',
        );
        if (rx.test(s)) {
          s = s.replace(rx, ' ');
        }
      }
      s = s.replace(/[\s,;/]+$/, '');
      if (s !== before) changed = true;
    }
  }
  return s;
}
const LABEL = /^(?:กรุณาส่ง|กรุณานำส่ง|ผู้[รล]?[ัิีึืุู]?[บปyYvV](?=\s*[:：]|$|\s+(?:tel|โทร|คุณ|นาย|นาง|น\.ส\.))|ผู้รับ|ผู้ส่ง|นามผู้รับ|นามผู้ส่ง|ชื่อ-?(?:นาม)?สกุล|ชื่อ|ที่อยู่|จาก|ถึง|เรียน|ส่งถึง|(?:ship|deliver)\s*to\b|recipient\b|consignee\b|attn\.?\b|attention\b|sender\b|ship\s*from\b|return\s*to\b|name\b|address\b|to\b|from\b)\s*[:：]?\s*/i;
const START = /(?:บ้านเลขที่|เลขที่|หมู่ที่|หมู่บ้าน|หมู่|ม\.\s*\d|ซอย|ซ\.|ถนน|ถ\.|อาคาร|\b(?:no\.?\s*\d|moo\s*\d|soi\s*\d|bldg\.?|building|room\s*\d|rm\.?\s*\d|unit\s*\d|fl\.?\s*\d|floor\s*\d|apt\.?\s*\d|suite\s*\d|house\s*no\.?)\b|(?<![\dA-Za-z])\d+(?:[/-]\d+)*(?:\s|$|[ก-ฮA-Za-z]))/i;

/** ข้อความรวมช่องเดียวของคนหนึ่งคน -> {name, tel, address, res} */
function person(raw, zipHints) {
  let s = repair(
    clean(raw)
      .replace(/^"|"$/g, '')
      .replace(/\+66\s*\(0\)\s*/g, '+66 ')
      .replace(/\((0\d{1,2})\)[ -]*(?=\d)/g, '$1-'),
  );
  let tel = phones(s)[0] || '', telWarn = '';
  if (!tel) {
    const odd = [...s.matchAll(ANYTEL)].map(m => m[0].replace(/\D/g, ''))[0];
    if (odd) {
      tel = odd;
      telWarn = 'เบอร์โทร ' + odd + ' ไม่ตรงเกณฑ์ CMP (มือถือ 10 หลักขึ้นต้น 06 08 09 หรือเบอร์บ้าน 9 หลักขึ้นต้น 02-05 07) กรุณาตรวจกับซอง';
      s = s.replace(ANYTEL, '☎');
    }
  }
  s = s.replace(PHONE, '☎').replace(LONE, ' ').replace(/☎/g, ' ');
  const res = resolve(s, zipHints);
  const z = res.given; if (z) { const i = s.lastIndexOf(z); if (i >= 0) s = s.slice(0, i) + ' ' + s.slice(i + 5); }
  s = s.replace(/รหัสไปรษณีย์\s*:?/g, ' ').replace(/\b(?:postal\s*code|post\s*code|zip\s*code|zip)\s*[:：]?/gi, ' ');
  const lines = s.split('\n').map(l => l.replace(LABEL, '').replace(LABEL, '').replace(/^[\s,;:]+|[\s,;:]+$/g, '')).filter(Boolean);
  let name = '', rest = '';
  const first = lines[0] || '', at = first.search(START);
  if (lines.length > 1 && at !== 0) {
    if (at > 0 && /[\s,]/.test(first[at - 1])) { name = first.slice(0, at); rest = [first.slice(at), ...lines.slice(1)].join(' '); }
    else { name = first; rest = lines.slice(1).join(' '); }
  } else {
    const one = lines.join(' '), i = one.search(START), j = one.search(/ตำบล|แขวง|(?<!อบ)ต\.|อำเภอ|เขต|อ\.|\b(?:sub[- ]?district|district|province|bangkok|thailand)\b/i);
    const k = i > 0 ? i : j > 0 ? j : -1;
    if (k > 0) { name = one.slice(0, k); rest = one.slice(k); } else rest = one;
  }
  const rawAddress = stripRegion(rest, res).replace(LABEL, '').replace(/\s+/g, ' ').replace(/(^[\s,;:]+|[\s,;:.]+$)/g, '');
  const address = repairStreetWithRegion(rawAddress, res);
  return { name: name.replace(LABEL, '').replace(/(^[\s,;:]+|[\s,;:]+$)/g, ''), tel, telWarn, address, res };
}

/**
 * @param {string} text ข้อความของผู้รับหรือผู้ส่งฝ่ายเดียว
 * @param {{ zipHints?: { zip: string, charConfs?: number[], top2?: string[] }[] }} [opts]
 */
export function parseThaiLabel(text, opts) {
  if (!ROWS.length) throw new Error('ต้องเรียก setMasterAddress() ก่อน');
  const t = clean(text).replace(/(?:^|\n)[^\n]*(?:\bN[O0]N[ -]?COD\b|\bCOD\b|ไม่เก็บเงินค่าสินค้า|เก็บเงินปลายทาง)[^\n]*/gi, '').replace(/\b[A-Z]{2}\d{9}[A-Z]{2}\b/g, ' ');
  const { name, tel, telWarn, address, res } = person(t, opts?.zipHints), part = res.partial;
  const full = (r, z) => ({ subdistrict: r.t, district: r.a, province: r.p, postalcode: z });
  return {
    name, telephone: tel, address,
    subdistrict: res.row?.t || '', district: res.row?.a || part?.a || '', province: res.row?.p || part?.p || '', postalcode: res.row ? res.zip : res.given || '',
    confidence: !res.row ? 'missing' : res.warn.length ? 'fuzzy' : 'exact',
    candidates: res.candidates.flatMap((r) => (r.zips.includes(res.given) ? [res.given] : r.zips).map((z) => full(r, z))),
    warnings: telWarn ? [...res.warn, telWarn] : res.warn,
  };
}
