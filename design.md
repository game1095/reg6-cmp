# CMP Smart Scanner — Samsung One UI Design System & Specification (v4)

เอกสารมาตรฐานการออกแบบ (Production-Ready) สำหรับโปรเจกต์ **CMP Smart Scanner** (เวอร์ชัน Offline PaddleOCR + ระบบสแกนต่อเนื่องและตรวจซองครบ 3 รอบ) อัปเกรดจากหน้าจอใช้งานจริงให้เป็นภาษาออกแบบ **Samsung One UI** ผสานโทนสีแดงโลจิสติกส์ เพื่อการใช้งานมือเดียวที่ลื่นไหล อ่านง่าย และปลอดภัยจากข้อมูลหายบนมือถือ Android

---

## 1. แนวคิดการออกแบบหลัก (One UI Philosophy & Anti-Slop Rules)

### 1.1 หลักการของ Samsung One UI สำหรับแอปทำงานจริง
1. **Canvas-Blended Header (หัวแอปโปร่งกลมกลืน):** แถบชื่อแอปด้านบนใช้พื้นหลังเดียวกับ Canvas (`#F6F6F8`) ไม่มีกรอบหรือเส้นแบ่งแข็ง เพื่อให้ **Focus Block** สีขาวด้านล่างลอยเด่นขึ้นอย่างเป็นธรรมชาติ
2. **Viewing Area vs. Interaction Area:** แบ่งโซนชัดเจน — ส่วนบนแสดงสถานะและความคืบหน้า ส่วนล่าง (โซนนิ้วโป้ง) เป็นที่อยู่ของปุ่มนำทาง, แท็บสลับโหมดหน้ากล้อง, และหน้าต่างยืนยันทั้งหมด
3. **Focus Blocks & Borderless Unselected States:** จัดกลุ่มข้อมูลในการ์ดสีขาวมุมโค้งกว้าง (`rounded-[26px]`–`rounded-[28px]`) ลดการใช้เส้นขอบซ้อนกัน โดยให้ช่องกรอกและตัวเลือกที่ยังไม่ถูกเลือกใช้พื้นสีเทาอ่อน (`#F1F3F6`) แบบ **ไร้ขอบ**
4. **Capsule Pill Controls:** ปุ่มหลัก ปุ่มรอง ชิปตัวเลือก และ Segmented Control ใช้ทรง **Pill (`rounded-full`)** ทั้งระบบ
5. **Guardrail UX & Zero-History:** ไม่เดาตำบลเอง แยกคำเตือน OCR ออกจากข้อผิดพลาด CMP บล็อกการส่งออกจนกว่าจะครบ 100% และไม่เก็บประวัติการใช้งานลง `localStorage`

### 1.2 กฎเหล็กปลอด AI Slop (Anti-Slop Rules)
* **ห้ามใช้อีโมจิ (Emoji) แทนไอคอน UI:** บังคับใช้ **Vector Icon จาก `lucide-react`** เท่านั้น
* **ห้ามใช้ Gradient ตกแต่งและแสงฟุ้ง (Neon/Glow):** ใช้สีทึบ (Solid Surface) ที่คมชัดใต้แสงไฟเคาน์เตอร์
* **ห้ามใช้ข้อความเยิ่นเย้อ:** สั้น กระชับ สั่งงานได้ทันที
* **แอนิเมชันกระชับแบบ One UI:** ใช้ `180ms–220ms` (`cubic-bezier(0.22, 1, 0.36, 1)`) ไม่หน่วงจังหวะการสแกน

---

## 2. ระบบสีโทนแดงสไตล์ One UI (Crimson One UI Palette)

ใช้สีแดงโลจิสติกส์เป็น **One UI Accent Color** โดยแยก **สีแดงแบรนด์ (Primary Action)** ออกจาก **สีข้อผิดพลาด (Error / Destructive)** ด้วยโครงสร้างและน้ำหนักสีอย่างเด็ดขาด

### 2.1 Surface, Ink & Accent Tokens (`src/index.css`)

