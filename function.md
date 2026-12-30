# CMP Smart Scanner — แผนการอัปเกรดประสิทธิภาพ OCR แบบ Privacy-First (Zero-Egress)

เอกสารนี้กำหนดแนวทางการอัปเกรดระบบ OCR ของ **CMP Smart Scanner** (ต่อยอดจาก `ocr-camera-spec.md`) ให้มีความ **แม่นยำขึ้น เร็วขึ้น และประหยัดทรัพยากรเครื่องมากขึ้น** ภายใต้เงื่อนไขหลักว่า **ความเสี่ยงที่ข้อมูลลูกค้าจะหลุดออกสู่ภายนอกต้องอยู่ในระดับ "ต่ำมาก" หรือ "ไม่มีเลย (Zero-Egress)"**

---

## 1. กฎเหล็กด้านความเป็นส่วนตัวและความปลอดภัย (Zero-Egress Guardrails)

ทุกการเปลี่ยนแปลงในแผนอัปเกรดนี้ต้องปฏิบัติตามข้อกำหนดต่อไปนี้อย่างเคร่งครัด:

1. **Zero External Network Egress:** ห้ามส่งภาพ ข้อความดิบ ผลลัพธ์ OCR หรือสถิติการใช้งานออกไปยังโดเมนภายนอก (รวมถึง CDN, Google Fonts, Analytics และ Error Tracker) ไฟล์รันไทม์และโมเดลทั้งหมดต้องโฮสต์จาก Origin เดียวกันใน `public/ocr/`
2. **Zero PII in Persistent Storage:** ห้ามบันทึกข้อมูลลูกค้า (ชื่อ, เบอร์โทร, ที่อยู่, COD, เลขพัสดุ, ภาพถ่าย, `rawText`) ลง `localStorage`, `sessionStorage`, `IndexedDB` หรือ `Cache API` โดยเด็ดขาด — แคชได้เฉพาะไฟล์โมเดลคงที่ใน `public/ocr/*` เท่านั้น
3. **Ephemeral Memory & Data Minimization:** ข้อมูลดิบระหว่างประมวลผล (`Canvas`, `ImageBitmap`, `bannerText`, `top2[]`, thumbnail เทียบเฟรม) ต้องอยู่ใน RAM เท่านั้น และถูกทำลายหรือเขียนทับทันทีหลังแยกฟิลด์เสร็จ
4. **No Real Customer Data in Dev/Test:** ห้ามนำภาพซองพัสดุลูกค้าจริงมาทำชุดทดสอบ (Golden Benchmark), เทรนโมเดล, commit ลง Git หรือส่งเข้าเครื่องมือ AI ภายนอก ให้ใช้ **Synthetic Data (ภาพจำลองที่สร้างขึ้นเอง)** เท่านั้น
5. **HTTPS-First Live Stream:** ผลักดันการใช้งานผ่าน `HTTPS` เพื่อใช้กล้องวิดีโอสด (`getUserMedia`) บน RAM แทนกล้อง Native (`capture="environment"`) ที่เสี่ยงต่อการบันทึกภาพลงแกลเลอรีและซิงก์ขึ้นคลาวด์ส่วนตัว

### 1.1 การล็อกระดับเบราว์เซอร์ด้วย HTTP Security Headers

ตั้งค่าที่ Web Server / Reverse Proxy (ควรทดสอบร่วมกับบิลด์จริงของ `ocr-engine.js` และ Vite):

```http
Content-Security-Policy:
  default-src 'self';
  script-src 'self' 'wasm-unsafe-eval';
  worker-src 'self' blob:;
  connect-src 'self';
  img-src 'self' blob: data:;
  media-src 'self' blob:;
  style-src 'self' 'unsafe-inline';
  font-src 'self';
  object-src 'none';
  base-uri 'self';
  form-action 'self';
  frame-ancestors 'none';

Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: require-corp
Referrer-Policy: no-referrer
Permissions-Policy: camera=(self), geolocation=(), microphone=()
```

> **หมายเหตุ:** `COOP` + `COEP` นอกจากช่วยแยก Origin Isolation เพื่อความปลอดภัยแล้ว ยังปลดล็อก `SharedArrayBuffer` ให้ ONNX Runtime WASM รันแบบ **Multi-thread** ได้เร็วขึ้นโดยไม่ต้องพึ่งบริการภายนอก

---

## 2. ภาพรวมสถาปัตยกรรมที่อัปเกรด (Upgraded Privacy-First Pipeline)

