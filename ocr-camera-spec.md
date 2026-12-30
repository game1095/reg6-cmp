# CMP Smart Scanner — เอกสารการทำงานระบบ OCR ภาพถ่าย, การถ่ายภาพ และวิดีโอเพื่อเพิ่มจ่าหน้า

เอกสารทางเทคนิครายละเอียดการทำงานทั้งหมดของระบบรับข้อมูลจ่าหน้า (ผู้ส่งและผู้รับ) ผ่าน **ภาพถ่าย**, **กล้องถ่ายภาพ**, และ **กล้องวิดีโอสดแบบสแกนต่อเนื่อง** ในโปรเจกต์ **CMP Smart Scanner** โดยทำงานแบบ **Offline 100%** บนอุปกรณ์ผู้ใช้ (ไม่ส่งภาพออกนอกเครื่อง ไม่ใช้ API Key และไม่เก็บประวัติข้อมูลลูกค้า)

---

## 1. ภาพรวมสถาปัตยกรรม (End-to-End Flow)

```mermaid
flowchart TD
    A["แหล่งภาพเข้า (Input Sources)"] --> A1["กล้องวิดีโอสด (Live Video Stream)<br/>กดถ่ายเอง / สแกนต่อเนื่อง"]
    A --> A2["กล้องมือถือ Native Fallback<br/>capture='environment' (HTTP)"]
    A --> A3["เลือกรูปถ่ายหลายใบ<br/>input multiple image/*"]

    A1 --> B1["captureCanvas(video, ROI)<br/>ครอปตาม object-cover จริง"]
    A2 --> B2["captureCanvas(img)<br/>ใช้ภาพสีเต็มใบ ไม่ครอป ROI"]
    A3 --> B2

    B1 --> C1["readLabel(() => canvas, who)<br/>จับสูงสุด 3 เฟรม + Consensus"]
    B2 --> C2["readLabel(canvas, who)<br/>หมุนอัตโนมัติ 0°/90°/270°/180° + 960/1184px"]

    C1 --> D["Web Worker: public/ocr/label-ocr.js<br/>ONNX Runtime WASM + PP-OCR ไทย"]
    C2 --> D

    D --> D1["1. Detection + minRect (หาบรรทัดพร้อมมุมเอียงจริง)"]
    D1 --> D2["2. Recognition (หมุนแก้เอียง H=48px + ถอดรหัส CTC)"]
    D2 --> D3["3. Layout Engine (จัดกลุ่มบล็อก แยกผู้ส่ง/ผู้รับ ตัดโฆษณา)"]

    D3 --> E["thaiParser.ts + thaiAddress.ts<br/>แยกชื่อ / เบอร์ / ที่อยู่ / Master Address / COD / เลขพัสดุ"]
    E --> F{"โหมดการทำงาน"}
    F -->|ผู้ส่ง Step 1| G1["applyParsedSender()<br/>เติมลง BatchDefaults.sender"]
    F -->|ผู้รับ Step 5| G2["createShipmentFromParsed()<br/>เพิ่มรายการบนสุดของ items (RAM)"]
    F -->|สแกนต่อเนื่อง ซองเดิมชัดขึ้น| G3["improveShipmentFromParsed()<br/>อัปเกรดข้อมูลซองเดิมอัตโนมัติ"]

    G2 --> H["แสดงผลสดบนหน้ากล้อง (CameraRecentResults)<br/>และรายการทั้งหมด (ShipmentList)"]
    G3 --> H
```

---

## 2. ระบบควบคุมกล้องและการเตรียมภาพ (Camera & Frame Capture)

### 2.1 Hook จัดการกล้องหลัง — `src/hooks/useRearCamera.ts`

ฟังก์ชันหลัก: `useRearCamera(options?: { forceRelease?: boolean })`