| ชื่อ Token | ค่าสี Hex | บทบาทการใช้งาน |
| :--- | :--- | :--- |
| `--color-brand-red` | `#D31924` | **One UI Accent:** ปุ่ม Primary Pill CTA (จำกัด 1 ปุ่มทึบต่อหน้าจอ), แถบ Progress, ขอบตัวเลือกที่ Active |
| `--color-brand-red-pressed` | `#A9121B` | สถานะกดค้าง (`active:`) ของปุ่มสีแดงหลัก |
| `--color-brand-red-tint` | `#FDECEE` | พื้นหลังตัวเลือกที่ถูกเลือก (บริการ/กล่อง/น้ำหนัก), วงกลมไอคอน Step, Active Pill Highlight |
| `--color-oneui-canvas` | `#F6F6F8` | พื้นหลังหน้าจอ (`<body>`) และแถบ Header ด้านบน |
| `--color-oneui-surface` | `#FFFFFF` | พื้นผิวของ **Focus Block**, Bottom-Anchored Dialog, และ Floating Pill Bar |
| `--color-oneui-surface-alt` | `#F1F3F6` | พื้นหลัง Soft Input, ช่อง Readout 4 ช่อง, ตัวเลือกที่ยังไม่ถูกเลือก (ไร้ขอบ), ราง Segmented Pill |
| `--color-ink-primary` | `#010101` | ตัวอักษรหลัก, หัวข้อ Focus Block, ปุ่ม Active ใน Segmented Control (`#141416`) |
| `--color-ink-secondary` | `#636366` | ตัวอักษรรอง, ลาเบลช่องกรอก, ไอคอนสถานะปกติ |
| `--color-ink-muted` | `#8E8E93` | Placeholder, คำอธิบายย่อย, แถบ Progress ขั้นที่ยังไม่ถึง (`#E2E4E9`) |
| `--color-divider` | `#E6E6EA` | เส้นคั่นภายใน Focus Block (Inset Divider เว้นขอบซ้าย-ขวา `16px`) |

### 2.2 Semantic States & กฎการแยกสีแดง-Error

| สถานะ | พื้นหลัง | โครงสร้าง / ขอบ | ข้อความ / ไอคอน | กฎการแยกแยะบนจอ Android |
| :--- | :--- | :--- | :--- | :--- |
| **สำเร็จ / รองรับ COD / ตรง Master** | `#ECFDF5` | `rounded-full` หรือ `rounded-2xl` (ไร้ขอบ) | `#15803D` + `CheckCircle2` | สีเขียวสะอาดตา |
| **คำเตือน / รอเลือกพื้นที่ / ยังไม่ตรวจ** | `#FEF3C7` / `#FFFBEB` | `rounded-full` (แบดจ์) หรือ `border-l-4 border-[#F59E0B]` (กล่อง) | `#B45309` + `AlertTriangle` | โทนเหลืองอำพันชัดเจน |
| **ข้อผิดพลาด / บล็อกส่งออก (Error)** | `#FEF2F2` | **`border-l-4 border-[#B91C1C]`** | `#991B1B` + `AlertCircle` | แยกจากสีแบรนด์ด้วย **แถบขอบซ้ายหนา `4px`** + ไอคอน `AlertCircle` เสมอ |
| **ปุ่มลบ (Destructive Action)** | `#F1F3F6` หรือ `#FFFFFF` | `rounded-full` (Flat / Outlined `#FCA5A5`) | `#B91C1C` + `Trash2` | **ห้ามใช้ปุ่มทึบสีแดง** เพื่อป้องกันกดพลาด |
| **ป้าย COD** | `#141416` | `rounded-full` | `#FFFFFF` (`font-mono`) | ป้าย Pill สีเข้มตัวอักษรขาว |

---

## 3. ระบบไอคอนจริงแบบ Offline-Safe (Iconography)

* **ชุดไอคอนเดียวทั้งระบบ:** บังคับใช้ **`lucide-react`** เท่านั้น (Inline SVG ทำงาน Offline 100%)
* **สไตล์เส้น:** `strokeWidth={2}`, `strokeLinecap="round"`, `strokeLinejoin="round"`
* **ขนาดมาตรฐาน:** `16px` (แบดจ์/ชิป), `20px` (ปุ่ม/อินพุต/รายการ), `24px` (Floating Pill Bar, ชัตเตอร์, ปุ่มไฟฉาย)

