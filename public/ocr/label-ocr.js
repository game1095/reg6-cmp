/* อ่านตัวหนังสือบนซองด้วย OCR ในเครื่องผู้ใช้ — Privacy-First (Zero-Egress)
   อัปเกรดตาม function.md:
   1) ocrCore   WASM Multi-thread (เมื่อ crossOriginIsolated), Buffer Reuse + Zero-fill,
                Coarse-to-Fine minRect (4° -> 0.5°), Anisotropic Unclip (กันสระ/วรรณยุกต์ไทยขาด),
                Orientation Probe, 2-Pass Band Score, Dynamic Batching (<=256/512/1024/1600px),
                คืนค่า minCharConf / charConfs[] / top2[] จาก CTC logits
   2) Layout    Attachable Low-Conf Lines (0.35-0.54), Smart pick() ถ่วงน้ำหนักคำบ่งชี้/ขนาดฟอนต์/ความครบ
   3) Reader    Allowlist Model Cache (public/ocr/* เท่านั้น) + Worker lifecycle + clear() zero-fill */
function ocrCore() {
  let ort, det, rec, chars;
  let detCanvas = null, recCanvas = null;
  let detBuf = null, recBuf = null;

  const makeCanvas = (w, h) => new OffscreenCanvas(w, h);
  const ctx2d = c => c.getContext('2d', { willReadFrequently: true });

  function getReusableCanvas(kind, w, h) {
    let c = kind === 'det' ? detCanvas : recCanvas;
    if (!c) {
      c = makeCanvas(w, h);
      if (kind === 'det') detCanvas = c; else recCanvas = c;
    } else if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
    }
    return c;
  }

  function getReusableFloat32(kind, len) {
    let b = kind === 'det' ? detBuf : recBuf;
    if (!b || b.length < len) {
      b = new Float32Array(len);
      if (kind === 'det') detBuf = b; else recBuf = b;
    }
    return b.subarray(0, len);
  }

  function clear() {
    if (detBuf) detBuf.fill(0);
    if (recBuf) recBuf.fill(0);
    if (detCanvas) { detCanvas.width = 0; detCanvas.height = 0; detCanvas = null; }
    if (recCanvas) { recCanvas.width = 0; recCanvas.height = 0; recCanvas = null; }
  }

  async function init({ detModel, recModel, dict }, ort_) {
    ort = ort_;
    const opt = { executionProviders: ['wasm'], graphOptimizationLevel: 'all', logSeverityLevel: 3 };
    det = await ort.InferenceSession.create(detModel, opt);
    rec = await ort.InferenceSession.create(recModel, opt);
    chars = ['', ...dict.replace(/\r/g, '').replace(/\n$/, '').split('\n')];
    if (!chars.includes(' ')) chars.push(' ');
  }

  function fillTensorInto(c, mean, std, out, batchOffset) {
    const { width: w, height: h } = c;
    const d = ctx2d(c).getImageData(0, 0, w, h).data;
    const n = w * h;
    const m0 = mean[0], m1 = mean[1], m2 = mean[2];
    const s0 = 1 / std[0], s1 = 1 / std[1], s2 = 1 / std[2];
    const inv255 = 1 / 255;
    const o0 = batchOffset;
    const o1 = batchOffset + n;
    const o2 = batchOffset + n * 2;
    for (let i = 0; i < n; i++) {
      const p = i * 4;
      out[o0 + i] = (d[p + 2] * inv255 - m0) * s0; // B
      out[o1 + i] = (d[p + 1] * inv255 - m1) * s1; // G
      out[o2 + i] = (d[p] * inv255 - m2) * s2;     // R
    }
  }

  // Coarse-to-Fine minRect: กวาดหยาบทุก 4° แล้วเจาะละเอียด ±4° ที่ 0.5°
  function minRect(pts) {
    let best = null;
    const tryA = a => {
      const c = Math.cos(a), s = Math.sin(a);
      let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
      for (let i = 0; i < pts.length; i++) {
        const x = pts[i][0], y = pts[i][1];
        const u = x * c + y * s, v = y * c - x * s;
        if (u < x0) x0 = u;
        if (u > x1) x1 = u;
        if (v < y0) y0 = v;
        if (v > y1) y1 = v;
      }
      const w = x1 - x0 + 1, h = y1 - y0 + 1, ar = w * h;
      if (!best || ar < best.ar) {
        best = {
          ar, a, w, h,
          cx: ((x0 + x1) * c - (y0 + y1) * s) / 2,
          cy: ((x0 + x1) * s + (y0 + y1) * c) / 2,
        };
      }
    };
    for (let d = -44; d <= 44; d += 4) tryA(d * Math.PI / 180);
    const m = best.a;
    for (let d = -3.5; d <= 3.5; d += 0.5) tryA(m + d * Math.PI / 180);
    const origVertical = best.h > best.w * 1.4;
    if (best.h > best.w * 1.5) {
      best = { ...best, w: best.h, h: best.w, a: best.a + (best.a > 0 ? -1 : 1) * Math.PI / 2 };
    }
    best.origVertical = origVertical;
    return best;
  }

  async function detect(src, side) {
    const k = side / Math.max(src.width, src.height);
    const w = Math.max(32, Math.round(src.width * k / 32) * 32);
    const h = Math.max(32, Math.round(src.height * k / 32) * 32);
    const c = getReusableCanvas('det', w, h);
    const x = ctx2d(c);
    x.imageSmoothingQuality = 'high';
    x.drawImage(src, 0, 0, w, h);

    const buf = getReusableFloat32('det', w * h * 3);
    fillTensorInto(c, [0.485, 0.456, 0.406], [0.229, 0.224, 0.225], buf, 0);
    const r = await det.run({ [det.inputNames[0]]: new ort.Tensor('float32', buf, [1, 3, h, w]) });
    const p = r[det.outputNames[0]].data;

    const seen = new Uint8Array(w * h);
    const rawBoxes = [];
    const st = [];
    const sx = src.width / w, sy = src.height / h;

    for (let i = 0; i < p.length; i++) {
      if (seen[i] || p[i] < 0.3) continue;
      st.push(i);
      seen[i] = 1;
      let n = 0, sum = 0;
      const edge = [];
      while (st.length) {
        const j = st.pop(), jx = j % w, jy = (j / w) | 0;
        n++;
        sum += p[j];
        let border = false;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const X = jx + dx, Y = jy + dy;
            if (X < 0 || Y < 0 || X >= w || Y >= h) { border = true; continue; }
            const q = Y * w + X;
            if (p[q] < 0.3) border = true;
            else if (!seen[q]) { seen[q] = 1; st.push(q); }
          }
        }
        if (border) edge.push([jx, jy]);
      }
      if (n < 12 || sum / n < 0.5) continue;
      const b = minRect(edge);
      if (b.h < 3) continue;
      const d = (b.w * b.h * 1.5) / (2 * (b.w + b.h));
      rawBoxes.push({
        cx: b.cx * sx,
        cy: b.cy * sy,
        bw: b.w * sx,
        bh: b.h * sy,
        dx: d * 0.9 * sx,
        topPad: Math.max(d * sy, b.h * 0.22 * sy),
        botPad: Math.max(d * 0.85 * sy, b.h * 0.15 * sy),
        a: b.a,
        det: sum / n,
        origVertical: b.origVertical,
      });
    }

    // Anisotropic Unclip พร้อมป้องกันการทับบรรทัดข้างเคียงแนวตั้ง
    const boxes = [];
    for (let i = 0; i < rawBoxes.length; i++) {
      const b = rawBoxes[i];
      let topPad = b.topPad;
      let botPad = b.botPad;
      const halfH = b.bh * 0.5;
      const halfW = b.bw * 0.5;

      for (let j = 0; j < rawBoxes.length; j++) {
        if (i === j) continue;
        const o = rawBoxes[j];
        // ตรวจเฉพาะกล่องที่ซ้อนกันในแนวนอน
        const xOverlap = Math.min(b.cx + halfW, o.cx + o.bw * 0.5) - Math.max(b.cx - halfW, o.cx - o.bw * 0.5);
        if (xOverlap <= 0) continue;
        const dy = o.cy - b.cy;
        if (dy < 0) {
          const gapAbove = -dy - halfH - o.bh * 0.5;
          if (gapAbove > 0 && topPad > gapAbove * 0.72) topPad = Math.max(b.bh * 0.08, gapAbove * 0.72);
        } else if (dy > 0) {
          const gapBelow = dy - halfH - o.bh * 0.5;
          if (gapBelow > 0 && botPad > gapBelow * 0.72) botPad = Math.max(b.bh * 0.06, gapBelow * 0.72);
        }
      }

      const shift = (botPad - topPad) * 0.5;
      const cx = b.cx - shift * Math.sin(b.a);
      const cy = b.cy + shift * Math.cos(b.a);
      boxes.push({
        cx,
        cy,
        w: b.bw + 2 * b.dx,
        h: b.bh + topPad + botPad,
        a: b.a,
        det: b.det,
        origVertical: b.origVertical,
      });
    }
    return boxes;
  }

  /** Orientation Probe: ตรวจสัดส่วนกล่องแนวตั้งจาก det ก่อนกรอง w > h * 0.8 */
  async function probeOrientation(src, side = 640) {
    const boxes = await detect(src, side);
    if (!boxes.length) return { verticalRatio: 0, count: 0 };
    let vert = 0;
    for (const b of boxes) {
      if (b.origVertical) vert++;
    }
    return { verticalRatio: vert / boxes.length, count: boxes.length };
  }

  function decodeCtc(data, offset, T, C) {
    const rawChars = [];
    const rawConfs = [];
    const rawTop2 = [];
    let last = 0;

    for (let t = 0; t < T; t++) {
      const base = offset + t * C;
      let m1 = 0, v1 = -1e9;
      let m2 = 0, v2 = -1e9;
      for (let i = 0; i < C; i++) {
        const q = data[base + i];
        if (q > v1) {
          v2 = v1; m2 = m1;
          v1 = q; m1 = i;
        } else if (q > v2) {
          v2 = q; m2 = i;
        }
      }
      if (m1 && m1 !== last) {
        const ch = chars[m1] ?? '';
        if (ch) {
          rawChars.push(ch);
          rawConfs.push(Math.max(0, Math.min(1, v1)));
          rawTop2.push(m2 ? (chars[m2] ?? '') : '');
        }
      }
      last = m1;
    }

    // Trim leading/trailing spaces while keeping charConfs & top2 aligned 1:1 with text
    let start = 0;
    let end = rawChars.length;
    while (start < end && rawChars[start] === ' ') start++;
    while (end > start && rawChars[end - 1] === ' ') end--;

    const text = rawChars.slice(start, end).join('');
    const charConfs = rawConfs.slice(start, end);
    const top2 = rawTop2.slice(start, end);
    let sum = 0, minCharConf = 1;
    for (let i = 0; i < charConfs.length; i++) {
      sum += charConfs[i];
      if (charConfs[i] < minCharConf) minCharConf = charConfs[i];
    }
    const conf = charConfs.length ? sum / charConfs.length : 0;
    return {
      text,
      conf,
      minCharConf: charConfs.length ? minCharConf : 0,
      charConfs,
      top2,
    };
  }

  function drawBoxOnRecCanvas(src, b, bucketW) {
    const H = 48;
    const W = Math.min(bucketW, Math.max(48, Math.ceil((b.w / b.h) * H)));
    const c = getReusableCanvas('rec', bucketW, H);
    const x = ctx2d(c);
    x.save();
    x.fillStyle = '#808080';
    x.fillRect(0, 0, bucketW, H);
    x.imageSmoothingQuality = 'high';
    x.beginPath();
    x.rect(0, 0, W, H);
    x.clip();
    x.scale(W / b.w, H / b.h);
    x.translate(b.w / 2, b.h / 2);
    x.rotate(-b.a);
    x.translate(-b.cx, -b.cy);
    x.drawImage(src, 0, 0);
    x.restore();
    return c;
  }

  async function readLineSingle(src, b) {
    const H = 48;
    const W = Math.min(1600, Math.max(48, Math.ceil((b.w / b.h) * H)));
    const pad = Math.max(W, 160);
    const c = drawBoxOnRecCanvas(src, b, pad);
    const buf = getReusableFloat32('rec', pad * H * 3);
    fillTensorInto(c, [0.5, 0.5, 0.5], [0.5, 0.5, 0.5], buf, 0);
    const r = await rec.run({ [rec.inputNames[0]]: new ort.Tensor('float32', buf, [1, 3, H, pad]) });
    const o = r[rec.outputNames[0]];
    const [, T, C] = o.dims;
    return decodeCtc(o.data, 0, T, C);
  }

  // Dynamic Batching: จัดกลุ่มบรรทัดความกว้างใกล้เคียงกัน (<=256, <=512, <=1024, <=1600 px) รันทีละ 4-6 บรรทัด
  const WIDTH_BUCKETS = [256, 512, 1024, 1600];
  const MAX_BATCH = 6;
  let dynamicBatchOk = true;

  async function readBoxesBatched(src, boxes) {
    if (!boxes.length) return [];
    const results = new Array(boxes.length);

    if (!dynamicBatchOk || boxes.length === 1) {
      for (let i = 0; i < boxes.length; i++) {
        results[i] = await readLineSingle(src, boxes[i]);
      }
      return results;
    }

    const H = 48;
    const buckets = new Map();
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      const estW = Math.min(1600, Math.max(48, Math.ceil((b.w / b.h) * H)));
      const bw = WIDTH_BUCKETS.find(w => estW <= w) ?? 1600;
      let list = buckets.get(bw);
      if (!list) { list = []; buckets.set(bw, list); }
      list.push(i);
    }

    for (const [bucketW, indices] of buckets.entries()) {
      for (let start = 0; start < indices.length; start += MAX_BATCH) {
        const chunk = indices.slice(start, start + MAX_BATCH);
        const B = chunk.length;
        if (B === 1) {
          results[chunk[0]] = await readLineSingle(src, boxes[chunk[0]]);
          continue;
        }
        try {
          const stride = bucketW * H * 3;
          const buf = getReusableFloat32('rec', B * stride);
          for (let bi = 0; bi < B; bi++) {
            const c = drawBoxOnRecCanvas(src, boxes[chunk[bi]], bucketW);
            fillTensorInto(c, [0.5, 0.5, 0.5], [0.5, 0.5, 0.5], buf, bi * stride);
          }
          const r = await rec.run({
            [rec.inputNames[0]]: new ort.Tensor('float32', buf, [B, 3, H, bucketW]),
          });
          const o = r[rec.outputNames[0]];
          const [, T, C] = o.dims;
          const d = o.data;
          for (let bi = 0; bi < B; bi++) {
            results[chunk[bi]] = decodeCtc(d, bi * T * C, T, C);
          }
        } catch {
          // Safe fallback to single-line mode if runtime/model rejects dynamic batch
          dynamicBatchOk = false;
          for (const idx of chunk) {
            results[idx] = await readLineSingle(src, boxes[idx]);
          }
        }
      }
    }
    return results;
  }

  // 2-Pass Band Score: จัดอันดับกล่องตามสัดส่วนความสูงใกล้ค่ามัธยฐานของข้อความจ่าหน้า (กันโลโก้ใหญ่กินโควตา)
  function rankBoxesByBand(boxes) {
    if (boxes.length <= 1) return boxes;
    const heights = boxes.map(b => b.h).sort((a, b) => a - b);
    const medH = heights[heights.length >> 1] || 20;
    return boxes.slice().sort((a, b) => {
      const scoreBox = x => {
        const ratio = x.h / medH;
        // ให้คะแนนสูงสุดกับบรรทัดที่ความสูงอยู่ในช่วง 0.5x..2.2x ของค่ามัธยฐาน (โซนจ่าหน้า)
        const bandFit = ratio >= 0.48 && ratio <= 2.2
          ? 2.0 - Math.abs(Math.log(ratio))
          : Math.max(0.1, 1.0 - Math.abs(Math.log(ratio)));
        const aspectBonus = Math.min(1.5, (x.w / Math.max(1, x.h)) * 0.25);
        return bandFit * 2.2 + aspectBonus + (x.det || 0.5);
      };
      return scoreBox(b) - scoreBox(a);
    });
  }

  async function read(src, { side = 960, max = 40, near = null, twoPass = true } = {}) {
    const t0 = performance.now();
    const detected = (await detect(src, side)).filter(
      b => b.w > b.h * 0.8 && (!near || (Math.abs(b.cx - near.x) < near.w && Math.abs(b.cy - near.y) < near.h)),
    );
    const ranked = rankBoxesByBand(detected).slice(0, max);
    const t1 = performance.now();
    const out = [];

    const pushResults = (boxes, recs) => {
      for (let i = 0; i < boxes.length; i++) {
        const r = recs[i];
        if (r && r.text && r.conf > 0.3) {
          out.push({ ...boxes[i], ...r });
        }
      }
    };

    if (twoPass && ranked.length > 22) {
      // Pass 1: อ่านเฉพาะโซนจ่าหน้าหลัก 22 บรรทัดแรก
      const pass1Boxes = ranked.slice(0, 22);
      const pass1Recs = await readBoxesBatched(src, pass1Boxes);
      pushResults(pass1Boxes, pass1Recs);

      const joined = out.map(l => l.text).join('\n');
      const hasZip = /(?<!\d)[1-9]\d{4}(?!\d)/.test(joined);
      const hasPhone = /0\d[\d -]{7,}/.test(joined);
      const hasMeta = /\b(?:COD|TH)\b|[A-Z]{2}\d{9}TH|เก็บเงินปลายทาง/i.test(joined);

      // Pass 2: อ่านส่วนที่เหลือเฉพาะเมื่อยังขาดรหัสไปรษณีย์ / เบอร์โทร / COD หรือเลขพัสดุ
      if (!hasZip || !hasPhone || !hasMeta) {
        const pass2Boxes = ranked.slice(22);
        const pass2Recs = await readBoxesBatched(src, pass2Boxes);
        pushResults(pass2Boxes, pass2Recs);
      }
    } else {
      const recs = await readBoxesBatched(src, ranked);
      pushResults(ranked, recs);
    }

    return { lines: out, w: src.width, h: src.height, ms: [t1 - t0, performance.now() - t1] };
  }

  return { init, read, detect, probeOrientation, clear };
}