| คุณสมบัติ / ฟังก์ชัน | รายละเอียดการทำงาน |
| :--- | :--- |
| **ตรวจสอบความพร้อมกล้องสด** | ตรวจ `window.isSecureContext` (`isInsecureContext`) และ `navigator.mediaDevices.getUserMedia` (`liveCameraSupported`) |
| **ลำดับการเปิดกล้อง (`startCamera`)** | ลองขอสิทธิ์กล้องหลังแบบลดระดับอัตโนมัติ (Fallback Ladder):<br>1. `facingMode: { ideal: 'environment' }`, `1920×1440`<br>2. `facingMode: { ideal: 'environment' }`, `1280×960`<br>3. `video: true` (หยุดทันทีหากผู้ใช้กดปฏิเสธสิทธิ์ `NotAllowedError`) |
| **ควบคุมไฟฉาย (`toggleTorch`)** | อ่าน `videoTrack.getCapabilities().torch` หากอุปกรณ์รองรับจะเปิดปุ่มไฟฉาย และสั่งผ่าน `track.applyConstraints({ advanced: [{ torch: next }] })` |
| **คืนฮาร์ดแวร์อัตโนมัติ (`stopCamera` & `forceRelease`)** | สั่ง `track.stop()` ทุก track และเคลียร์ `video.srcObject = null` อัตโนมัติเมื่อ:<br>- เปลี่ยนแท็บออกจากหน้ากล้อง (`!isTabActive`)<br>- เปิดกล้องสแกนบาร์โค้ด (`isBarcodeOpen`)<br>- คอมโพเนนต์ถูก Unmount |
| **โหมด HTTP LAN Fallback** | เมื่อเปิดเว็บผ่าน HTTP ภายในวง LAN (`!liveCameraSupported`) เบราว์เซอร์จะบล็อก `getUserMedia` หน้าจอจึงสลับปุ่มหลักเป็น `<input type="file" accept="image/*" capture="environment">` เพื่อเรียกแอปกล้องของมือถือถ่ายภาพแล้วส่งเข้า OCR โดยตรง |

### 2.2 การจับภาพและการครอปพื้นที่เล็ง (ROI Mapping) — `src/lib/ocr/imagePreprocess.ts`

ฟังก์ชันหลัก: `captureCanvas(source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement, roi?: CropRoi): HTMLCanvasElement`

- **การแมปพิกัด `object-cover` สำหรับวิดีโอ:**
  เนื่องจาก `<video>` บนหน้าจอถูกแสดงด้วย `object-cover` พื้นที่จริงที่ผู้ใช้เห็นอาจถูกครอปด้านข้างหรือด้านบน-ล่างเทียบกับความละเอียดเซ็นเซอร์ (`videoWidth × videoHeight`) ฟังก์ชันนี้จะคำนวณ `dispAspect = clientWidth / clientHeight` เทียบกับ `videoAspect = videoWidth / videoHeight` เพื่อหากรอบพื้นที่ที่มองเห็นจริง (`visX, visY, visW, visH`) ก่อนนำค่า `roi` มาคูณ
- **ค่า `ROI` มาตรฐานที่ใช้ในระบบ:**
  - สแกนผู้รับ (`CameraScanner.tsx`): `{ x: 0.06, y: 0.10, w: 0.88, h: 0.80 }`
  - สแกนผู้ส่ง (`SenderScannerModal.tsx`): `{ x: 0.06, y: 0.12, w: 0.88, h: 0.76 }`
  - ภาพนิ่งจากการอัปโหลด / กล้องมือถือ: ไม่ส่ง `roi` (`undefined`) เพื่อให้อ่านทั้งใบ
- **คงสี RGB ต้นฉบับ:** ไม่แปลงภาพเป็นขาว-ดำหรือทำ Threshold เพื่อรักษาข้อมูลสีและขอบตัวอักษรให้โมเดล PP-OCR อ่านได้แม่นยำสูงสุด

---

## 3. เครื่องยนต์ OCR ออฟไลน์ในเครื่อง (Local PaddleOCR Engine)

### 3.1 ไฟล์โมเดลและ Web Worker — `public/ocr/`

ระบบโหลดไฟล์จากโฟลเดอร์ `public/ocr/` แบบ Lazy Load ครั้งแรกเมื่อเริ่มใช้งาน (ประมาณ ~29 MB ก่อนบีบอัด):
- `label-ocr.js` — ตัวประสานงานหลัก (OcrCore + Layout Engine + Worker Controller)
- `ocr-engine.js` — ONNX Runtime Web (WASM runtime)
- `ocr-det.js` — โมเดลตรวจจับตำแหน่งข้อความ (PP-OCR Detection)
- `ocr-rec.js` — โมเดลอ่านตัวอักษรภาษาไทย + พจนานุกรมตัวอักษร (PP-OCR Recognition)

