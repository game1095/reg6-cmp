/* อ่านตัวหนังสือบนซองด้วย OCR ในเครื่องผู้ใช้ ไม่ใช้ AI ภายนอก และไม่ส่งภาพออกจากเครื่อง
   1) ocrCore   หาบรรทัดข้อความ (PP-OCR detection) แล้วอ่านทีละบรรทัด (PP-OCR ภาษาไทย) ทำงานใน Worker
   2) Layout    เลือกเฉพาะบล็อกจ่าหน้า ตัดโฆษณา บาร์โค้ด รหัสงานพิมพ์
   3) Reader    เปิด Worker และคุยกับหน้าจอ */
function ocrCore() {
  let ort, det, rec, chars;
  const canvas = (w, h) => new OffscreenCanvas(w, h), ctx2d = c => c.getContext('2d', { willReadFrequently: true });
  async function init({ detModel, recModel, dict }, ort_) {
    ort = ort_;
    const opt = { executionProviders: ['wasm'], graphOptimizationLevel: 'all', logSeverityLevel: 3 };
    det = await ort.InferenceSession.create(detModel, opt); rec = await ort.InferenceSession.create(recModel, opt);
    chars = ['', ...dict.replace(/\r/g, '').replace(/\n$/, '').split('\n')]; if (!chars.includes(' ')) chars.push(' ');
  }
  function tensor(c, mean, std) {
    const { width: w, height: h } = c, d = ctx2d(c).getImageData(0, 0, w, h).data, n = w * h, out = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) out[k * n + i] = (d[i * 4 + 2 - k] / 255 - mean[k]) / std[k];   // BGR
    return new ort.Tensor('float32', out, [1, 3, h, w]);
  }
  // กล่องเอียงที่เล็กที่สุดซึ่งคลุมจุดทั้งหมด
  function minRect(pts) {
    let best = null;
    const tryA = a => { const c = Math.cos(a), s = Math.sin(a); let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (const [x, y] of pts) { const u = x * c + y * s, v = y * c - x * s; if (u < x0) x0 = u; if (u > x1) x1 = u; if (v < y0) y0 = v; if (v > y1) y1 = v; } const ar = (x1 - x0 + 1) * (y1 - y0 + 1); if (!best || ar < best.ar) best = { ar, a, w: x1 - x0 + 1, h: y1 - y0 + 1, cx: ((x0 + x1) * c - (y0 + y1) * s) / 2, cy: ((x0 + x1) * s + (y0 + y1) * c) / 2 }; };
    for (let d = -45; d <= 45; d += 3) tryA(d * Math.PI / 180);
    const m = best.a; for (let d = -2.5; d <= 2.5; d += .5) tryA(m + d * Math.PI / 180);
    if (best.h > best.w * 1.5) { best = { ...best, w: best.h, h: best.w, a: best.a + (best.a > 0 ? -1 : 1) * Math.PI / 2 }; }
    return best;
  }
  async function detect(src, side) {
    const k = side / Math.max(src.width, src.height), w = Math.max(32, Math.round(src.width * k / 32) * 32), h = Math.max(32, Math.round(src.height * k / 32) * 32);
    const c = canvas(w, h), x = ctx2d(c); x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, w, h);
    const r = await det.run({ [det.inputNames[0]]: tensor(c, [.485, .456, .406], [.229, .224, .225]) }), p = r[det.outputNames[0]].data;
    const seen = new Uint8Array(w * h), boxes = [], st = [];
    for (let i = 0; i < p.length; i++) {
      if (seen[i] || p[i] < .3) continue;
      st.push(i); seen[i] = 1; let n = 0, sum = 0; const edge = [];
      while (st.length) {
        const j = st.pop(), jx = j % w, jy = (j / w) | 0; n++; sum += p[j]; let border = false;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = jx + dx, Y = jy + dy; if (X < 0 || Y < 0 || X >= w || Y >= h) { border = true; continue; } const q = Y * w + X; if (p[q] < .3) border = true; else if (!seen[q]) { seen[q] = 1; st.push(q); } }
        if (border) edge.push([jx, jy]);
      }
      if (n < 12 || sum / n < .5) continue;
      const b = minRect(edge), d = b.w * b.h * 1.6 / (2 * (b.w + b.h)), sx = src.width / w, sy = src.height / h;
      if (b.h < 3) continue;
      boxes.push({ cx: b.cx * sx, cy: b.cy * sy, w: (b.w + 2 * d) * sx, h: (b.h + 2 * d) * sy, a: b.a, det: sum / n });
    }
    return boxes;
  }
  async function readLine(src, b) {
    const H = 48, W = Math.min(1600, Math.max(48, Math.ceil(b.w / b.h * H))), pad = Math.max(W, 160), c = canvas(pad, H), x = ctx2d(c);
    x.fillStyle = '#808080'; x.fillRect(0, 0, pad, H); x.imageSmoothingQuality = 'high';
    x.beginPath(); x.rect(0, 0, W, H); x.clip(); x.scale(W / b.w, H / b.h); x.translate(b.w / 2, b.h / 2); x.rotate(-b.a); x.translate(-b.cx, -b.cy); x.drawImage(src, 0, 0);
    const r = await rec.run({ [rec.inputNames[0]]: tensor(c, [.5, .5, .5], [.5, .5, .5]) }), o = r[rec.outputNames[0]], [, T, C] = o.dims, d = o.data;
    let text = '', last = 0, sum = 0, n = 0;
    for (let t = 0; t < T; t++) { let m = 0, v = -1; for (let i = 0; i < C; i++) { const q = d[t * C + i]; if (q > v) { v = q; m = i; } } if (m && m !== last) { text += chars[m] ?? ''; sum += v; n++; } last = m; }
    return { text: text.trim(), conf: n ? sum / n : 0 };
  }
  async function read(src, { side = 960, max = 40, near = null } = {}) {
    const t0 = performance.now(), boxes = (await detect(src, side)).filter(b => b.w > b.h * .8 && (!near || Math.abs(b.cx - near.x) < near.w && Math.abs(b.cy - near.y) < near.h)).sort((a, b) => b.w * b.h - a.w * a.h).slice(0, max), t1 = performance.now(), out = [];
    for (const b of boxes) { const r = await readLine(src, b); if (r.text && r.conf > .3) out.push({ ...b, ...r }); }
    return { lines: out, w: src.width, h: src.height, ms: [t1 - t0, performance.now() - t1] };
  }
  return { init, read, detect };
}