| ตำแหน่ง / ฟังก์ชัน | Component ใน `lucide-react` |
| :--- | :--- |
| โลโก้แอป / สแกนซอง / ความเป็นส่วนตัว | `ScanText`, `Lock` |
| ขั้นที่ 1–6 | `User`, `Truck`, `Package`, `Banknote`, `Camera`, `Download` |
| สแกนบาร์โค้ด / วางแยกช่อง / รายการพัสดุ | `ScanBarcode`, `ClipboardPaste`, `ClipboardList` |
| สถานะ (ผ่าน / เตือน / ผิดพลาด) | `CheckCircle2`, `AlertTriangle`, `AlertCircle` |
| ควบคุมกล้อง (ถ่าย / เลือกรูป / ต่อเนื่อง / หยุด / ไฟฉาย / เสียง) | `Camera`, `ImagePlus`, `Layers`, `Square`, `Flashlight` / `FlashlightOff`, `Volume2` / `VolumeX` |
| ตั้งค่า / ขยาย / จัดการรายการ | `SlidersHorizontal`, `ChevronDown`, `Pencil`, `Trash2`, `LogOut`, `X`, `ArrowLeft`, `ArrowRight` |

---

## 4. ระบบตัวอักษร (One UI Typography)

* **Headings & UI:** `"IBM Plex Sans Thai", "Noto Sans Thai", system-ui, sans-serif`
* **ตัวเลขและรหัส (`font-mono tabular-nums`):** บังคับใช้กับเบอร์โทร, รหัสไปรษณีย์, เลขพัสดุ 13 หลัก, ยอดเงิน COD, น้ำหนัก/ขนาด, ชื่อไฟล์ `.xlsx` และตัวนับจำนวนชิ้น

| ระดับ | คลาส Tailwind | การใช้งาน |
| :--- | :--- | :--- |
| App Title | `text-[20px] font-bold tracking-tight` | ชื่อแอป `CMP Smart Scanner` บน Header |
| Focus Block Title | `text-[16px] font-bold` | หัวข้อการ์ด (`ข้อมูลผู้ส่ง`, `เลือกบริการฝากส่ง`, `น้ำหนักเริ่มต้น`) |
| Primary Body / Input | `text-[15px]` | ช่องกรอกข้อมูล, ชื่อผู้รับ, ปุ่ม Pill CTA |
| Secondary / Control | `text-[13px] font-medium` | ลาเบลช่องกรอก, ชิปบริการ/กล่อง, รายละเอียดที่อยู่ |
| Micro Badge / Readout | `text-[11px] font-semibold` | แบดจ์ `รอเลือกพื้นที่`, คำอธิบายใต้ชื่อบริการ/ขนาดกล่อง |

---

## 5. โครงสร้างเลย์เอาต์และเกราะป้องกัน Android Browser

### 5.1 Application Shell & Safe Area
* **Wrapper:** `min-h-[100dvh] flex flex-col bg-[#F6F6F8] text-[#010101]`
* **Safe Area:** รองรับ `env(safe-area-inset-top)` และ `env(safe-area-inset-bottom)` โดยเฉพาะด้านล่างต้องเว้นระยะให้ Android Gesture Navigation Bar ไม่ชนปุ่ม
* **Top Header (Canvas-Blended):** วางบนพื้น `#F6F6F8` โดยตรง ซ้ายแสดงชื่อแอป + ไอคอน `Lock` + `ไม่เก็บประวัติการใช้งาน` ขวาแสดงปุ่ม **`จบงาน`** ทรง `rounded-full bg-white shadow-xs`

### 5.2 กฎป้องกันจุดบอดของ Android Browser
1. **กัน Pull-to-Refresh ลั่นทำข้อมูลหาย:** บังคับ `overscroll-behavior-y: contain;` ที่ `html, body`
2. **จัดการคีย์บอร์ด Android:** ใส่ `interactive-widget=resizes-content` ใน `<meta name="viewport">` และซ่อน Bottom Action Bar ชั่วคราวเมื่อโฟกัสช่อง Input เพื่อไม่ให้บัง Dropdown ของ `AddressAutocomplete`
3. **รองรับ Android Back Gesture:** ผูก History API (`pushState` / `popstate`) กับ Modal และ Bottom Sheet ทุกตัว เพื่อให้การปัดขอบจอย้อนกลับปิดเฉพาะ Modal