#### ขั้นตอนการทำงานภายใน Worker (`ocrCore` ใน `public/ocr/label-ocr.js`)
1. **`init()`**: สร้าง `ort.InferenceSession` บน WASM (`numThreads: 1`, `graphOptimizationLevel: 'all'`) สำหรับทั้งโมเดล `det` และ `rec`
2. **`detect(src, side)`**:
   - ย่อภาพให้ด้านยาวสุดเท่ากับ `side` (`960` หรือ `1184` px) โดยปัดกว้าง/ยาวเป็นพหุคูณของ 32
   - แปลงเป็น Tensor แบบ BGR (`mean = [0.485, 0.456, 0.406]`, `std = [0.229, 0.224, 0.225]`)
   - หากลุ่มพิกเซลที่มีค่าความน่าจะเป็น `>= 0.3` (Connected Components) กรองพื้นที่ `< 12 px` หรือค่าเฉลี่ย `< 0.5`
   - คำนวณ **Minimum-Area Rotated Bounding Box (`minRect`)** ละเอียดระดับ `0.5°` เพื่อรู้มุมเอียงจริงของแต่ละบรรทัด แล้วขยายขอบเล็กน้อย (`unclip`)
3. **`readLine(src, box)`**:
   - สร้าง `OffscreenCanvas` สูง `48px` กว้างตามสัดส่วนข้อความ (48–1600 px) เติมพื้นเทากลาง `#808080`
   - หมุนภาพกลับตามมุม `-box.a` แล้ววาดเฉพาะบรรทัดนั้นลงบน Canvas ทำให้ซองที่ถ่ายเอียงไม่กินบรรทัดบน-ล่าง
   - รันโมเดล `rec` และถอดรหัสแบบ Greedy CTC Decoding พร้อมคำนวณค่าเฉลี่ยความมั่นใจ (`conf` 0–1)
4. **`read(src, { side, max: 40 })`**:
   - คัดกล่องที่มี `w > h * 0.8` เรียงตามพื้นที่มากสุดไม่เกิน `40` บรรทัด
   - อ่านทีละบรรทัดและเก็บเฉพาะบรรทัดที่ `conf > 0.3` คืนค่า `{ lines, w, h, ms }`

### 3.2 การจัดกลุ่มบล็อกและคัดเลือกจ่าหน้า (`Layout` ใน `public/ocr/label-ocr.js`)

1. **`fix(s)`**: แก้ช่องว่างก่อนสระ/วรรณยุกต์, แก้ `$ / B` หลัง `COD` เป็น `฿`, และซ่อมคำสามัญบนจ่าหน้าที่เพี้ยน 1–2 ตัวอักษร (เช่น `กรุงเทพมหานคร`, `อำเภอ`, `ตำบล`, `จังหวัด`, `ถนน`, `โรงเรียน`, `โรงพยาบาล`, `เทศบาล`) โดย **ไม่แก้ไขชื่อบุคคล**
2. **`blocks(scan)`**:
   - คัดบรรทัดที่ `conf >= 0.55` และยาวเกิน 1 ตัวอักษร
   - หาค่ามัธยฐานมุมเอียงของทั้งซองแล้วหมุนพิกัด `(u, v)` ให้ทุกบรรทัดเรียงแนวนอน
   - รวมคำที่อยู่แถวเดียวกัน (`|Δv| < 0.55 * min(h)`) จากซ้ายไปขวา และรวมแถวที่ชิดกันเป็นบล็อก (`gap < 2.5 * h`)
   - ให้คะแนนแต่ละบล็อก: มีรหัสไปรษณีย์ (`+3`), มีคำพื้นที่ ต./อ./จ. (`+3`), มีคำนำหน้าชื่อ (`+2`), มีบ้านเลขที่/หมู่/ถนน (`+1`), มีหลายบรรทัด (`+1`) — คัดเฉพาะบล็อกที่ได้คะแนน `>= 5`
   - บรรทัดที่มี `conf < 0.88` จะถูกเก็บไว้ในรายการ `weak` เพื่อแจ้งเตือนจุดที่อ่านไม่ชัด
3. **`pick(scan)`**:
   - คัดบล็อกที่ขึ้นต้นด้วย `ผู้ส่ง / จาก` แยกเป็น `sender`
   - บล็อกที่เหลือเรียงตามตำแหน่ง `y/h + 0.5 * x/w` (มุมล่างขวาได้คะแนนสูงสุด) เลือกตัวแรกเป็น `receiver`

