/**
 * Deterministic 100% Offline Thai <-> English (RTGS / Common Phonetic) Matcher
 * for Thailand Post CMP Master Address (7,400+ subdistricts, 928 districts, 77 provinces).
 *
 * Zero external deps, zero network calls, builds index in <15ms on startup.
 */

/** Common English aliases -> Canonical Thai Master Address names */
export const EN_PROVINCE_ALIASES: Record<string, string> = {
  bangkok: 'กรุงเทพมหานคร',
  bkk: 'กรุงเทพมหานคร',
  krungthep: 'กรุงเทพมหานคร',
  krungthepmahanakhon: 'กรุงเทพมหานคร',
  ayutthaya: 'พระนครศรีอยุธยา',
  phranakhonsiayutthaya: 'พระนครศรีอยุธยา',
  korat: 'นครราชสีมา',
  khorat: 'นครราชสีมา',
  nakhonratchasima: 'นครราชสีมา',
  chiangmai: 'เชียงใหม่',
  chiangrai: 'เชียงราย',
  phuket: 'ภูเก็ต',
  chonburi: 'ชลบุรี',
  chonburee: 'ชลบุรี',
  nonthaburi: 'นนทบุรี',
  samutprakan: 'สมุทรปราการ',
  samutprakarn: 'สมุทรปราการ',
  pathumthani: 'ปทุมธานี',
  nakhonpathom: 'นครปฐม',
  samutsakhon: 'สมุทรสาคร',
  samutsongkhram: 'สมุทรสงคราม',
  khonkaen: 'ขอนแก่น',
  udonthani: 'อุดรธานี',
  ubonratchathani: 'อุบลราชธานี',
  songkhla: 'สงขลา',
  suratthani: 'สุราษฎร์ธานี',
  rayong: 'ระยอง',
  krabi: 'กระบี่',
  phitsanulok: 'พิษณุโลก',
  nakhonsawan: 'นครสวรรค์',
  nakhonsithammarat: 'นครศรีธรรมราช',
  saraburi: 'สระบุรี',
  lopburi: 'ลพบุรี',
  kanchanaburi: 'กาญจนบุรี',
  ratchaburi: 'ราชบุรี',
  phetchaburi: 'เพชรบุรี',
  prachuapkhirikhan: 'ประจวบคีรีขันธ์',
  chachoengsao: 'ฉะเชิงเทรา',
  suphanburi: 'สุพรรณบุรี',
  lampang: 'ลำปาง',
  lamphun: 'ลำพูน',
  phrae: 'แพร่',
  nan: 'น่าน',
  phayao: 'พะเยา',
  maehongson: 'แม่ฮ่องสอน',
  uttaradit: 'อุตรดิตถ์',
  tak: 'ตาก',
  sukhothai: 'สุโขทัย',
  kamphaengphet: 'กำแพงเพชร',
  phichit: 'พิจิตร',
  phetchabun: 'เพชรบูรณ์',
  uthaithani: 'อุทัยธานี',
  chainat: 'ชัยนาท',
  singburi: 'สิงห์บุรี',
  angthong: 'อ่างทอง',
  nakhonnayok: 'นครนายก',
  prachinburi: 'ปราจีนบุรี',
  sakaeo: 'สระแก้ว',
  chanthaburi: 'จันทบุรี',
  trat: 'ตราด',
  buriram: 'บุรีรัมย์',
  surin: 'สุรินทร์',
  sisaket: 'ศรีสะเกษ',
  roiet: 'ร้อยเอ็ด',
  kalasin: 'กาฬสินธุ์',
  mahasarakham: 'มหาสารคาม',
  sakonnakhon: 'สกลนคร',
  nakhonphanom: 'นครพนม',
  mukdahan: 'มุกดาหาร',
  yasothon: 'ยโสธร',
  amnatcharoen: 'อำนาจเจริญ',
  loei: 'เลย',
  nongkhai: 'หนองคาย',
  buengkan: 'บึงกาฬ',
  nongbualamphu: 'หนองบัวลำภู',
  chaiyaphum: 'ชัยภูมิ',
  chumphon: 'ชุมพร',
  ranong: 'ระนอง',
  phangnga: 'พังงา',
  trang: 'ตรัง',
  phatthalung: 'พัทลุง',
  satun: 'สตูล',
  pattani: 'ปัตตานี',
  yala: 'ยะลา',
  narathiwat: 'นราธิวาส',
};