```mermaid
flowchart TD
    A["Input: Live Video (HTTPS) / Photo"] --> B["1. Pre-OCR Frame Gate (<15ms)<br/>Grayscale 160px ใน RAM เท่านั้น"]
    B -->|"เบลอ / มือสั่น / แสงจ้า"| B1["ข้ามเฟรม & แนะนำผู้ใช้"]
    B -->|"ซองเดิมไม่ขยับ (MAD ต่ำ)"| B2["ข้าม OCR ลดความร้อน/แบต"]
    B -->|"นิ่ง & คมชัด"| C["ROI Full-Res Capture<br/>ส่ง Transferable เข้า Worker แล้วปิด Bitmap ทันที"]

    C --> D["2. Web Worker: public/ocr/label-ocr.js<br/>WASM Multi-thread + Allowlist Model Cache"]
    D --> D1["Fast det (640–960px) + Orientation Probe<br/>+ Coarse-to-Fine minRect + Anisotropic Unclip"]
    D1 --> D2["2-Pass Band Score + Dynamic Batched rec<br/>คืนค่า text + minCharConf + top2[]"]
    D2 --> D3["Zero-fill Buffer & Clear Temp Canvas"]

    D2 --> E["3. Field-Level Fusion (localOcr.ts)<br/>รวมผลระดับฟิลด์ + Normalized Early Exit"]
    E --> F["4. Weighted Thai Parser & Address<br/>Confusion Cost + Zip-Neighbor + S10 Repair"]
    F --> G["5. Data Minimization<br/>ทิ้ง rawText / bannerText / top2[] ทันที"]
    G --> H["ShipmentItem (RAM เท่านั้น)<br/>+ ปุ่มล้างข้อมูลจบกะ"]
```

---

## 3. รายละเอียดการอัปเกรดแยกตามโมดูล (ความเสี่ยงต่ำ / ไม่มีเลย)

### 3.1 ตัวคัดกรองเฟรมก่อนเข้า OCR (`src/lib/ocr/frameQuality.ts`, `src/lib/autoScan.ts`)

* **วัตถุประสงค์:** ลดการรัน OCR เสียเปล่าบนเฟรมเบลอ มือสั่น หรือซองเดิมที่เก็บไปแล้ว
* **กลไกการทำงาน:**
  * ย่อพื้นที่ ROI เป็นภาพขาวดำขนาด `160–240 px` บน RAM (ใช้เวลา `<15 ms`) โดย **คงภาพสี RGB ต้นฉบับ** ไว้ส่งให้ OCR
  * **Sharpness (Laplacian Variance):** หากต่ำกว่าเกณฑ์ `T_blur` ให้ข้ามเฟรมและแจ้ง `"ถือซองนิ่งอีกนิด"`
  * **Motion Stability (MAD ระหว่างเฟรมติดกัน):** รอให้มือเริ่มนิ่ง (`< T_move`) ก่อนยิง OCR
  * **Burst Frame Picker:** ในโหมดกดถ่ายเอง ให้เก็บ candidate 5–6 เฟรมในช่วง ~300 ms แล้วคัดเฉพาะ 2–3 เฟรมที่คมที่สุดส่งเข้า `readLabel()`
  * **Scene-Change Detection (Auto-Scan):** เก็บ thumbnail ขาวดำของซองที่เพิ่งเก็บสำเร็จไว้เทียบ หากภาพยังไม่เปลี่ยน (`< T_same`) จะไม่รัน OCR ซ้ำ และทันทีที่เปลี่ยนซองแล้วนิ่ง ระบบจะอ่านซองใหม่ได้ไวขึ้น
  * **Glare / Exposure Check:** ตรวจสัดส่วนพิกเซลสว่างจ้า (`Y > 245`) เพื่อแจ้ง `"เอียงซองหลบแสงสะท้อน"` หรือแนะนำเปิดไฟฉาย
* **Privacy Guardrail:** เก็บเฉพาะ grayscale thumbnail ขนาดเล็กใน RAM เขียนทับทันทีเมื่อเปลี่ยนซอง และเคลียร์เป็น `0` เมื่อปิดกล้อง

### 3.2 เร่งความเร็วรันไทม์และการตรวจจับ (`public/ocr/label-ocr.js`, `src/hooks/useRearCamera.ts`)

* **WASM Multi-thread อัตโนมัติ:**
  * ตรวจสอบ `self.crossOriginIsolated` ตอน `init()` หากเป็นจริงให้ตั้ง `numThreads = Math.min(4, Math.max(2, (navigator.hardwareConcurrency || 2) - 1))` พร้อม SIMD (หากเปิดผ่าน HTTP LAN จะถอยกลับไปใช้ `1` thread อัตโนมัติ)
  * *หมายเหตุ:* เลือกใช้ WASM เป็นค่าเริ่มต้นเพื่อความปลอดภัยและเสถียรภาพสูงสุด (หลีกเลี่ยงปัญหา memory retention ของไดรเวอร์ GPU)