### 3.3 ตรรกะการอ่านภาพนิ่งเทียบกับวิดีโอ — `src/lib/localOcr.ts`

| ฟังก์ชัน | บทบาทและรายละเอียด |
| :--- | :--- |
| **`warmUpOcr(onProgress?)`** | โหลด `public/ocr/label-ocr.js` และสั่ง `engine.ready()` เตรียม Worker + โมเดลไว้ล่วงหน้าตอนเปิดกล้อง |
| **`sliceByRole(text, who)`** | กรณีป้ายจ่าหน้าพิมพ์ผู้ส่งและผู้รับติดอยู่ในบล็อกเดียวกัน จะตัดเอาเฉพาะช่วงของ `'receiver'` หรือ `'sender'` ตามคำสำคัญ (`ผู้ส่ง/ฝากส่งโดย` vs `ผู้รับ/กรุณานำส่ง`) |
| **`toResult(scan, who)`** | เลือกบล็อกตาม `who`, รวมข้อความทั้งภาพเป็น `bannerText` (ไว้ตรวจ COD และเลขพัสดุ), เติมเบอร์โทรที่อยู่นอกบล็อกเฉพาะเมื่อทั้งภาพมีเบอร์เดียว, และคืน `LabelText { text, bannerText, confidence, weak }` |
| **`readLabel(source, who, onProgress)`** | **กรณีวิดีโอสด (`source` เป็นฟังก์ชัน `() => HTMLCanvasElement`):**<br>- อ่านสูงสุด **3 เฟรมต่อเนื่อง** ที่ขนาด `960px`<br>- หากอ่านได้ข้อความตรงกันเป๊ะ **2 เฟรม** จะหยุดและคืนค่าทันที (Early Exit)<br>- หากทั้ง 3 เฟรมต่างกันเล็กน้อย จะใช้ `consensus()` เลือกผลที่มีความคล้าย (Levenshtein similarity) กับเฟรมอื่นมากที่สุดบวกค่า `confidence`<br><br>**กรณีภาพนิ่ง (`source` เป็น `HTMLCanvasElement`):**<br>- ลองหมุนภาพตามลำดับ `0° → 90° → 270° → 180°` จนกว่าจะพบจ่าหน้า<br>- ในมุมที่เจอจะอ่านทั้ง `960px` และ `1184px` แล้วโหวตเลือกผลดีที่สุดด้วย `consensus()` |

---

## 4. ฟังก์ชันการถ่ายภาพและสแกนวิดีโอเพื่อเพิ่มจ่าหน้า

### 4.1 โหมดรับภาพในหน้ากล้องผู้รับ — `src/components/CameraScanner.tsx`

| โหมด | ฟังก์ชัน Trigger | ขั้นตอนการทำงาน |
| :--- | :--- | :--- |
| **1. กดถ่ายเองจากกล้องสด (`manual`)** | `handleOpenCamera()` → `handleCaptureAndRead()` | เปิดกล้อง + `warmUpOcr()` → กดปุ่ม **ถ่ายและอ่านซอง** → ส่ง `videoRef.current` พร้อม `ROI` เข้า `scanReceiverFromSource()` (อ่านสูงสุด 3 เฟรม) → หาก `valid === true` เรียก `onManualCaptureParsed(parsed)` + แสดงติ๊กถูก + เล่นเสียง/สั่น |
| **2. กล้องมือถือ Native (`HTTP Fallback`)** | `<input type="file" accept="image/*" capture="environment">` → `handlePhotoUpload()` | เปิดแอปกล้องมือถือถ่าย 1 ภาพ → แปลงเป็น `HTMLImageElement` ด้วย `loadImageFromFile()` → เรียก `scanReceiverFromSource(img)` (ไม่ครอป ROI + หมุนอัตโนมัติ) → ส่งเข้า `onPhotoBatchParsed([parsed])` |
| **3. เลือกรูปถ่ายหลายใบ (`multiple`)** | `<input type="file" accept="image/*" multiple>` → `handlePhotoUpload()` | หยุด Auto-Scan (ถ้าเปิดอยู่) → วนอ่านทีละรูปพร้อมรายงานความคืบหน้า (`กำลังอ่านรูป i/N`) → รวบรวมผลที่ผ่านทั้งหมดส่งเข้า `onPhotoBatchParsed(parsedBatch)` |
| **4. สแกนต่อเนื่องจากวิดีโอ (`auto`)** | `handleToggleAutoScan()` → `createAutoScanner()` | เปิดกล้อง + `warmUpOcr()` + ขอ **Screen Wake Lock** กันจอดับ → เริ่มลูปอ่านเฟรมอัตโนมัติทุก `2 / 3 / 5` วินาที ผ่าน `src/lib/autoScan.ts` |