/** High-frequency English district/subdistrict non-RTGS aliases -> Thai */
export const EN_PLACE_ALIASES: Record<string, string> = {
  sathorn: 'สาทร',
  sathon: 'สาทร',
  yannawa: 'ยานนาวา',
  silom: 'สีลม',
  klongtoey: 'คลองเตย',
  khlongtoei: 'คลองเตย',
  khlongtoey: 'คลองเตย',
  klongtoei: 'คลองเตย',
  wattana: 'วัฒนา',
  watthana: 'วัฒนา',
  pathumwan: 'ปทุมวัน',
  lumpini: 'ลุมพินี',
  lumphini: 'ลุมพินี',
  bangrak: 'บางรัก',
  chatuchak: 'จตุจักร',
  jatujak: 'จตุจักร',
  ladprao: 'ลาดพร้าว',
  lardprao: 'ลาดพร้าว',
  latphrao: 'ลาดพร้าว',
  huaikhwang: 'ห้วยขวาง',
  huaikwang: 'ห้วยขวาง',
  dindaeng: 'ดินแดง',
  phayathai: 'พญาไท',
  ratchathewi: 'ราชเทวี',
  ratchatewi: 'ราชเทวี',
  bangna: 'บางนา',
  phrakanong: 'พระโขนง',
  phrakhanong: 'พระโขนง',
  suanluang: 'สวนหลวง',
  prawet: 'ประเวศ',
  latkrabang: 'ลาดกระบัง',
  ladkrabang: 'ลาดกระบัง',
  minburi: 'มีนบุรี',
  bangkapi: 'บางกะปิ',
  bangsue: 'บางซื่อ',
  bangsu: 'บางซื่อ',
  dusit: 'ดุสิต',
  phranakhon: 'พระนคร',
  pomprap: 'ป้อมปราบศัตรูพ่าย',
  samphanthawong: 'สัมพันธวงศ์',
  thonburi: 'ธนบุรี',
  khlongsan: 'คลองสาน',
  klongsan: 'คลองสาน',
  bangkoknoi: 'บางกอกน้อย',
  bangkokyai: 'บางกอกใหญ่',
  bangplad: 'บางพลัด',
  bangphlat: 'บางพลัด',
  talingchan: 'ตลิ่งชัน',
  phasicharoen: 'ภาษีเจริญ',
  bangkae: 'บางแค',
  bangkhae: 'บางแค',
  bangkhunthian: 'บางขุนเทียน',
  chomthong: 'จอมทอง',
  ratburana: 'ราษฎร์บูรณะ',
  thungkru: 'ทุ่งครุ',
  thungkhru: 'ทุ่งครุ',
  bangbon: 'บางบอน',
  nongkhaem: 'หนองแขม',
  bangkhen: 'บางเขน',
  donmueang: 'ดอนเมือง',
  donmuang: 'ดอนเมือง',
  laksi: 'หลักสี่',
  saimai: 'สายไหม',
  khannayao: 'คันนายาว',
  buengkum: 'บึงกุ่ม',
  saphansung: 'สะพานสูง',
  wangthonglang: 'วังทองหลาง',
  khlongsamwa: 'คลองสามวา',
  nongchok: 'หนองจอก',
  thungmahamek: 'ทุ่งมหาเมฆ',
  thungwatdon: 'ทุ่งวัดดอน',
  suriwong: 'สุริยวงศ์',
  suriyawong: 'สุริยวงศ์',
  siphraya: 'สี่พระยา',
  klongtan: 'คลองตัน',
  khlongtan: 'คลองตัน',
  khlongtannuea: 'คลองตันเหนือ',
  khlongtoeinuea: 'คลองเตยเหนือ',
  phrakhanongnuea: 'พระโขนงเหนือ',
  hatyai: 'หาดใหญ่',
  haadyai: 'หาดใหญ่',
  pattaya: 'บางละมุง',
  huahin: 'หัวหิน',
  paknampho: 'ปากน้ำโพ',
  paknam: 'ปากน้ำ',
  bangphli: 'บางพลี',
  bangplee: 'บางพลี',
  pakkret: 'ปากเกร็ด',
  pakkred: 'ปากเกร็ด',
  bangyai: 'บางใหญ่',
  bangbuathong: 'บางบัวทอง',
  rangsit: 'ประชาธิปัตย์',
  thanyaburi: 'ธัญบุรี',
  khlongluang: 'คลองหลวง',
  lamphakchi: 'ลำผักชี',
  sriracha: 'ศรีราชา',
  siracha: 'ศรีราชา',
  sattahip: 'สัตหีบ',
  banglamung: 'บางละมุง',
  kathu: 'กะทู้',
  thalang: 'ถลาง',
  patong: 'ป่าตอง',
  samui: 'เกาะสมุย',
  kosamui: 'เกาะสมุย',
  kohsamui: 'เกาะสมุย',
  mueang: 'เมือง',
  muang: 'เมือง',
};