* **Allowlist Model Cache & Brotli:**
  * เสิร์ฟไฟล์โมเดล `public/ocr/*` ด้วย Brotli (`.br`) และแคชลง Cache API / IndexedDB ด้วย **Strict Allowlist เฉพาะไฟล์โมเดลคงที่ที่มีเวอร์ชันกำกับ** ห้ามแคช `blob:` หรือข้อมูลผู้ใช้
* **Buffer Reuse & Transferable:**
  * ส่งภาพเข้า Worker ด้วย Transferable `ImageBitmap` / `ArrayBuffer` และจอง `Float32Array` ไว้ใช้ซ้ำใน Worker ลด GC Pause
* **เร่งความเร็ว `detect()` และ `read()`:**
  * **Coarse-to-Fine `minRect`:** กวาดหามุมเอียงหยาบทุก `4°` แล้วเจาะละเอียด `±4°` ที่ `0.5°` (หรือใช้ Rotating Calipers)
  * **Orientation Probe (ภาพนิ่ง):** ตรวจสัดส่วนกล่องจาก `det` **ก่อน** กรอง `w > h * 0.8` หากกล่องส่วนใหญ่เป็นแนวตั้ง (`h > w * 1.4`) ให้หมุน `90°/270°` ทันทีโดยไม่เสียเวลารัน `rec` ในมุม `0°`
  * **2-Pass Band Score (แก้ข้อจำกัด `max: 40`):** จัดอันดับกล่องตามสัดส่วนความสูงที่ใกล้เคียงค่ามัธยฐานของข้อความจ่าหน้า (กันโลโก้ขนาดใหญ่กินโควตา) อ่าน **Pass 1** เฉพาะโซนจ่าหน้าหลัก (12–22 บรรทัด) และอ่าน **Pass 2** เพิ่มเติมเฉพาะเมื่อยังขาดเบอร์โทร/COD/เลขพัสดุ
  * **Dynamic Batching:** หากโมเดล `ocr-rec` รองรับ dynamic batch ให้จัดกลุ่มบรรทัดความกว้างใกล้เคียงกัน (`<=256`, `<=512`, `<=1024`, `<=1600 px`) รันทีละ 4–8 บรรทัด
* **กล้อง (`useRearCamera.ts`):** ตรวจ `getCapabilities()` ก่อนสั่ง `focusMode: 'continuous'` และ `exposureMode: 'continuous'` รวมถึงตัวเลือก `zoom` เล็กน้อย (`1.2×–1.5×`) เพื่อให้โฟกัสคมชัดขึ้น

### 3.3 ความแม่นยำ OCR, Layout และ Field-Level Fusion (`public/ocr/label-ocr.js`, `src/lib/localOcr.ts`)

* **Anisotropic Unclip สำหรับภาษาไทย:** ขยายขอบกล่องแนวตั้งมากกว่าแนวนอน (ด้านบน 18–25% ด้านล่าง 12–18% โดยไม่ทับบรรทัดข้างเคียง) เพื่อไม่ให้สระ/วรรณยุกต์ไทยถูกตัดขาด
* **Confidence ระดับตัวอักษร:** ให้ `readLine()` คืนค่า `minCharConf`, `charConfs[]` และ `top2[]` (ตัวเลือกอันดับ 2 จาก CTC logit) เพื่อตรวจจับตัวเลขที่โมเดลลังเล (เช่น รหัสไปรษณีย์หรือเบอร์โทรที่ผิดเพียง 1 หลัก)
* **ยืดหยุ่น Layout Engine:**
  * **Attachable Low-Conf Lines:** บรรทัดที่ `0.35 <= conf < 0.55` ไม่นำไปสร้างบล็อกใหม่ แต่ยอมให้ผูกเข้ากับบล็อกจ่าหน้าที่อยู่ชิดกันพร้อมป้าย `weak` (ช่วยกู้เบอร์โทร/ตำบลบนสลิปความร้อนซีด)
  * **Smart `pick()`:** ให้คะแนนบล็อกผู้รับจากคำบ่งชี้ (`ผู้รับ/ส่งถึง/TO`), ขนาดฟอนต์เฉลี่ย และความครบขององค์ประกอบ โดยใช้ตำแหน่ง `y/h + 0.5 * x/w` เป็นตัวตัดสินเมื่อคะแนนสูสี
  * **External Phone Injection:** หักเบอร์โทรที่อยู่ในบล็อก `sender` ออกก่อน แล้วเลือกเบอร์นอกบล็อกที่อยู่ใกล้บล็อก `receiver` ที่สุด