### 4.2 ระบบสแกนต่อเนื่องจากวิดีโอ — `src/lib/autoScan.ts`

ฟังก์ชันหลัก: `createAutoScanner(opt: AutoScanOptions)`

#### 1) เงื่อนไขการคัดกรองและกันซ้ำ
- **`goodEnough(p)`**: ยอมรับซองอัตโนมัติเมื่ออ่านได้ครบอย่างน้อย:
  - ชื่อผู้รับหลังตัดคำนำหน้า/วรรณยุกต์ยาว `>= 3` ตัวอักษร
  - ที่อยู่ยาว `>= 2` ตัวอักษร
  - มี `receiver_province_city` และ `receiver_postalcode`
  - *(ตำบลหรือเบอร์โทรยังขาดได้ เพื่อให้ผู้ใช้เติมทีหลัง)*
- **`sameEnvelope(a, b, near)`**:
  - ถ้าทั้งคู่มีเลขพัสดุ S10 ที่ผ่านสูตรตรวจหลักตรวจสอบ (`validTracking` น้ำหนัก `[8, 6, 4, 2, 3, 5, 9, 7]`) ให้เทียบเลขพัสดุตรง ๆ
  - ถ้ารหัสไปรษณีย์ต่างกัน → ถือว่า **คนละซอง** ทันที
  - เทียบความคล้าย Levenshtein ของชื่อและที่อยู่ (เกณฑ์ `>= 0.50` เมื่อเทียบกับซองที่เพิ่งเก็บ `near = true` และ `>= 0.75` เมื่อเทียบกับซองเก่าในลิสต์)
- **`score(p)` สำหรับอัปเกรดซองเดิม (`onImprove`)**:
  - คำนวณคะแนน: มีตำบล (`+3`) + เบอร์โทรถูกเกณฑ์ (`+2`) + เลขพัสดุถูก check digit (`+1`)
  - หากซองเดิมยังอยู่หน้ากล้อง, ผู้ใช้ยังไม่ได้เข้าไปแก้ไข (`untouched`), และรอบใหม่ได้คะแนนสูงกว่า → เรียก `onImprove(id, better)` อัปเดตซองเดิมโดยไม่สร้างซองซ้ำ

#### 2) State Machine สถานะหน้าจอ (`AutoStatus`)

| สถานะ | ความหมาย | พฤติกรรมบนหน้าจอ (`CameraScanner.tsx`) |
| :--- | :--- | :--- |
| `waiting` | พักการทำงานชั่วคราว (เปิด Modal / ตั้งค่า) | หยุด timer และยกเลิกผลที่กำลังอ่านค้างอยู่ |
| `reading` | กำลังจับภาพและรัน OCR | ขึ้นวงหมุนสีแดง `"กำลังอ่าน ถือซองนิ่งๆ"` |
| `empty` | ไม่พบข้อความจ่าหน้าในกรอบ | `"วางซองในกรอบได้เลย"` (รีเซ็ตตัวนับ `misses`) |
| `unclear` | เจอข้อความแต่ไม่ผ่าน `goodEnough()` | `"ยังอ่านไม่ชัด ขยับซองให้เต็มกรอบ"` (หากพลาดติดกัน `>= 3` รอบ แนะนำเปิดไฟฉาย) |
| `added` | เก็บซองใหม่สำเร็จ | แถบสีเขียว + เสียง/สั่น + ติ๊กถูก `"เก็บแล้ว ซองที่ N เปลี่ยนซองได้เลย"` |
| `improved` | ซองเดิมอ่านได้ครบกว่าเดิม | อัปเดตข้อมูลเข้าซองล่าสุด `"อ่านได้ครบขึ้น เปลี่ยนซองได้เลย"` |
| `duplicate` | ซ้ำกับซองที่มีอยู่แล้ว | แถบสีเหลือง `"ซองนี้เก็บแล้ว เปลี่ยนซองถัดไป"` พร้อมปุ่ม **`เพิ่มอีกชิ้น`** (`scanner.addAnyway()`) |
| `error` | เกิดข้อผิดพลาดขณะอ่าน | `"อ่านไม่สำเร็จ กำลังลองใหม่"` |