### 5.3 กฎจุดสัมผัสและการตอบสนอง (One UI Touch Feedback)
* **Touch Target:** ปุ่มทุกปุ่มสูงขั้นต่ำ **`48px`** (`min-h-[48px]`) และปุ่มชัตเตอร์ **`52px`** (`min-h-[52px]`)
* **No Sticky Hover:** ล็อก `:hover` ให้อยู่ใน `@media (hover: hover)` เท่านั้น
* **Press Effect:** ใช้ `active:scale-[0.97]` คู่กับสีพื้นเข้มขึ้น, ใส่ `touch-action: manipulation`, ปิด `-webkit-tap-highlight-color: transparent`, และใส่ `select-none` บนปุ่ม/แท็บทั้งหมด (เปิด `select-text` เฉพาะเลขพัสดุ เบอร์โทร และชื่อไฟล์)

---

## 6. รูปทรง การยกชั้น และ Z-Index

### 6.1 Border Radius
* `rounded-[26px]`–`rounded-[28px]`: **Focus Block** (การ์ดหลัก, การ์ด Stepper), กรอบกล้อง, Bottom-Anchored Dialog, หัว Bottom Sheet
* `rounded-full`: **ปุ่ม CTA หลัก/รอง**, **Segmented Pill Control**, **Floating Pill Bar**, ชิปน้ำหนัก, แบดจ์สถานะ, ช่องค้นหาพื้นที่, Snackbar
* `rounded-[18px]`–`rounded-[20px]`: ช่อง Input แบบ Soft Filled (`bg-[#F1F3F6]`), การ์ดตัวเลือกบริการ/กล่อง, ช่อง Readout 4 ช่องของ Master Address

### 6.2 Z-Index Hierarchy
* `z-10`: Empty state ภายในกรอบกล้อง
* `z-20`: แถบสถานะสแกนต่อเนื่อง (`AutoStatus`) และปุ่มไฟฉายบนกรอบกล้อง
* `z-25`: โอเวอร์เลย์กำลังอ่าน OCR กลางกรอบกล้อง
* `z-30`: Sticky/Floating Bottom Bar, ติ๊กถูกสำเร็จ
* `z-40`: Dropdown ค้นหาพื้นที่ของ `AddressAutocomplete`
* `z-50`: `ItemEditorModal`, `SenderScannerModal`, `ExitGuardModal`, `StepOverviewSheet`, Snackbar
* `z-[70]`: `BarcodeScannerModal` (ซ้อนเหนือ `ItemEditorModal`)

> **ข้อกำหนด Portal:** Modal ทั้งหมด render ผ่าน `createPortal(..., document.body)` และมี **`ItemEditorModal` เพียง 1 ตัวที่ `App.tsx`** เสมอ

---

## 7. สเปกองค์ประกอบแต่ละขั้นตอน (Component Upgrades)

### 7.1 การ์ดความคืบหน้า 6 ขั้นตอน ([StepHeaderBar.tsx](src/components/StepHeaderBar.tsx))
* แสดงเป็น **Focus Block** (`bg-white rounded-[26px] p-4`)
* แถวบน: วงกลมไอคอนสี `#FDECEE` + ข้อความ `ขั้นตอนที่ X จาก 6 · ชื่อขั้นตอน` (บรรทัดล่างแสดงค่าปัจจุบัน) + ปุ่ม **`ดูทั้งหมด ∨`** ทรง `rounded-full bg-[#F1F3F6]`
* แถวล่าง: **Segmented Progress Bar 6 ขีด** สูง `4px` ทรง `rounded-full` ขั้นที่ผ่าน/ปัจจุบันใช้สี `#D31924` ขั้นที่ยังไม่ถึงใช้สี `#E2E4E9`
* กดที่การ์ดหรือปุ่ม `ดูทั้งหมด` เพื่อเปิด **Step Overview Bottom Sheet**