* **Field-Level Fusion (`localOcr.ts`):**
  * เปลี่ยนจากการโหวตเลือกข้อความทั้งก้อนจากเฟรมเดียว เป็นการรวมผล **แยกตามฟิลด์** ข้ามเฟรม/ข้ามสเกล:
    * **เลขพัสดุ S10:** เลือกค่าที่ผ่าน Check Digit ทันที
    * **พื้นที่/รหัสไปรษณีย์:** เลือกชุดที่ตรง Master Address และมี `minCharConf` สูงสุด
    * **เบอร์โทร:** เลือกเบอร์ที่ตรงเกณฑ์ CMP (10 หลัก `06/08/09` หรือ 9 หลัก) และความมั่นใจรวมสูงสุด
    * **ชื่อ/ที่อยู่:** โหวตระดับบรรทัดถ่วงน้ำหนักด้วย `conf`
  * **Normalized Early Exit & Conditional `1184px`:**
    * วิดีโอสด: หยุดทันทีเมื่อ 2 เฟรมให้ผลฟิลด์หลักตรงกันและไม่มี `minCharConf` ต่ำ
    * ภาพนิ่ง: รัน `960px` ก่อน หากได้พื้นที่+เบอร์ครบและ `minCharConf >= 0.80` ให้ข้ามรอบ `1184px`

### 3.4 การแยกข้อมูลภาษาไทย (`src/lib/thaiAddress.ts`, `src/lib/thaiParser.ts`, `src/lib/parser/fieldExtractors.ts`)

* **Weighted Thai Confusion Cost:** ปรับ Levenshtein ให้มีต้นทุนต่ำ (`0.25–0.40`) สำหรับอักษรไทย/ตัวเลขที่หน้าตาคล้ายกัน (`ด↔ต↔ค↔ศ`, `บ↔ป↔ษ↔พ↔ผ↔ฝ`, `ข↔ช↔ซ`, `น↔ม↔ณ`, `ก↔ถ↔ภ`, `ล↔ส↔อ`, `เ↔แ`, `ิ↔ี`, `่↔้`, `0↔O`, `1↔I↔l`, `5↔S`, `8↔B`)
* **Inverted Index Lookup:** สร้างดัชนีค้นหา Master Address แยกตาม `zip`, `province`, `bone(district)` ครั้งเดียวตอนโหลดแอป
* **Zip-Confusion Recovery:** หาก `byZip()` ไม่พบพื้นที่ตรงกัน ให้ลองค้นในรหัสไปรษณีย์ที่ต่างกัน 1 หลัก (เน้นหลักที่ `charConfs` ต่ำหรือใช้ `top2`) โดยยังคง **กฎเหล็กไม่เดาตำบลเอง** หากยังกำกวม
* **S10 Check-Digit Repair:** เมื่อเลขพัสดุ 13 หลักไม่ผ่าน Check Digit ให้ลองแทนที่หลักที่ `charConfs` ต่ำสุด 1–2 ตำแหน่งด้วย `top2` หรืออักษรคล้ายเลข ยอมรับเฉพาะผลที่ Check Digit ผ่านพร้อมติดสถานะให้ตรวจตา
* **Localized COD Negation:** ตรวจคำปฏิเสธ (`ไม่เก็บเงิน`, `NO COD`, `NON-COD`) เฉพาะในระยะ ±40–60 ตัวอักษรรอบคำว่า COD แทนการเช็กทั้งภาพ

---

## 4. มาตรการความสะอาดของหน่วยความจำและการปฏิบัติงาน (Data Hygiene)

1. **Memory Hygiene หลังจบทุกเฟรม:**
   * เรียก `bitmap.close()` และตั้ง `canvas.width = 0; canvas.height = 0;` ทันทีหลังจบการอ่าน
   * เคลียร์ buffer ชั่วคราวใน Worker (`fill(0)`) เมื่อปิดกล้องหรือเรียก `stop()`
   * ลบทิ้ง `rawText`, `bannerText`, `top2[]` ทันทีหลัง `scanPipeline.ts` แยกฟิลด์ลง `ShipmentItem` เสร็จ