#### 3) การควบคุมจังหวะเวลาและความปลอดภัย
- **ชดเชยเวลาประมวลผล:** คำนวณเวลานับถอยหลังรอบถัดไปเป็น `Math.max(300, seconds * 1000 - elapsedMs)`
- **หยุดเมื่อพับหน้าจอ:** ถ้า `document.hidden === true` จะไม่รัน OCR และรอเช็กใหม่ทุก `1000ms`
- **ป้องกัน Race Condition (`run` token):** ทุกครั้งที่เรียก `pause()` หรือ `stop()` จะเพิ่มค่า `run++` หากมี OCR รอบเก่าที่เพิ่งคืนผลกลับมาจะถูกทิ้งทันที
- **จังหวะ Resume:** เมื่อปิด Modal หรือปิดสแกนบาร์โค้ด จะเรียก `resume()` โดยหน่วงเวลาเต็ม `seconds * 1000` ms เพื่อให้ผู้ใช้มีเวลาเปลี่ยนซองก่อนอ่านรอบถัดไป

### 4.3 การสแกนข้อมูลผู้ส่ง (Step 1) — `src/components/SenderScannerModal.tsx`

- เปิดกล้องอัตโนมัติใน `useEffect` พร้อมโหลด `warmUpOcr()` และล็อกกรอบ `SENDER_ROI = { x: 0.06, y: 0.12, w: 0.88, h: 0.76 }`
- รองรับทั้ง 3 ทาง: ถ่ายจากกล้องสด (`handleCapture`), ถ่ายด้วยกล้องมือถือ Native (เมื่อกล้องสดไม่พร้อม), และเลือกรูปจากเครื่อง (`handleUploadPhoto`)
- ส่งภาพเข้า `scanSenderFromSource(source, roi)` → หากพบข้อมูล (`hasData === true`) เล่นเสียง/สั่น + แสดงติ๊กถูก `550ms` → ปิดกล้องและส่งผล `ParsedSenderFields` กลับไปยัง `BatchSetupPanel.tsx` เพื่อเติมลงช่องผู้ส่งและซิงก์เบอร์ Wallet@Post

---

## 5. Pipeline การแยกข้อมูลจ่าหน้าลงช่อง CMP

### 5.1 ตัวเชื่อม Pipeline — `src/lib/ocr/scanPipeline.ts`

1. **`scanReceiverFromSource(source, roi?, onProgress?)`**:
   - เตรียมอินพุต (`() => captureCanvas(source, roi)` สำหรับวิดีโอ หรือ `captureCanvas(source, roi)` สำหรับภาพนิ่ง)
   - เรียก `readLabel(input, 'receiver', onProgress)`
   - ตัดขอบเขตด้วย `sliceByRole(label.text, 'receiver')`
   - เรียก `parseThaiLabelText(roleText, label.bannerText, label.weak)`
   - คืน `{ parsed, valid, confidence }` โดย `valid = true` เมื่อมีชื่อ หรือเบอร์ หรือที่อยู่ หรือรหัสไปรษณีย์ หรือรายชื่อตำบลให้เลือก
2. **`scanSenderFromSource(source, roi?, onProgress?)`**:
   - เรียก `readLabel(input, 'sender', onProgress)` → `sliceByRole(label.text, 'sender')` → `parseSenderBlock(roleText, label.weak)`
   - คืน `{ parsed, hasData }`
3. **`playScanSuccessFeedback()`**:
   - สั่นบนมือถือ (`navigator.vibrate([40, 25, 65])`)
   - เล่นเสียงแจ้งเตือน Sine Wave 2 โทนผ่าน Web Audio API (`880 Hz` 140ms + `1318.5 Hz` 220ms)

### 5.2 การแยกชื่อ ที่อยู่ เบอร์โทร Master Address, COD และเลขพัสดุ

ไฟล์หลัก: `src/lib/thaiParser.ts`, `src/lib/thaiAddress.ts`, `src/lib/parser/fieldExtractors.ts`