self.Layout = (() => {
  const TH = /[ก-๙]/, PLACE = /ตำบล|แขวง|อำเภอ|เขต|จังหวัด|(?:^|[\s\d])[ตอจ]\.|กรุงเทพ|กทม/, STREET = /ถนน|ถ\.|ซอย|ซ\.|หมู่|ม\.\s*\d|เลขที่|อาคาร|\d+\/\d+|ตู้\s*ปณ|สำนักงาน|โรงเรียน|ที่ทำการ|เทศบาล|องค์การ/;
  const WHO = /^(?:กรุณา(?:นำ)?ส่ง|ผู้รับ|เรียน|ถึง|นาย|นาง|น\.ส\.|นส\.|ด\.[ชญ]\.|คุณ|บริษัท|บจก|หจก|ห้างหุ้นส่วน|ร\.ต|พ\.ต|ส\.ต|จ\.ส|ว่าที่|ดร\.|นพ\.|พญ\.|ผู้อำนวยการ|ผู้ว่า|นายก|หัวหน้า|ปลัด|to\b|attn)/i;
  const ZIP = /(?<!\d)[1-9]\d{4}(?!\d)/, median = a => a.slice().sort((x, y) => x - y)[a.length >> 1];
  // แก้คำสามัญบนจ่าหน้าที่ OCR อ่านเพี้ยน 1-2 ตัวอักษร (ไม่แตะชื่อคน)
  const WORDS = 'กรุงเทพมหานคร มหาวิทยาลัย โรงพยาบาล ที่ทำการปกครอง สำนักงาน ไปรษณีย์ พหลโยธิน โรงเรียน เทศบาล จังหวัด หมู่บ้าน องค์การบริหาร สหกรณ์ อำเภอ ตำบล'.split(' ');
  const lev = (a, b) => { let p = [...b, 0].map((_, i) => i); for (let i = 1; i <= a.length; i++) { const q = [i]; for (let j = 1; j <= b.length; j++) q[j] = Math.min(p[j] + 1, q[j - 1] + 1, p[j - 1] + (a[i - 1] !== b[j - 1])); p = q; } return p[b.length]; };
  function word(s, w) {
    const edge = w === 'ตำบล' || w === 'อำเภอ', max = w.length > 8 ? 2 : 1; let i = 0;
    while (i < s.length) {
      if (s.startsWith(w, i)) { i += w.length; continue; }
      if (edge && i && s[i - 1] !== ' ') { i++; continue; }
      let best = null;
      for (let n = w.length + 1; n >= w.length - 1; n--) { const c = s.substr(i, n); if (c.length < n || /[\s\d]/.test(c)) continue; const d = lev(c, w); if (d <= max && (!best || d < best.d)) best = { d, n }; }
      // ตัวแรกหรือตัวท้ายต้องตรง เพื่อไม่กินตัวอักษรข้างเคียง
      if (best && !s.slice(i + 1, i + best.n + 2).includes(w)) { const c = s.substr(i, best.n); if (c[0] === w[0] && c.at(-1) === w.at(-1) || best.n === w.length && (c[0] === w[0] || c.slice(1) === w.slice(1)) && !/^[ะ-ฺ็-๎]/.test(s.slice(i + best.n))) { s = s.slice(0, i) + w + s.slice(i + best.n); i += w.length; continue; } }
      i++;
    }
    return s;
  }
  function fix(s) {
    s = s.replace(/\s+([ะาำิีึืุู็่้๊๋์])/g, '$1').replace(/\s{2,}/g, ' ').trim();
    s = s.replace(/([ก-๙]{3})(?=[ตอจ]\.\s?[ก-ฮเ-ไ])/g, '$1 ').replace(/(COD\s*)[$B](?=\s*\d)/gi, '$1฿');
    for (const w of WORDS) s = word(s, w);
    s = s.replace(/^(\S{2,7})\s+(?=(?:คุณ|นาย|นาง|ผู้|หัวหน้า)\S)/, (m, t) => lev(t, 'เรียน') <= 3 && !/^(?:คุณ|นาย|นาง|ผู้)/.test(t) ? 'เรียน ' : m);
    if (/^(?:เรียน\s*)?(?:คุณ|นาย|นาง)/.test(s) && (s.match(/\d/g) || []).length === 1) s = s.replace(/(^|\s)\d(?=[ก-ฮเ-ไ])/, '$1');
    return s.replace(/ถน[นมบ](?=[ก-ฮเแโใไ])/g, 'ถนน').replace(/^[มบ]าย(?!อ(?:\s|$))(?=[ก-ฮเแโใไ])/, 'นาย').replace(/เ[ขซชร][ดตค](?=\s*\d)/g, 'เขต').replace(/(ไปรษณีย์\s*)เ[ก-ฮ]{1,3}(?=\s*\d)/g, '$1เขต');
  }
  /** lines จาก OCR -> [{text, conf, score}] เรียงบล็อกที่น่าจะเป็นผู้รับก่อน */
  function blocks(o, inter) {
    const L = o.lines.filter(l => l.conf >= .55 && l.text.length > 1); if (!L.length) return [];
    // หมุนพิกัดให้บรรทัดอยู่แนวนอน
    const long = L.filter(l => l.w > l.h * 4), a = median((long.length ? long : L).map(l => l.a)), c = Math.cos(a), s = Math.sin(a);
    const P = L.map(l => ({ ...l, u: l.cx * c + l.cy * s, v: l.cy * c - l.cx * s })).sort((x, y) => x.v - y.v);
    const rows = [];
    for (const l of P) {
      const r = rows.find(r => Math.abs(r.v - l.v) < .55 * Math.min(r.h, l.h) && Math.max(r.h, l.h) < 2 * Math.min(r.h, l.h) && Math.max(l.u - l.w / 2 - r.x1, r.x0 - l.u - l.w / 2) < 1.8 * Math.max(r.h, l.h));
      if (r) { r.p.push(l); r.x0 = Math.min(r.x0, l.u - l.w / 2); r.x1 = Math.max(r.x1, l.u + l.w / 2); } else rows.push({ p: [l], v: l.v, h: l.h, x0: l.u - l.w / 2, x1: l.u + l.w / 2 });
    }
    for (const r of rows) { r.p.sort((x, y) => x.u - y.u); r.text = fix(r.p.map(l => l.text).join(' ')); const n = r.p.reduce((t, l) => t + l.text.length, 0); r.conf = r.p.reduce((t, l) => t + l.conf * l.text.length, 0) / n; }
    const good = rows.filter(r => inter || TH.test(r.text) || ZIP.test(r.text) && r.text.length < 9 || /0\d[\d -]{7,}/.test(r.text) || /^[A-Za-z][A-Za-z .,'()-]{5,}$/.test(r.text));
    // ต่อบรรทัดที่ชิดกัน ตัวขนาดใกล้กัน และเหลื่อมกันแนวนอน
    const out = [];
    for (const r of good.sort((x, y) => x.v - y.v)) {
      let best = null, gap = 1e9;
      for (const b of out) { const q = b.at(-1), h = Math.max(q.h, r.h), g = r.v - q.v; if (g < 2.5 * h && h < 1.9 * Math.min(q.h, r.h) && Math.min(q.x1, r.x1) - Math.max(q.x0, r.x0) > -.5 * h && g < gap) { best = b; gap = g; } }
      if (best) best.push(r); else out.push([r]);
    }
    return out.map(b => {
      const top = b.findIndex(r => WHO.test(r.text)); if (top > 0 && !b.slice(0, top).some(r => PLACE.test(r.text) || /ผู้ส่ง/.test(r.text))) b = b.slice(top);
      const t = b.map(r => r.text).join('\n'), n = b.reduce((k, r) => k + r.text.length, 0);
      let score = (ZIP.test(t) ? 3 : 0) + (PLACE.test(t) ? 3 : 0) + (STREET.test(t) ? 1 : 0) + (b.some(r => WHO.test(r.text)) ? 2 : 0) + (b.length > 1 ? 1 : 0);
      if (inter) score = b.length > 1 ? b.length + (/\d/.test(t) ? 2 : 0) : 0;
      return { text: t, conf: b.reduce((k, r) => k + r.conf * r.text.length, 0) / n, weak: b.filter(r => r.conf < .88).map(r => r.text), score, from: /^\s*(?:นาม)?(?:ผู้ส่ง|จาก)/.test(t), x: (b[0].x0 + b[0].x1) / 2, y: b[0].v, box: (P => ({ x: (Math.min(...P.map(l => l.cx)) + Math.max(...P.map(l => l.cx))) / 2, y: (Math.min(...P.map(l => l.cy)) + Math.max(...P.map(l => l.cy))) / 2, w: Math.max(...P.map(l => l.w)) * .75 + 40, h: (Math.max(...P.map(l => l.cy)) - Math.min(...P.map(l => l.cy))) * .8 + 60 }))(b.flatMap(r => r.p)) };
    }).filter(b => b.score >= (inter ? 4 : 5));
  }
  /** {receiver, sender} ผู้ส่งมักอยู่บนซ้าย ผู้รับอยู่ล่างขวา */
  function pick(o, inter) {
    const b = blocks(o, inter); if (!b.length) return null;
    const to = b.filter(x => !x.from), pos = x => x.y / o.h + .5 * x.x / o.w; if (!to.length) return null;
    to.sort((x, y) => pos(y) - pos(x)); const receiver = to[0], sender = b.find(x => x.from) || to.slice(1).find(x => /[1-9]\d{4}/.test(x.text)) || null;
    return { receiver, sender };
  }
  return { blocks, pick, fix };
})();

self.LabelOcr = (() => {
  const base = new URL('.', document.currentScript?.src || location.href).href;
  let worker, starting, seq = 0, chain = Promise.resolve(); const wait = new Map();
  const fail = m => Object.assign(new Error(m), { th: m });
  const load = f => new Promise((ok, no) => { const s = document.createElement('script'); s.charset = 'utf-8'; s.src = base + f; s.onload = ok; s.onerror = () => { s.remove(); no(fail('โหลดตัวอ่าน OCR ไม่ครบ ตรวจอินเทอร์เน็ตแล้วกดอ่านใหม่')); }; document.head.append(s); });
  const call = (m, tr) => new Promise((ok, no) => { const id = ++seq; wait.set(id, { ok, no }); worker.postMessage({ id, ...m }, tr || []); });
  function boot() {
    const core = OcrCore(), un = s => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };
    self.onmessage = async ({ data: m }) => {
      try {
        let out;
        if (m.init) { const f = m.init; ort.env.wasm.numThreads = 1; ort.env.wasm.wasmBinary = un(f.wasm).buffer; ort.env.logLevel = 'error'; await core.init({ detModel: un(f.det), recModel: un(f.rec), dict: f.dict }, ort); }
        else { out = await core.read(m.img, { side: m.side, near: m.near }); m.img.close(); }
        self.postMessage({ id: m.id, out });
      } catch (e) { self.postMessage({ id: m.id, err: String(e?.message || e) }); }
    };
  }
  /** เตรียมตัวอ่าน (ครั้งแรกโหลดประมาณ 15 MB) */
  function ready() {
    return starting ??= (async () => {
      await Promise.all(['ocr-engine.js', 'ocr-det.js', 'ocr-rec.js'].map(load));
      const f = self.OCR_FILES, src = '(async()=>{' + f.ort.replace(/import\.meta\.url/g, 'self.location.href').replace(/export\s*\{([^{}]*)\}\s*;?\s*$/, (_, x) => 'const ort={' + x.split(',').map(p => { const [v, n] = p.trim().split(' as '); return JSON.stringify(n || v) + ':' + v; }).join(',') + '};') + `\nconst OcrCore=${ocrCore};\n(${boot})();})().catch(e=>setTimeout(()=>{throw e}));`;
      worker = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
      worker.onmessage = ({ data }) => { const w = wait.get(data.id); wait.delete(data.id); data.err ? w?.no(new Error(data.err)) : w?.ok(data.out); };
      const died = new Promise((_, no) => { worker.onerror = e => { const x = fail('เบราว์เซอร์นี้เปิดตัวอ่าน OCR ไม่ได้ ลองใช้ Chrome หรือ Safari รุ่นใหม่'); console.error('worker', e.message, e.lineno); wait.forEach(w => w.no(x)); wait.clear(); no(x); }; });
      const { ort: _, ...m } = f; await Promise.race([call({ init: m }), died]); self.OCR_FILES = null;
    })().catch(e => { starting = null; worker?.terminate(); worker = null; throw e.th ? e : (console.error(e), fail('เปิดตัวอ่าน OCR ไม่สำเร็จ ลองโหลดหน้าใหม่')); });
  }
  /** อ่านภาพ (canvas/bitmap) ทีละภาพ คืนบรรทัดข้อความพร้อมตำแหน่ง */
  function lines(src, side = 960, near = null) {
    const run = async () => { await ready(); const img = await createImageBitmap(src); return call({ img, side, near }, [img]); };
    const p = chain.then(run); chain = p.catch(() => {}); return p;
  }
  const turn = (b, q) => { const c = document.createElement('canvas'), odd = q % 2; c.width = odd ? b.height : b.width; c.height = odd ? b.width : b.height; const x = c.getContext('2d'); x.translate(c.width / 2, c.height / 2); x.rotate(q * Math.PI / 2); x.drawImage(b, -b.width / 2, -b.height / 2); return c; };
  return { ready, lines, turn };
})();