// Thai consonant -> coarse phonetic class (RTGS-inspired, collapses aspirated/unaspirated & homophones)
const TH_CONS_MAP: Record<string, string> = {
  ก: 'k', ข: 'k', ฃ: 'k', ค: 'k', ฅ: 'k', ฆ: 'k',
  ง: 'ng',
  จ: 'c', ฉ: 'c', ช: 'c', ฌ: 'c',
  ซ: 's', ศ: 's', ษ: 's', ส: 's',
  ญ: 'y', ย: 'y',
  ฎ: 'd', ด: 'd',
  ฏ: 't', ฐ: 't', ฑ: 't', ฒ: 't', ต: 't', ถ: 't', ท: 't', ธ: 't',
  ณ: 'n', น: 'n',
  บ: 'b', ป: 'p', ผ: 'p', พ: 'p', ภ: 'p',
  ฝ: 'f', ฟ: 'f',
  ม: 'm',
  ร: 'r', ฤ: 'r',
  ล: 'l', ฬ: 'l',
  ว: 'w',
  ห: 'h', ฮ: 'h',
  อ: '',
};

const TH_VOWEL_MAP: Record<string, string> = {
  'ะ': 'a', 'ั': 'a', 'า': 'a', 'ำ': 'am',
  'ิ': 'i', 'ี': 'i',
  'ึ': 'u', 'ื': 'u', 'ุ': 'u', 'ู': 'u',
  'เ': 'e', 'แ': 'e', 'โ': 'o', 'ไ': 'ai', 'ใ': 'ai',
};

const TH_TONE_SKIP = new Set(['่', '้', '๊', '๋', '็', '์', 'ๆ', 'ฯ', 'ฺ']);

/**
 * Normalize an English / Romanized string into a compact phonetic comparison key.
 * Collapses common Thai-English transliteration differences:
 *   ph/p, th/t, kh/k/c/q, ch/j, s/z/sh, w/v, rn->n (Sathorn=Sathon),
 *   ue/eu/oo/u->u, ae/ea/ee/e->e, aw/or/o->o, double letters -> single.
 */
export function normalizeLatinPhonetic(input: string): string {
  let s = String(input ?? '')
    .toLowerCase()
    .replace(/[^a-z]/g, '');
  if (!s) return '';

  // Common Thai-English spelling equivalences
  s = s
    .replace(/mueang|muang/g, 'muang')
    .replace(/krungthep/g, 'bangkok')
    .replace(/khwaeng|kwaeng|tambon|tambol|subdistrict/g, '')
    .replace(/amphoe|amphur|khet|district/g, '')
    .replace(/changwat|province/g, '')
    .replace(/rn\b/g, 'n')        // Sathorn -> Sathon, Prakarn -> Prakan
    .replace(/rm\b/g, 'm')        // Tham -> Tham
    .replace(/rd\b/g, 't')        // Lard -> Lat
    .replace(/ph/g, 'p')
    .replace(/th/g, 't')
    .replace(/kh/g, 'k')
    .replace(/ch/g, 'c')
    .replace(/sh/g, 's')
    .replace(/ck/g, 'k')
    .replace(/q/g, 'k')
    .replace(/j/g, 'c')
    .replace(/z/g, 's')
    .replace(/v/g, 'w')
    .replace(/d(?=[bcdfghjklmnpqrstvwxz]|$)/g, 't') // Thai final -d/-t both pronounced -t (Ladprao/Latphrao, Pakkred/Pakkret)
    .replace(/b(?=[bcdfghjklmnpqrstvwxz]|$)/g, 'p') // final -b/-p
    .replace(/l(?=[bcdfghjklmnpqrstvwxz]|$)/g, 'n') // Thai final -l pronounced -n (Chonburi/Cholburi)
    .replace(/r(?=[bcdfghjklmnpqrstvwxz]|$)/g, 'n') // Thai final -r pronounced -n (Sathorn/Sathon, Nakorn/Nakhon)
    .replace(/ay|ey/g, 'ai')
    .replace(/oy/g, 'oi')
    .replace(/uea|ua/g, 'ua')
    .replace(/ue|eu|oo|ou/g, 'u')
    .replace(/ae|ea|ee|ie/g, 'e')
    .replace(/aw|ao|or/g, 'o')
    .replace(/y/g, 'i')
    .replace(/h(?=[aeiou]|$)/g, (m, off, str) => (off === 0 ? 'h' : ''))
    .replace(/([a-z])\1+/g, '$1');

  return s;
}