self.Layout = (() => {
  const TH = /[ก-๙]/;
  const PLACE = /ตำบล|แขวง|อำเภอ|เขต|จังหวัด|(?:^|[\s\d])[ตอจ]\.|กรุงเทพ|กทม/;
  const STREET = /ถนน|ถ\.|ซอย|ซ\.|หมู่|ม\.\s*\d|เลขที่|อาคาร|\d+\/\d+|ตู้\s*ปณ|สำนักงาน|โรงเรียน|ที่ทำการ|เทศบาล|องค์การ/;
  const WHO = /^(?:กรุณา(?:นำ)?ส่ง|ผู้รับ|เรียน|ถึง|นาย|นาง|น\.ส\.|นส\.|ด\.[ชญ]\.|คุณ|บริษัท|บจก|หจก|ห้างหุ้นส่วน|ร\.ต|พ\.ต|ส\.ต|จ\.ส|ว่าที่|ดร\.|นพ\.|พญ\.|ผู้อำนวยการ|ผู้ว่า|นายก|หัวหน้า|ปลัด|to\b|attn)/i;
  const RECEIVER_MARK = /(?:นาม)?ผู้รับ|กรุณา(?:นำ)?ส่ง|ส่งถึง|\bto\s*[:：]/i;
  const PHONE_RX = /0\d[\d -]{7,}/;
  const ZIP = /(?<!\d)[1-9]\d{4}(?!\d)/;
  const median = a => a.slice().sort((x, y) => x - y)[a.length >> 1];

  const WORDS = 'กรุงเทพมหานคร มหาวิทยาลัย โรงพยาบาล ที่ทำการปกครอง สำนักงาน ไปรษณีย์ พหลโยธิน โรงเรียน เทศบาล จังหวัด หมู่บ้าน องค์การบริหาร สหกรณ์ อำเภอ ตำบล'.split(' ');
  const lev = (a, b) => {
    let p = [...b, 0].map((_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const q = [i];
      for (let j = 1; j <= b.length; j++) q[j] = Math.min(p[j] + 1, q[j - 1] + 1, p[j - 1] + (a[i - 1] !== b[j - 1]));
      p = q;
    }
    return p[b.length];
  };

  function word(s, w) {
    const edge = w === 'ตำบล' || w === 'อำเภอ', max = w.length > 8 ? 2 : 1;
    let i = 0;
    while (i < s.length) {
      if (s.startsWith(w, i)) { i += w.length; continue; }
      if (edge && i && s[i - 1] !== ' ') { i++; continue; }
      let best = null;
      for (let n = w.length + 1; n >= w.length - 1; n--) {
        const c = s.substr(i, n);
        if (c.length < n || /[\s\d]/.test(c)) continue;
        const d = lev(c, w);
        if (d <= max && (!best || d < best.d)) best = { d, n };
      }
      if (best && !s.slice(i + 1, i + best.n + 2).includes(w)) {
        const c = s.substr(i, best.n);
        if (
          (c[0] === w[0] && c.at(-1) === w.at(-1)) ||
          (best.n === w.length && (c[0] === w[0] || c.slice(1) === w.slice(1)) && !/^[ะ-ฺ็-๎]/.test(s.slice(i + best.n)))
        ) {
          s = s.slice(0, i) + w + s.slice(i + best.n);
          i += w.length;
          continue;
        }
      }
      i++;
    }
    return s;
  }

  function fix(s) {
    s = s.replace(/\s+([ะาำิีึืุู็่้๊๋์])/g, '$1').replace(/\s{2,}/g, ' ').trim();
    s = s.replace(/([ก-๙]{3})(?=[ตอจ]\.\s?[ก-ฮเ-ไ])/g, '$1 ').replace(/(COD\s*)[$B](?=\s*\d)/gi, '$1฿');
    for (const w of WORDS) s = word(s, w);
    s = s.replace(/^(\S{2,7})\s+(?=(?:คุณ|นาย|นาง|ผู้|หัวหน้า)\S)/, (m, t) =>
      lev(t, 'เรียน') <= 3 && !/^(?:คุณ|นาย|นาง|ผู้)/.test(t) ? 'เรียน ' : m,
    );
    if (/^(?:เรียน\s*)?(?:คุณ|นาย|นาง)/.test(s) && (s.match(/\d/g) || []).length === 1) {
      s = s.replace(/(^|\s)\d(?=[ก-ฮเ-ไ])/, '$1');
    }
    return s
      .replace(/ถน[นมบ](?=[ก-ฮเแโใไ])/g, 'ถนน')
      .replace(/^[มบ]าย(?!อ(?:\s|$))(?=[ก-ฮเแโใไ])/, 'นาย')
      .replace(/เ[ขซชร][ดตค](?=\s*\d)/g, 'เขต')
      .replace(/(ไปรษณีย์\s*)เ[ก-ฮ]{1,3}(?=\s*\d)/g, '$1เขต');
  }

  /** lines จาก OCR -> [{text, conf, minCharConf, score, avgH, ...}] */
  function blocks(o, inter) {
    const L = o.lines.filter(l => l.conf >= 0.55 && l.text.length > 1);
    if (!L.length) return [];

    // Attachable Low-Conf Lines (0.35 <= conf < 0.55): ไม่สร้างบล็อกใหม่ แต่ผูกเข้ากับบล็อกจ่าหน้าที่ชิดกันพร้อมป้าย weak
    const Low = o.lines.filter(l => l.conf >= 0.35 && l.conf < 0.55 && l.text.length > 1);

    const long = L.filter(l => l.w > l.h * 4);
    const a = median((long.length ? long : L).map(l => l.a));
    const c = Math.cos(a), s = Math.sin(a);
    const project = l => ({ ...l, u: l.cx * c + l.cy * s, v: l.cy * c - l.cx * s });

    const P = L.map(project).sort((x, y) => x.v - y.v);
    const rows = [];
    for (const l of P) {
      const r = rows.find(
        r =>
          Math.abs(r.v - l.v) < 0.55 * Math.min(r.h, l.h) &&
          Math.max(r.h, l.h) < 2 * Math.min(r.h, l.h) &&
          Math.max(l.u - l.w / 2 - r.x1, r.x0 - l.u - l.w / 2) < 1.8 * Math.max(r.h, l.h),
      );
      if (r) {
        r.p.push(l);
        r.x0 = Math.min(r.x0, l.u - l.w / 2);
        r.x1 = Math.max(r.x1, l.u + l.w / 2);
      } else {
        rows.push({ p: [l], v: l.v, h: l.h, x0: l.u - l.w / 2, x1: l.u + l.w / 2, isLowAttached: false });
      }
    }

    // ผูก Low-Conf line เข้ากับแถวเดิมถ้าอยู่ระนาบเดียวกัน หรือเก็บเป็นแถวรอผูกเข้าบล็อก
    const orphanLowRows = [];
    for (const l of Low.map(project)) {
      const r = rows.find(
        r =>
          Math.abs(r.v - l.v) < 0.55 * Math.min(r.h, l.h) &&
          Math.max(r.h, l.h) < 2 * Math.min(r.h, l.h) &&
          Math.max(l.u - l.w / 2 - r.x1, r.x0 - l.u - l.w / 2) < 1.8 * Math.max(r.h, l.h),
      );
      if (r) {
        r.p.push(l);
        r.x0 = Math.min(r.x0, l.u - l.w / 2);
        r.x1 = Math.max(r.x1, l.u + l.w / 2);
        r.isLowAttached = true;
      } else {
        const text = fix(l.text);
        if (TH.test(text) || PHONE_RX.test(text) || ZIP.test(text)) {
          orphanLowRows.push({
            p: [l],
            v: l.v,
            h: l.h,
            x0: l.u - l.w / 2,
            x1: l.u + l.w / 2,
            text,
            conf: l.conf,
            minCharConf: l.minCharConf ?? l.conf,
            isLowAttached: true,
          });
        }
      }
    }

    for (const r of rows) {
      r.p.sort((x, y) => x.u - y.u);
      r.text = fix(r.p.map(l => l.text).join(' '));
      const n = r.p.reduce((t, l) => t + l.text.length, 0);
      r.conf = r.p.reduce((t, l) => t + l.conf * l.text.length, 0) / n;
      r.minCharConf = Math.min(...r.p.map(l => (typeof l.minCharConf === 'number' ? l.minCharConf : l.conf)));
    }

    const good = rows.filter(
      r =>
        inter ||
        TH.test(r.text) ||
        (ZIP.test(r.text) && r.text.length < 9) ||
        PHONE_RX.test(r.text) ||
        /^[A-Za-z][A-Za-z .,'()-]{5,}$/.test(r.text),
    );

    const out = [];
    const SENDER_START = /^\s*(?:นาม)?(?:ผู้ส่ง|จาก|ฝากส่งโดย|from\b)/i;
    const RECEIVER_START = /^\s*(?:นาม)?(?:ผู้รับ|กรุณา(?:นำ)?ส่ง|ส่งถึง|to\s*[:：])/i;
    for (const r of good.sort((x, y) => x.v - y.v)) {
      let best = null, gap = 1e9;
      const isRecvHead = RECEIVER_START.test(r.text);
      for (const b of out) {
        // แยกบล็อกใหม่ทันทีเมื่อขึ้นหัวข้อ "ผู้รับ:" ต่อจากบล็อก "ผู้ส่ง:"
        if (isRecvHead && SENDER_START.test(b[0].text)) continue;
        const q = b.at(-1), h = Math.max(q.h, r.h), g = r.v - q.v;
        if (g < 2.5 * h && h < 1.9 * Math.min(q.h, r.h) && Math.min(q.x1, r.x1) - Math.max(q.x0, r.x0) > -0.5 * h && g < gap) {
          best = b;
          gap = g;
        }
      }
      if (best) best.push(r);
      else out.push([r]);
    }

    // ผูกแถวความมั่นใจต่ำ (0.35-0.54) เข้ากับบล็อกที่ชิดกันเท่านั้น (ห้ามตั้งบล็อกใหม่เอง)
    for (const lr of orphanLowRows) {
      let bestB = null, bestDist = 1e9;
      for (const b of out) {
        for (const q of b) {
          const h = Math.max(q.h, lr.h);
          const dy = Math.abs(lr.v - q.v);
          const xOverlap = Math.min(q.x1, lr.x1) - Math.max(q.x0, lr.x0);
          if (dy < 1.8 * h && h < 1.9 * Math.min(q.h, lr.h) && xOverlap > -0.4 * h && dy < bestDist) {
            bestB = b;
            bestDist = dy;
          }
        }
      }
      if (bestB) {
        bestB.push(lr);
        bestB.sort((x, y) => x.v - y.v);
      }
    }

    return out
      .map(b => {
        const top = b.findIndex(r => WHO.test(r.text));
        if (top > 0 && !b.slice(0, top).some(r => PLACE.test(r.text) || /ผู้ส่ง/.test(r.text))) {
          b = b.slice(top);
        }
        const t = b.map(r => r.text).join('\n');
        const n = b.reduce((k, r) => k + r.text.length, 0);
        let score =
          (ZIP.test(t) ? 3 : 0) +
          (PLACE.test(t) ? 3 : 0) +
          (STREET.test(t) ? 1 : 0) +
          (b.some(r => WHO.test(r.text)) ? 2 : 0) +
          (b.length > 1 ? 1 : 0);
        if (inter) score = b.length > 1 ? b.length + (/\d/.test(t) ? 2 : 0) : 0;
        const allLines = b.flatMap(r => r.p);
        const avgH = b.reduce((sum, r) => sum + r.h, 0) / b.length;
        const minCharConf = Math.min(...b.map(r => r.minCharConf ?? r.conf));
        return {
          text: t,
          conf: b.reduce((k, r) => k + r.conf * r.text.length, 0) / n,
          minCharConf,
          weak: b.filter(r => r.conf < 0.88 || r.isLowAttached).map(r => r.text),
          score,
          avgH,
          from: /^\s*(?:นาม)?(?:ผู้ส่ง|จาก)/.test(t),
          hasReceiverMark: RECEIVER_MARK.test(t),
          hasPhone: PHONE_RX.test(t),
          x: (b[0].x0 + b[0].x1) / 2,
          y: b[0].v,
          box: {
            x: (Math.min(...allLines.map(l => l.cx)) + Math.max(...allLines.map(l => l.cx))) / 2,
            y: (Math.min(...allLines.map(l => l.cy)) + Math.max(...allLines.map(l => l.cy))) / 2,
            w: Math.max(...allLines.map(l => l.w)) * 0.75 + 40,
            h: (Math.max(...allLines.map(l => l.cy)) - Math.min(...allLines.map(l => l.cy))) * 0.8 + 60,
          },
        };
      })
      .filter(b => b.score >= (inter ? 4 : 5));
  }

  /** Smart pick(): ให้คะแนนจากคำบ่งชี้ผู้รับ + ความครบ + ขนาดฟอนต์เฉลี่ย และใช้ตำแหน่งตัดสินเมื่อสูสี */
  function pick(o, inter) {
    const b = blocks(o, inter);
    if (!b.length) return null;
    const to = b.filter(x => !x.from || x.hasReceiverMark);
    if (!to.length) return null;
    const medH = median(to.map(x => x.avgH)) || 1;
    const pos = x => x.y / o.h + 0.5 * (x.x / o.w);
    const recvScore = x =>
      (x.hasReceiverMark ? 5 : 0) +
      x.score +
      (x.hasPhone ? 1.5 : 0) +
      Math.min(1.5, x.avgH / medH);

    to.sort((x, y) => {
      const diff = recvScore(y) - recvScore(x);
      if (Math.abs(diff) > 1.5) return diff;
      return pos(y) - pos(x);
    });
    const receiver = to[0];
    const sender =
      b.find(x => x.from) ||
      to.slice(1).find(x => /[1-9]\d{4}/.test(x.text)) ||
      null;
    return { receiver, sender };
  }

  return { blocks, pick, fix };
})();

self.LabelOcr = (() => {
  const base = new URL('.', document.currentScript?.src || location.href).href;
  const MODEL_CACHE_NAME = 'cmp-ocr-models-v1';
  const MODEL_ALLOWLIST = ['label-ocr.js', 'ocr-engine.js', 'ocr-det.js', 'ocr-rec.js'];

  let worker, starting, seq = 0, chain = Promise.resolve();
  const wait = new Map();
  const fail = m => Object.assign(new Error(m), { th: m });

  /** Strict Allowlist Model Cache: แคชเฉพาะไฟล์โมเดลคงที่ใน public/ocr/* ห้ามแคช blob: หรือข้อมูลผู้ใช้ */
  async function warmAllowlistModelCache() {
    if (typeof caches === 'undefined') return;
    try {
      const allowUrls = new Set(MODEL_ALLOWLIST.map(f => new URL(f, base).href));
      const cache = await caches.open(MODEL_CACHE_NAME);
      const existing = await cache.keys();
      // Purge any entry not strictly on the static model allowlist
      for (const req of existing) {
        if (!allowUrls.has(req.url)) await cache.delete(req);
      }
      for (const url of allowUrls) {
        const hit = await cache.match(url);
        if (!hit) {
          const res = await fetch(url, { credentials: 'same-origin' });
          if (res.ok && res.type === 'basic') await cache.put(url, res);
        }
      }
    } catch {
      // Cache API unavailable or blocked; proceed seamlessly without caching
    }
  }

  const load = f => new Promise((ok, no) => {
    const s = document.createElement('script');
    s.charset = 'utf-8';
    s.src = base + f;
    s.onload = ok;
    s.onerror = () => {
      s.remove();
      no(fail('โหลดตัวอ่าน OCR ไม่ครบ กรุณารีเฟรชแล้วกดอ่านใหม่'));
    };
    document.head.append(s);
  });

  const call = (m, tr) => new Promise((ok, no) => {
    const id = ++seq;
    wait.set(id, { ok, no });
    worker.postMessage({ id, ...m }, tr || []);
  });

  function boot() {
    const core = OcrCore();
    const un = s => {
      const b = atob(s);
      const u = new Uint8Array(b.length);
      for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i);
      return u;
    };
    self.onmessage = async ({ data: m }) => {
      try {
        let out;
        if (m.init) {
          const f = m.init;
          const wasmBytes = un(f.wasm);
          const detBytes = un(f.det);
          const recBytes = un(f.rec);
          const isolated = Boolean(self.crossOriginIsolated);
          const desiredThreads = isolated
            ? Math.min(4, Math.max(2, (self.navigator?.hardwareConcurrency || 2) - 1))
            : 1;
          ort.env.wasm.simd = true;
          ort.env.wasm.numThreads = desiredThreads;
          ort.env.wasm.wasmBinary = wasmBytes.buffer;
          ort.env.logLevel = 'error';
          try {
            await core.init({ detModel: detBytes, recModel: recBytes, dict: f.dict }, ort);
          } catch {
            // Safe fallback to single-thread WASM if threaded sub-worker is restricted by browser/CSP
            ort.env.wasm.numThreads = 1;
            await core.init({ detModel: detBytes, recModel: recBytes, dict: f.dict }, ort);
          }
          // Zero-fill temporary base64 decode buffers after session creation
          detBytes.fill(0);
          recBytes.fill(0);
          out = { threads: ort.env.wasm.numThreads, isolated };
        } else if (m.clear) {
          core.clear();
          out = true;
        } else if (m.probe) {
          try {
            out = await core.probeOrientation(m.img, m.side);
          } finally {
            m.img.close();
          }
        } else {
          try {
            out = await core.read(m.img, { side: m.side, near: m.near, twoPass: m.twoPass !== false });
          } finally {
            m.img.close();
          }
        }
        self.postMessage({ id: m.id, out });
      } catch (e) {
        self.postMessage({ id: m.id, err: String(e?.message || e) });
      }
    };
  }

  /** เตรียมตัวอ่าน OCR (รองรับ WASM Multi-thread อัตโนมัติเมื่อ crossOriginIsolated) */
  function ready() {
    return (starting ??= (async () => {
      await Promise.all(['ocr-engine.js', 'ocr-det.js', 'ocr-rec.js'].map(load));
      const f = self.OCR_FILES;
      const src =
        '(async()=>{' +
        f.ort
          .replace(/import\.meta\.url/g, 'self.location.href')
          .replace(/export\s*\{([^{}]*)\}\s*;?\s*$/, (_, x) =>
            'const ort={' +
            x
              .split(',')
              .map(p => {
                const [v, n] = p.trim().split(' as ');
                return JSON.stringify(n || v) + ':' + v;
              })
              .join(',') +
            '};',
          ) +
        `\nconst OcrCore=${ocrCore};\n(${boot})();})().catch(e=>setTimeout(()=>{throw e}));`;
      const blobUrl = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
      worker = new Worker(blobUrl);
      URL.revokeObjectURL(blobUrl);
      worker.onmessage = ({ data }) => {
        const w = wait.get(data.id);
        wait.delete(data.id);
        data.err ? w?.no(new Error(data.err)) : w?.ok(data.out);
      };
      const died = new Promise((_, no) => {
        worker.onerror = () => {
          const x = fail('เบราว์เซอร์นี้เปิดตัวอ่าน OCR ไม่ได้ ลองใช้ Chrome หรือ Safari รุ่นใหม่');
          wait.forEach(w => w.no(x));
          wait.clear();
          no(x);
        };
      });
      const { ort: _, ...m } = f;
      await Promise.race([call({ init: m }), died]);
      self.OCR_FILES = null;
      // Warm strict allowlist model cache in background (never blocks first scan)
      void warmAllowlistModelCache();
    })().catch(e => {
      starting = null;
      worker?.terminate();
      worker = null;
      throw e.th ? e : fail('เปิดตัวอ่าน OCR ไม่สำเร็จ ลองโหลดหน้าใหม่');
    }));
  }

  /** อ่านภาพ (canvas/bitmap) ทีละภาพ คืนบรรทัดข้อความพร้อมตำแหน่ง + minCharConf/top2 */
  function lines(src, side = 960, near = null, opts = {}) {
    const run = async () => {
      await ready();
      const img = await createImageBitmap(src);
      return call({ img, side, near, twoPass: opts.twoPass !== false }, [img]);
    };
    const p = chain.then(run);
    chain = p.catch(() => {});
    return p;
  }

  /** ตรวจแนวข้อความภาพนิ่งจาก det ก่อนเลือกมุมหมุน */
  function probeOrientation(src, side = 640) {
    const run = async () => {
      await ready();
      const img = await createImageBitmap(src);
      return call({ probe: true, img, side }, [img]);
    };
    const p = chain.then(run);
    chain = p.catch(() => {});
    return p;
  }

  /** สั่ง Worker ล้าง buffer ชั่วคราวใน RAM (Zero-fill) */
  function clear() {
    if (!worker) return Promise.resolve();
    const run = () => call({ clear: true });
    const p = chain.then(run);
    chain = p.catch(() => {});
    return p;
  }

  const turn = (b, q) => {
    const c = document.createElement('canvas');
    const odd = q % 2;
    c.width = odd ? b.height : b.width;
    c.height = odd ? b.width : b.height;
    const x = c.getContext('2d');
    x.translate(c.width / 2, c.height / 2);
    x.rotate((q * Math.PI) / 2);
    x.drawImage(b, -b.width / 2, -b.height / 2);
    return c;
  };

  return { ready, lines, probeOrientation, clear, turn };
})();