### 7.2 ขั้นที่ 1: ข้อมูลผู้ส่ง ([BatchSetupPanel.tsx](src/components/BatchSetupPanel.tsx))
* **Segmented Pill Control (`สแกนซอง | วางแยกช่อง`):** แถบเต็มความกว้าง `rounded-full bg-[#F1F3F6] p-1` ปุ่มที่เลือกเป็นพื้น `#141416` ตัวอักษรขาวทรง `rounded-full`
* **Soft Filled Inputs:** ช่องกรอกชื่อ, เบอร์โทร (`font-mono`), ที่อยู่ ใช้พื้น `#F1F3F6 rounded-[18px] px-4 min-h-[48px]` ไร้ขอบปกติ (แสดง `ring-2 ring-[#D31924]` เมื่อ Focus)
* **AddressAutocomplete:** ช่องค้นหาทรง `rounded-full bg-[#F1F3F6]` คู่กับแบดจ์ `รอเลือกพื้นที่` ทรง `rounded-full bg-[#FEF3C7] text-[#B45309]` และตาราง Readout 4 ช่องพื้น `#F1F3F6 rounded-[18px]` ไร้ขอบ

### 7.3 ขั้นที่ 2–3: เลือกบริการ & บรรจุภัณฑ์ ([BatchSetupPanel.tsx](src/components/BatchSetupPanel.tsx))
* **Borderless Unselected Tiles:** รายการบริการ (กริด 2 คอลัมน์) และขนาดกล่อง (กริด 3 คอลัมน์) ที่ *ยังไม่ถูกเลือก* ใช้พื้น `#F1F3F6 rounded-[20px]` **ไม่มีเส้นขอบ**
* **Selected State:** เปลี่ยนเป็นพื้น `#FDECEE` พร้อม `ring-[1.5px] ring-[#D31924]` ตัวอักษรหลักสี `#A9121B` และวงกลมติ๊กถูกสี `#D31924`
* **ชิปน้ำหนักด่วน (`100 / 250 / 500 / 1000 ก.`):** ทรง `rounded-full min-h-[44px]` พื้น `#F1F3F6` → เลือกแล้วเป็น `#FDECEE` ขอบ `#D31924`
* **ปุ่มค้นหาทั้งหมด (`87 บริการ` / `74 แบบ`):** แถบทรง `rounded-full bg-[#F1F3F6] min-h-[48px]` พร้อมไอคอน `Search` และ `ChevronRight`

### 7.4 ขั้นที่ 4: เก็บเงินปลายทาง COD ([BatchSetupPanel.tsx](src/components/BatchSetupPanel.tsx))
* ใช้ **Segmented Pill Control** (`ไม่มี COD | มี COD`) เต็มความกว้าง `rounded-full bg-[#F1F3F6] p-1` ตัวที่เลือกใช้พื้น `#141416` ตัวอักษรขาวพร้อมไอคอน `Check` (หรือพื้น `#D31924` เมื่อเลือก `มี COD` เพื่อเน้นย้ำ)