1. **ทำความสะอาดและซ่อมข้อความ OCR (`clean()` & `repair()` ใน `thaiAddress.ts`):**
   - แปลงเลขไทย `๐-๙` → เลขอารบิก, แก้สระอำแยก (`ํา` → `ำ`), แปลงชื่อย่อจังหวัด (`กทม.` → `กรุงเทพมหานคร`, `อยุธยา` → `พระนครศรีอยุธยา`, `โคราช` → `นครราชสีมา`)
   - ซ่อมคำย่อที่ OCR มักเพี้ยน เช่น `ค.`/`ด.` → `ต.`, `a.`/`o.` → `อ.`, `8.`/`๘.` หน้าจังหวัด → `จ.`, `ตเขากะลา` → `ต.เขากะลา`, และรวมชื่ออำเภอ/ตำบลที่ถูกเว้นวรรคขาดออกจากกัน
2. **การแยกเบอร์โทร (`phones()` & `ANYTEL`):**
   - ตรวจรูปแบบเบอร์ไทยถูกเกณฑ์ CMP: มือถือ 10 หลัก (`06/08/09`) หรือเบอร์บ้าน 9 หลัก (`02–05, 07`)
   - หากเจอเบอร์ที่ไม่ตรงเกณฑ์ (เช่น `017-872-2664`) ยังดึงออกมาใส่ช่องเบอร์โทร (ไม่ให้หลุดปนในที่อยู่) พร้อมเพิ่มคำเตือนให้ตรวจเทียบกับซอง
3. **การจับคู่ Master Address (`resolve()` → `byZip()` / `byName()`):**
   - **ยึดรหัสไปรษณีย์เป็นหลัก (`byZip`):** จำกัดขอบเขตเหลือเฉพาะตำบล/อำเภอในรหัส 5 หลักนั้น แล้วเทียบชื่ออำเภอและตำบล (ยอมให้สระ/วรรณยุกต์ตกหล่นได้ผ่าน `bone()` และ Levenshtein similarity `>= 0.5`)
   - **กฎเหล็กไม่เดาตำบลเอง:** หากบนซองไม่เขียนตำบลและรหัสนั้นมีหลายตำบล ระบบจะตั้ง `subdistrict = ''`, `confidence = 'missing'` และส่งรายชื่อทั้งหมดในรหัสนั้นกลับมาใน `candidates` ให้ผู้ใช้กดเลือก 1 แตะ
   - กรณีชื่อตำบล/อำเภอ/จังหวัดตรงครบทั้ง 3 อย่างแต่ขัดกับเลขรหัสไปรษณีย์ จะยึดชื่อพื้นที่จริง (แก้รหัสไปรษณีย์ที่ OCR อ่านผิด)
4. **การแยกชื่อผู้รับและที่อยู่ (`person()` & `stripRegion()`):**
   - ตัดคำนำหน้าป้าย (`ผู้รับ:`, `กรุณาส่ง:`, `เรียน`) และหาจุดเริ่มต้นของที่อยู่ (`บ้านเลขที่`, `หมู่`, `ซอย`, `ถนน`, `อาคาร`, ตัวเลขบ้านเลขที่) เพื่อแบ่งเป็น `name` และ `address`
   - ลบชื่อตำบล/อำเภอ/จังหวัด/รหัสไปรษณีย์ที่จับคู่ได้แล้วออกจากท้าย `address` เพื่อไม่ให้ข้อมูลซ้ำซ้อน
5. **การตรวจ COD และเลขพัสดุ (`detectCod()` & `extractTrackingNumber()` ใน `fieldExtractors.ts`):**
   - ตรวจจาก `bannerText` (ข้อความทั้งภาพรวมถึงแถบสีเข้ม)
   - รองรับ `COD ฿1,500`, `COD B1,500`, `เก็บเงินปลายทาง 500`, และตัดออกทันทีเมื่อพบ `ไม่เก็บเงินค่าสินค้า / NO COD / NON-COD`
   - ดึงเลขพัสดุไปรษณีย์ไทย 13 หลัก (เช่น `EF026787749TH`) พร้อมซ่อมตัวอักษรคล้ายเลข (`O→0`, `I/L→1`, `S→5`, `Z→2`, `B→8`)

---