/**
 * Convert a Thai place name (e.g. "ยานนาวา", "สาทร", "ปากน้ำโพ", "คลองเตย")
 * into the same normalized phonetic key space as `normalizeLatinPhonetic`.
 */
export function thaiToPhoneticKey(thai: string): string {
  const s = String(thai ?? '').trim();
  if (!s) return '';

  // Remove silent characters marked with karan (์)
  const cleaned = s.replace(/[ก-ฮ][ะ-ู]?์/g, '');
  let out = '';
  const chars = [...cleaned];
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    if (TH_TONE_SKIP.has(ch) || ch === ' ') continue;

    // Leading Thai vowels (เ แ โ ไ ใ) precede the consonant in Unicode but are pronounced AFTER the consonant
    if (ch === 'เ' || ch === 'แ' || ch === 'โ' || ch === 'ไ' || ch === 'ใ') {
      const next = chars[i + 1];
      if (next && TH_CONS_MAP[next] !== undefined) {
        // Handle เ-ีย / เ-ือ / เ-า / เ-าะ compound patterns
        const cMapped = TH_CONS_MAP[next];
        out += cMapped;
        i++;
        // Check second consonant in cluster (ห นำ เช่น หย, หม, หน, หล, หว, หร)
        if (next === 'ห' && chars[i + 1] && TH_CONS_MAP[chars[i + 1]] !== undefined) {
          out = out.slice(0, -1) + TH_CONS_MAP[chars[i + 1]];
          i++;
        }
        out += TH_VOWEL_MAP[ch];
        continue;
      }
      out += TH_VOWEL_MAP[ch];
      continue;
    }

    // ห นำ (silent leading ห before sonorant)
    if (ch === 'ห' && chars[i + 1] && 'งญนมยรลว'.includes(chars[i + 1])) {
      continue;
    }

    if (TH_CONS_MAP[ch] !== undefined) {
      out += TH_CONS_MAP[ch];
    } else if (TH_VOWEL_MAP[ch] !== undefined) {
      out += TH_VOWEL_MAP[ch];
    }
  }

  return normalizeLatinPhonetic(out);
}

/** Consonant-only skeleton of a normalized phonetic key (resilient to English vowel spelling differences) */
export function latinConsonantSkeleton(key: string): string {
  return key.replace(/[aeiou]/g, '').replace(/([a-z])\1+/g, '$1');
}

/** Levenshtein similarity (0..1) on Latin keys */
export function latinSim(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const m = a.length, n = b.length;
  let prev = new Uint16Array(n + 1);
  let curr = new Uint16Array(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    const ai = a.charCodeAt(i - 1);
    for (let j = 1; j <= n; j++) {
      const cost = ai === b.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    const t = prev; prev = curr; curr = t;
  }
  return Math.max(0, 1 - prev[n] / Math.max(m, n));
}

/**
 * Compare an English place phrase (e.g. "Yannawa", "Sathorn", "Pak Nam Pho", "Khlong Toei")
 * against a Thai Master Address name (e.g. "ยานนาวา", "สาทร", "ปากน้ำโพ", "คลองเตย").
 * Returns similarity 0..1 (>= 0.72 is a strong match inside a postal code pool).
 */
export function matchEnglishToThaiPlace(enPhrase: string, thaiName: string, thaiPhoneticKey?: string): number {
  const rawCompact = enPhrase.toLowerCase().replace(/[^a-z]/g, '');
  if (!rawCompact || rawCompact.length < 3) return 0;

  // Direct province alias: exact match for that province, NEVER fuzzy-match an unrelated subdistrict (e.g. "Bangkok" != "บางโคล่")
  const provAlias = EN_PROVINCE_ALIASES[rawCompact];
  if (provAlias) {
    if (provAlias === thaiName) return 1;
    if (thaiName === 'เมือง' + provAlias) return 0.9;
    return 0;
  }
  const placeAlias = EN_PLACE_ALIASES[rawCompact];
  if (placeAlias) {
    return placeAlias === thaiName ? 1 : 0;
  }

  const enKey = normalizeLatinPhonetic(rawCompact);
  const thKey = thaiPhoneticKey ?? thaiToPhoneticKey(thaiName);
  if (!enKey || !thKey) return 0;
  if (enKey === thKey) return 1;

  const fullScore = latinSim(enKey, thKey);
  const enSkel = latinConsonantSkeleton(enKey);
  const thSkel = latinConsonantSkeleton(thKey);
  const skelScore =
    enSkel.length >= 3 && thSkel.length >= 3 ? latinSim(enSkel, thSkel) : 0;

  return Math.max(fullScore, skelScore * 0.94);
}