2. **Zero Console Leakage:** ตัด `console.log` / `console.debug` ออกใน Production Build ทั้งหมด (ผ่าน Vite `esbuild.drop` หรือ guard `import.meta.env.DEV`)
3. **Session & UI Privacy:**
   * เพิ่มปุ่ม **"ล้างข้อมูลทั้งหมด (จบกะ)"** เพื่อเคลียร์ `items`, `BatchDefaults.sender`, thumbnail และส่งคำสั่งรีเซ็ต Worker
   * แสดงข้อความเตือนชัดเจนเมื่อใช้งานโหมดอัปโหลดรูปหรือ HTTP Native Camera ให้ผู้ใช้ลบภาพต้นฉบับออกจากแกลเลอรีมือถือหลังสแกนเสร็จ และเคลียร์ `input.value = ''` ทันที
4. **ชุดทดสอบสังเคราะห์ (Synthetic Thai Label Generator):**
   * สร้างสคริปต์สร้างภาพจ่าหน้าปลอม (ใช้ชื่อ/ที่อยู่จำลอง) ด้วยฟอนต์ไทยและฟอนต์สลิปความร้อน พร้อมเอฟเฟกต์เบลอ เอียง เงาสะท้อน หมึกจาง เพื่อใช้วัดผล **Golden Benchmark** และทดสอบ **INT8 Quantization** โดยไม่ต้องใช้ข้อมูลลูกค้าจริงเลย

---

## 5. แผนการดำเนินงาน (3 เฟส) และเกณฑ์การตรวจรับ

### เฟส 1: Security Baseline + Quick Wins (เสี่ยงต่ำสุด เห็นผลเร็ว)
- [ ] ตั้งค่า HTTP Headers (`CSP`, `COOP`, `COEP`, `Permissions-Policy`, `Referrer-Policy`) และ Self-host ทรัพยากรทั้งหมด
- [ ] ตัด `console.log` ใน Production, ทำ Data Minimization ทิ้ง `rawText`/`bannerText` หลังแยกฟิลด์ และเพิ่มปุ่มล้างข้อมูลจบกะ
- [ ] สร้าง `frameQuality.ts` (Blur/Motion/Scene-Change) + Burst Picker
- [ ] อัปเกรด `localOcr.ts` เป็น Field-Level Fusion + Normalized Early Exit + Conditional `960→1184`
- [ ] ปรับ `thaiAddress.ts` เป็น Weighted Thai Confusion Cost + Inverted Index + Localized COD Negation

### เฟส 2: Runtime Acceleration + Deep Accuracy
- [ ] เปิด WASM Multi-thread (ผ่าน `crossOriginIsolated`) + Allowlist Model Cache (Brotli) + Buffer Reuse & Zero-fill
- [ ] เพิ่ม Coarse-to-Fine `minRect`, Orientation Probe จาก `det`, 2-Pass Band Score และ Dynamic Batching ใน `label-ocr.js`
- [ ] เพิ่ม Anisotropic Unclip, Attachable Low-Conf Lines (`0.35–0.54`), Smart `pick()`, และคืนค่า `minCharConf`/`top2[]` เพื่อทำ Zip-Neighbor & S10 Repair

### เฟส 3: Synthetic Benchmark & Model Optimization
- [ ] สร้าง Synthetic Thai Label Generator (100–200 ภาพจำลองครอบคลุมทุกสภาพแสง/มุมเอียง)
- [ ] ทดสอบ INT8 Quantization ของ `ocr-det` / `ocr-rec` เทียบกับชุดทดสอบสังเคราะห์ก่อนปล่อยใช้งานจริง

### เกณฑ์ตรวจรับ Zero-Egress & Performance (Verification Checklist)
* **Zero-Egress Test:** รัน Playwright หรือเช็ก DevTools Network ตั้งแต่เปิดเว็บ → สแกน → ส่งออก ต้องมี **0 คำขอออกไปยังโดเมนภายนอก** และทำงานได้สมบูรณ์เมื่อเปิด Airplane Mode (หลังโหลดโมเดล)
* **Zero Storage Test:** ตรวจสอบ `localStorage`, `sessionStorage`, `IndexedDB`, `Cache API` ต้องไม่พบข้อมูลลูกค้าแม้แต่ฟิลด์เดียว (พบได้เฉพาะไฟล์ใน `public/ocr/*`)
* **Performance & Accuracy KPI (วัดบน Synthetic Golden Set):**
  * **Field Exact Match Rate** สูงขึ้นในทุกช่อง (ชื่อ, เบอร์โทร, ต./อ./จ., รหัสไปรษณีย์, COD, เลขพัสดุ)
  * **P50 / P95 Latency** ลดลงอย่างชัดเจนทั้งโหมดวิดีโอสดและภาพนิ่ง
  * **Auto-Scan False Accept Rate** ลดลงและไม่เกิดการรัน OCR ซ้ำบนซองเดิมที่ไม่ขยับ