## 6. การสร้างรายการจ่าหน้าและการจัดการสถานะในแอป

ไฟล์หลัก: `src/lib/shipmentFactory.ts`, `src/lib/reviewState.ts`, `src/App.tsx`

| ฟังก์ชัน | ไฟล์ | รายละเอียดการทำงาน |
| :--- | :--- | :--- |
| **`createShipmentFromParsed(parsed, defaults, source)`** | `shipmentFactory.ts` | สร้างอ็อบเจกต์ `ShipmentItem` ใหม่โดยผสานข้อมูลผู้รับที่สแกนได้เข้ากับค่าเริ่มต้นจากขั้น 1–4 (ผู้ส่ง, บริการหลัก, กล่อง, น้ำหนัก, ค่าเริ่มต้น COD + เติมรหัสบริการเสริม COD อัตโนมัติ) โดยรายการจากกล้อง/รูปจะตั้ง `reviewed: false` |
| **`improveShipmentFromParsed(existing, better, defaults)`** | `shipmentFactory.ts` | อัปเกรดซองเดิมที่ยังไม่ได้ตรวจด้วยผลอ่านรอบใหม่ที่สมบูรณ์กว่า โดยไม่ลบค่าเดิมที่มีอยู่แล้ว |
| **`syncSenderAndCodToItems(items, defaults, opts)`** | `shipmentFactory.ts` | ซิงก์ข้อมูลผู้ส่ง, เบอร์ Wallet@Post, และค่าบริการ/กล่อง/น้ำหนักล่าสุดลงทุกรายการเมื่อมีการย้อนกลับไปแก้ขั้น 1–4 |
| **`handleManualCaptureParsed` / `handlePhotoBatchParsed` / `handleAutoAddItem`** | `App.tsx` | เพิ่มรายการใหม่ไว้ **บนสุดของอาเรย์ (`[created, ...prev]`)** ทำให้แสดงลำดับล่าสุดก่อนเสมอ (`#N → #1`), ตั้ง `isExported = false`, และตามค่าเริ่มต้น `reviewMode = 'batch'` จะ **ไม่เด้ง Modal ขัดจังหวะ** แต่แสดงผลสดทันทีใน `CameraRecentResults` และ `ShipmentList` |
| **`settleWarnings(prev, next, who)`** | `reviewState.ts` | เมื่อผู้ใช้แก้ไขเบอร์โทรหรือพื้นที่ในหน้าแก้ไข จะล้างเฉพาะคำเตือนของส่วนที่แก้แล้วโดยอัตโนมัติ |
| **`confirmReviewed(item)`** | `reviewState.ts` | เมื่อผู้ใช้กดยืนยัน/บันทึกใน `ItemEditorModal` จะตั้ง `reviewed: true` และล้าง `warnings` + `weakLines` ทั้งหมดของซองนั้น |

---

## 7. สรุปจุดสำคัญและข้อจำกัดปัจจุบัน

1. **ความเป็นส่วนตัวและออฟไลน์ 100%:** ภาพจากกล้องและไฟล์รูปทั้งหมดถูกประมวลผลใน RAM และ Web Worker บนเบราว์เซอร์เท่านั้น ไม่มีการอัปโหลดภาพหรือเก็บประวัติลง `localStorage`
2. **การเชื่อมต่อกล้องบนมือถือ:** กล้องสด (`getUserMedia`) ต้องเปิดผ่าน `HTTPS` หรือ `localhost` (รันด้วย `npm run dev:https` หากทดสอบผ่าน IP ในวง LAN) หากเปิดผ่าน HTTP ระบบจะสลับไปใช้กล้องมือถือ Native อัตโนมัติ
3. **การรองรับไฟล์วิดีโอที่บันทึกไว้ล่วงหน้า (`.mp4` / `.webm`):** ปัจจุบันระบบรองรับ **Live Video Stream จากกล้อง** และ **ไฟล์ภาพนิ่งหลายใบ** ยังไม่มีตัวนำเข้าไฟล์คลิปวิดีโอ (หากต้องการเพิ่มในอนาคต สามารถใช้ `<video>` + seek ทีละ 1–2 วินาทีแล้วส่งเฟรมเข้า `scanReceiverFromSource()` ร่วมกับตัวกันซ้ำ `sameEnvelope()` ใน `autoScan.ts` ได้ทันที)