### 7.5 ขั้นที่ 5: หน้ากล้องสแกนผู้รับ ([CameraScanner.tsx](src/components/CameraScanner.tsx))
```
┌─────────────────────────────────────────┐
│ Focus Block: [5/6 สแกนผู้รับ]  [ดูทั้งหมด v] │
│ ████ ████ ████ ████ ████ ░░░░           │
├─────────────────────────────────────────┤
│ ┌─────────────────────────────────────┐ │
│ │ Camera Viewfinder (55–65% Height)   │ │
│ │ rounded-[26px]                      │ │
│ │ [สถานะ]         [ไฟฉาย 48px] [N ชิ้น] │ │
│ │     ┌─────────────────────────┐     │ │
│ │     │  Dual-Stroke Reticle    │     │ │
│ │     └─────────────────────────┘     │ │
│ │ [Auto-Scan Status Pill]             │ │
│ └─────────────────────────────────────┘ │
│                                         │
│ [⚙ กดถ่ายเอง · ตรวจทีละซอง       ตั้งค่า] │  <-- Status Pill (rounded-full)
│                                         │
│ (  เปิดกล้องหลัง / ถ่าย  )  ( เลือกรูป ) │  <-- Primary Action Row (52px)
│                                         │
│ ╭─────────────────────────────────────╮ │
│ │ ( กล้อง )   วางรวม   รายการ (0) | ส่งออก→│  <-- Floating Pill Bar (โซนนิ้วโป้ง)
│ ╰─────────────────────────────────────╯ │
└─────────────────────────────────────────┘
```
* **ย้ายแท็บสลับโหมดลงล่าง:** `[กล้อง | วางรวม | รายการ (N)]` เป็น **Floating Pill Bar** ในโซนนิ้วโป้ง ลดความแออัดของแถบปุ่มด้านล่างที่เคยซ้อนกัน 2 ชั้น
* **Dual-Stroke Reticle:** มุมกรอบเล็ง 4 ด้านแบบเส้นคู่ (ขาว `#FFFFFF` + ขอบเงาดำ `1.5px`) มองเห็นชัดบนซองทุกสี พร้อม **ปุ่มไฟฉาย `48×48px`** มุมขวาบนของ Viewfinder

### 7.6 Bottom Action Bar (Steps 1–4 & 6)
* ลอยเหนือขอบล่างพร้อมระยะ Safe Area สำหรับ Android Gesture Bar
* ปุ่ม **`ย้อนกลับ`**: ทรง `rounded-full min-h-[50px] bg-white text-[#010101] shadow-xs`
* ปุ่ม **`ถัดไป: ...`**: ทรง `rounded-full min-h-[50px] bg-[#D31924] text-white font-semibold` (ขยายเต็มความกว้างที่เหลือ `flex-1`)

### 7.7 หน้าต่างตรวจซอง & ป้องกันข้อมูลหาย ([ItemEditorModal.tsx](src/components/ItemEditorModal.tsx), [ExitGuardModal.tsx](src/components/ExitGuardModal.tsx))
* **`ItemEditorModal`:** One UI Bottom Sheet (`rounded-t-[26px] max-h-[92dvh]`) มี Drag Handle และ Sticky Footer ปุ่มทรง `rounded-full` (ปุ่มหลักสีแดงทึบ, ปุ่มลบแบบ Flat Destructive `bg-[#F1F3F6] text-[#B91C1C]`)
* **`ExitGuardModal`:** **One UI Bottom-Anchored Dialog** (`rounded-[26px]` ลอยชิดล่างห่างขอบ `16px`) ปุ่มยืนยันวางเรียงแนวนอนในระยะนิ้วโป้ง

---

## 8. แอนิเมชัน เสียง และประสบการณ์ตอบสนอง (Motion & Feedback)

| เอฟเฟกต์ | การกำหนดค่า | ตำแหน่งใช้งาน |
| :--- | :--- | :--- |
| `.animate-scan-beam` | เส้นสแกนสีแดง `#D31924` เลื่อน `0% → 100%` (`1.8s linear infinite`) | `BarcodeScannerModal` |
| `.animate-check-pop` | `scale(0.85) → 1` (`0.2s cubic-bezier(0.22, 1, 0.36, 1)`) | โอเวอร์เลย์ติ๊กถูกสีเขียวเมื่ออ่านซองสำเร็จ |
| เสียงแจ้งเตือน | Web Audio API Sine Wave 2 โทน (`880 Hz` 140ms + `1318.5 Hz` 220ms) | สแกนผู้ส่ง ผู้รับ หรือบาร์โค้ดสำเร็จ |
| แรงสั่นสะเทือน | `navigator.vibrate([40, 25, 65])` | อุปกรณ์ Android เมื่อสแกนสำเร็จ |
| Screen Wake Lock | `navigator.wakeLock.request('screen')` | เปิดอัตโนมัติระหว่างโหมด `สแกนต่อเนื่อง` |
| One UI Snackbar | แถบ Pill `#141416` ตัวอักษรขาว (`rounded-full bottom-24 z-50`) หายใน `3 วินาที` | แจ้งผลเพิ่มรายการ ดาวน์โหลด ส่งอีเมล และล้างข้อมูล |