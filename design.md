# CMP Smart Scanner — Samsung One UI 9 Design System & Specification (v5)

เอกสารมาตรฐานการออกแบบ (Production-Ready) สำหรับโปรเจกต์ **CMP Smart Scanner** (เวอร์ชัน Offline PaddleOCR + ระบบสแกนต่อเนื่องและตรวจซองครบ 3 รอบ) อัปเกรดสู่ภาษาออกแบบ **Samsung One UI 9** รองรับทั้ง **Light Mode** และ **Dark Mode** เต็มรูปแบบ ผสานโทนสีแดงโลจิสติกส์ เพื่อการใช้งานมือเดียวที่ลื่นไหล อ่านง่ายทั้งใต้แสงไฟเคาน์เตอร์และในที่แสงน้อย และปลอดภัยจากข้อมูลหายบนมือถือ Android

---

## 1. แนวคิดการออกแบบหลัก (One UI 9 Philosophy & Anti-Slop Rules)

### 1.1 หลักการของ Samsung One UI 9 สำหรับแอปทำงานจริง
1. **Canvas-Blended Header (หัวแอปโปร่งกลมกลืน):** แถบชื่อแอปด้านบนใช้พื้นหลังเดียวกับ Canvas (`var(--color-oneui-canvas)`) ไม่มีกรอบหรือเส้นแบ่งแข็ง เพื่อให้ **Focus Block** ด้านล่างลอยเด่นขึ้นอย่างเป็นธรรมชาติทั้งสองโหมด
2. **Viewing Area vs. Interaction Area:** แบ่งโซนชัดเจน — ส่วนบนแสดงสถานะและความคืบหน้า ส่วนล่าง (โซนนิ้วโป้ง) เป็นที่อยู่ของปุ่มนำทาง, แท็บสลับโหมดหน้ากล้อง, และหน้าต่างยืนยันทั้งหมด
3. **Focus Blocks & Borderless Unselected States:** จัดกลุ่มข้อมูลในการ์ดมุมโค้งกว้าง (`rounded-[26px]`–`rounded-[28px]`) ลดการใช้เส้นขอบซ้อนกัน โดยให้ช่องกรอกและตัวเลือกที่ยังไม่ถูกเลือกใช้พื้นสีรอง (`var(--color-oneui-surface-alt)`) แบบ **ไร้ขอบ**
4. **Capsule Pill Controls:** ปุ่มหลัก ปุ่มรอง ปุ่มสลับธีม ชิปตัวเลือก และ Segmented Control ใช้ทรง **Pill (`rounded-full`)** ทั้งระบบ
5. **Guardrail UX & Zero-History:** ไม่เดาตำบลเอง แยกคำเตือน OCR ออกจากข้อผิดพลาด CMP บล็อกการส่งออกจนกว่าจะครบ 100% และไม่เก็บประวัติการใช้งานลง `localStorage`

### 1.2 หลักการออกแบบ Dark Mode ตามมาตรฐาน Samsung One UI 9 (Strict Spec)
1. **True AMOLED Black Canvas (`#010101`):** พื้นหลังหลัก (`<body>`) และแถบ Header ใช้สีดำระดับ AMOLED เพื่อให้จอ OLED ปิดพิกเซลประหยัดพลังงาน ลดแสงสะท้อนเข้าหน้ากล้อง และขับให้ Focus Block ชัดเจน
2. **Tonal Surface Elevation (ยกระดับด้วยความสว่างแทนเงา):** ใน Dark Mode ห้ามใช้ Drop Shadow หนักเพื่อแยกชั้น ให้ใช้ลำดับความสว่าง 4 ระดับอย่างเคร่งครัด:
   * **Level 0 — Canvas:** `#010101` (พื้นหลังหน้าจอ & Header)
   * **Level 1 — Focus Block:** `#17171A` (การ์ดข้อมูลหลัก & Stepper)
   * **Level 2 — Elevated Floating / Sheet:** `#222227` (Floating Pill Bar, Bottom Sheet, Bottom Dialog, Dropdown)
   * **Level 3 — Soft Control / Input:** `#25252A` (ช่องกรอก, ตัวเลือกที่ยังไม่เลือก, ราง Segmented Control)
3. **Subtle Rim Hairline (เส้นขอบแสงบางเฉียบ):** องค์ประกอบที่ลอยเหนือพื้นหลังใน Dark Mode (Floating Pill Bar, Bottom Sheet, Dialog, Dropdown, Viewfinder) ใช้เส้นขอบ `1px solid rgba(255, 255, 255, 0.08)` เพื่อให้ขอบเขตชัดเจนโดยไม่ดูแข็งกระด้าง
4. **Luminance-Adapted Accent (ปรับค่าความสว่างสีแบรนด์):** แยกสีแดงแบรนด์ใน Dark Mode เป็นสีที่โปร่งสว่างขึ้น (`#FF4D58` สำหรับไอคอน/ขอบ/ข้อความ และ `#E02430` สำหรับปุ่มทึบ) เพื่อผ่านมาตรฐาน Contrast (WCAG AA ≥ 4.5:1) และลดอาการสีแดงจมหรือฟุ้งบนพื้นดำ
5. **Anti-Halation Ink Hierarchy:** หลีกเลี่ยงการใช้สีขาวบริสุทธิ์ `#FFFFFF` บนพื้นดำสำหรับเนื้อหาทั่วไป โดยใช้สีขาวนวล `#F5F5F7` เป็นหมึกหลักเพื่อลดอาการตัวอักษรพร่า (Halation) และความล้าสายตาเมื่อสแกนงานต่อเนื่อง
6. **Edge-to-Edge System Bar Sync:** ปรับ `color-scheme` และ `<meta name="theme-color">` แบบไดนามิกให้แถบ Status Bar และ Android Gesture Navigation Bar กลืนเป็นสีเดียวกับ Canvas ทั้งสองโหมด

### 1.3 กฎเหล็กปลอด AI Slop (Anti-Slop Rules)
* **ห้ามใช้อีโมจิ (Emoji) แทนไอคอน UI:** บังคับใช้ **Vector Icon จาก `lucide-react`** เท่านั้น
* **ห้ามใช้ Gradient ตกแต่งและแสงฟุ้ง (Neon/Glow):** ห้ามใส่ `box-shadow` เรืองแสงสีแดง (Neon Red Glow) ใน Dark Mode ใช้พื้นผิวสีทึบ (Solid Surface) หรือ Frosted Surface ระดับสูงที่คมชัดเท่านั้น
* **ห้ามหลงเหลือพื้นผิวสีขาวล้วนใน Dark Mode:** ห้าม hardcode `bg-white` หรือ `text-black` ทุกคอมโพเนนต์ต้องอ้างอิง Semantic Token
* **ห้ามใช้ข้อความเยิ่นเย้อ:** สั้น กระชับ สั่งงานได้ทันที
* **แอนิเมชันกระชับแบบ One UI:** ใช้ `180ms–220ms` (`cubic-bezier(0.22, 1, 0.36, 1)`) ไม่หน่วงจังหวะการสแกน

---

## 2. ระบบสลับธีมและสีโทนแดง One UI 9 (Theme Engine & Crimson Palette)

### 2.1 กลไกการเปิด/ปิด Light Mode และ Dark Mode
* **โหมดเริ่มต้น (Default):** ตรวจจับอัตโนมัติจากระบบปฏิบัติการผ่าน `window.matchMedia('(prefers-color-scheme: dark)')`
* **การควบคุม (Manual Toggle):** ปุ่มไอคอนทรงกลม **`48×48px`** (`rounded-full`) บน Top Header ด้านขวา (วางซ้ายมือของปุ่ม `จบงาน`)
  * ขณะอยู่ใน **Light Mode:** แสดงไอคอน `Moon` (`aria-label="เปิดโหมดมืด"`)
  * ขณะอยู่ใน **Dark Mode:** แสดงไอคอน `Sun` (`aria-label="เปิดโหมดสว่าง"`)
* **สถาปัตยกรรม State & กฎ Zero-History:**
  * สลับโหมดผ่าน Attribute `data-theme="light" | "dark"` บน `<html>` (`document.documentElement`)
  * **ไม่ใช้ `localStorage`:** เพื่อรักษาความเคร่งครัดของนโยบาย Zero-History ให้เก็บสถานะการสลับโหมดไว้เฉพาะใน **In-Memory React State** ระหว่างเซสชัน (หากผู้ใช้รีเฟรชจะกลับไปอิงค่าของระบบ Android โดยอัตโนมัติ)
  * **ป้องกันหน้าจอกะพริบ (Anti-FOUC):** ใส่ Inline Script ขนาดเล็กใน `<head>` ของ `index.html` เพื่อตั้งค่า `data-theme` และ `<meta name="theme-color">` ตาม `prefers-color-scheme` ก่อน React mount
  * **การเปลี่ยนผ่าน (Transition):** กำหนด `transition: background-color 200ms cubic-bezier(0.22, 1, 0.36, 1), color 200ms ease, border-color 200ms ease;` เฉพาะองค์ประกอบหลัก (หลีกเลี่ยง `transition-all` เพื่อป้องกันเฟรมตกบนมือถือ Android)

### 2.2 Surface, Ink & Accent Tokens (`src/index.css`)

| ชื่อ Token | Light Mode (One UI) | Dark Mode (One UI 9) | บทบาทการใช้งาน |
| :--- | :--- | :--- | :--- |
| `--color-brand-red` | `#D31924` | `#FF4D58` | **One UI Accent:** ไอคอน Active, แถบ Progress, ขอบตัวเลือกที่ Active, Focus Ring |
| `--color-brand-red-solid` | `#D31924` | `#E02430` | พื้นหลังปุ่ม **Primary Pill CTA** (จำกัด 1 ปุ่มทึบต่อหน้าจอ, คู่กับตัวอักษร `#FFFFFF`) |
| `--color-brand-red-pressed` | `#A9121B` | `#C21824` | สถานะกดค้าง (`active:`) ของปุ่มสีแดงหลัก |
| `--color-brand-red-tint` | `#FDECEE` | `#331518` | พื้นหลังตัวเลือกที่ถูกเลือก (บริการ/กล่อง/น้ำหนัก), วงกลมไอคอน Step |
| `--color-brand-red-on-tint` | `#A9121B` | `#FF858D` | สีตัวอักษรหลักบนพื้นหลัง `--color-brand-red-tint` |
| `--color-oneui-canvas` | `#F6F6F8` | `#010101` | พื้นหลังหน้าจอ (`<body>`), แถบ Header และ `<meta name="theme-color">` |
| `--color-oneui-surface` | `#FFFFFF` | `#17171A` | พื้นผิวของ **Focus Block** และการ์ดหลัก (Level 1) |
| `--color-oneui-surface-elevated` | `#FFFFFF` | `#222227` | พื้นผิว **Floating Pill Bar**, Bottom Sheet, Bottom-Anchored Dialog, Dropdown (Level 2) |
| `--color-oneui-surface-alt` | `#F1F3F6` | `#25252A` | พื้นหลัง Soft Input, ช่อง Readout 4 ช่อง, ตัวเลือกที่ยังไม่ถูกเลือก (ไร้ขอบ), ราง Segmented Pill (Level 3) |
| `--color-oneui-rim` | `transparent` | `rgba(255, 255, 255, 0.08)` | เส้นขอบแสงบาง `1px` สำหรับองค์ประกอบลอยตัว, Modal และกรอบ Viewfinder ใน Dark Mode |
| `--color-ink-primary` | `#010101` | `#F5F5F7` | ตัวอักษรหลัก, หัวข้อ Focus Block |
| `--color-ink-secondary` | `#636366` | `#A1A1AA` | ตัวอักษรรอง, ลาเบลช่องกรอก, ไอคอนสถานะปกติ |
| `--color-ink-muted` | `#8E8E93` | `#7E7E87` | Placeholder, คำอธิบายย่อย |
| `--color-segment-active-bg` | `#141416` | `#F2F2F7` | พื้นหลังปุ่มที่ถูกเลือกใน Segmented Pill Control |
| `--color-segment-active-ink` | `#FFFFFF` | `#010101` | ตัวอักษร/ไอคอนบนปุ่ม Active ของ Segmented Pill Control |
| `--color-progress-track` | `#E2E4E9` | `#2E2E35` | แถบ Progress ขั้นที่ยังไม่ถึง |
| `--color-divider` | `#E6E6EA` | `#2C2C32` | เส้นคั่นภายใน Focus Block (Inset Divider เว้นขอบซ้าย-ขวา `16px`) |
| `--color-scrim` | `rgba(0, 0, 0, 0.45)` | `rgba(0, 0, 0, 0.72)` | ฉากหลังโปร่งแสงของ Modal และ Bottom Sheet |
| `--color-snackbar-bg` | `#141416` | `#2E2E35` | พื้นหลัง One UI Snackbar (ใน Dark Mode มีขอบ `--color-oneui-rim`) |
| `--color-snackbar-ink` | `#FFFFFF` | `#F5F5F7` | ข้อความใน One UI Snackbar |

### 2.3 Semantic States & กฎการแยกสีแดง-Error (Light & Dark)

| สถานะ | Light Mode (พื้น / ข้อความ-ไอคอน) | Dark Mode One UI 9 (พื้น / ข้อความ-ไอคอน) | โครงสร้าง / ขอบ & กฎการแยกแยะ |
| :--- | :--- | :--- | :--- |
| **สำเร็จ / รองรับ COD / ตรง Master** | `#ECFDF5` / `#15803D` | `#0F291E` / `#4ADE80` | `rounded-full` หรือ `rounded-2xl` (ไร้ขอบ) + `CheckCircle2` |
| **คำเตือน / รอเลือกพื้นที่ / ยังไม่ตรวจ** | `#FEF3C7` (`#FFFBEB`) / `#B45309` | `#2E220B` / `#FBBF24` | แบดจ์ `rounded-full` หรือกล่อง `border-l-4 border-[#F59E0B]` + `AlertTriangle` |
| **ข้อผิดพลาด / บล็อกส่งออก (Error)** | `#FEF2F2` / `#991B1B` (ขอบ `#B91C1C`) | `#311316` / `#FCA5A5` (ขอบ `#EF4444`) | แยกจากสีแบรนด์ด้วย **แถบขอบซ้ายหนา `4px` (`border-l-4`)** + `AlertCircle` เสมอ |
| **ปุ่มลบ (Destructive Action)** | `#F1F3F6` หรือ `#FFFFFF` / `#B91C1C` (ขอบ `#FCA5A5`) | `#25252A` หรือ `#17171A` / `#F87171` (ขอบ `#7F1D1D`) | `rounded-full` (Flat / Outlined) + `Trash2` — **ห้ามใช้ปุ่มทึบสีแดง** เพื่อป้องกันกดพลาด |
| **ป้าย COD** | `#141416` / `#FFFFFF` | `#F2F2F7` / `#010101` | ป้าย Pill ความต่างสีสูง (`font-mono`) มองเห็นได้ทันทีทั้งสองโหมด |

### 2.4 โครงสร้างโทเค็นใน `src/index.css`

```css
:root {
  color-scheme: light;
  --color-brand-red: #D31924;
  --color-brand-red-solid: #D31924;
  --color-brand-red-pressed: #A9121B;
  --color-brand-red-tint: #FDECEE;
  --color-brand-red-on-tint: #A9121B;

  --color-oneui-canvas: #F6F6F8;
  --color-oneui-surface: #FFFFFF;
  --color-oneui-surface-elevated: #FFFFFF;
  --color-oneui-surface-alt: #F1F3F6;
  --color-oneui-rim: transparent;

  --color-ink-primary: #010101;
  --color-ink-secondary: #636366;
  --color-ink-muted: #8E8E93;
  --color-segment-active-bg: #141416;
  --color-segment-active-ink: #FFFFFF;
  --color-progress-track: #E2E4E9;
  --color-divider: #E6E6EA;
  --color-scrim: rgba(0, 0, 0, 0.45);
  --color-snackbar-bg: #141416;
  --color-snackbar-ink: #FFFFFF;

  --color-success-bg: #ECFDF5;
  --color-success-ink: #15803D;
  --color-warning-bg: #FEF3C7;
  --color-warning-surface: #FFFBEB;
  --color-warning-ink: #B45309;
  --color-warning-border: #F59E0B;
  --color-error-bg: #FEF2F2;
  --color-error-ink: #991B1B;
  --color-error-border: #B91C1C;
  --color-destructive-ink: #B91C1C;
  --color-destructive-border: #FCA5A5;
}

[data-theme="dark"] {
  color-scheme: dark;
  --color-brand-red: #FF4D58;
  --color-brand-red-solid: #E02430;
  --color-brand-red-pressed: #C21824;
  --color-brand-red-tint: #331518;
  --color-brand-red-on-tint: #FF858D;

  --color-oneui-canvas: #010101;
  --color-oneui-surface: #17171A;
  --color-oneui-surface-elevated: #222227;
  --color-oneui-surface-alt: #25252A;
  --color-oneui-rim: rgba(255, 255, 255, 0.08);

  --color-ink-primary: #F5F5F7;
  --color-ink-secondary: #A1A1AA;
  --color-ink-muted: #7E7E87;
  --color-segment-active-bg: #F2F2F7;
  --color-segment-active-ink: #010101;
  --color-progress-track: #2E2E35;
  --color-divider: #2C2C32;
  --color-scrim: rgba(0, 0, 0, 0.72);
  --color-snackbar-bg: #2E2E35;
  --color-snackbar-ink: #F5F5F7;

  --color-success-bg: #0F291E;
  --color-success-ink: #4ADE80;
  --color-warning-bg: #2E220B;
  --color-warning-surface: #261C0A;
  --color-warning-ink: #FBBF24;
  --color-warning-border: #F59E0B;
  --color-error-bg: #311316;
  --color-error-ink: #FCA5A5;
  --color-error-border: #EF4444;
  --color-destructive-ink: #F87171;
  --color-destructive-border: #7F1D1D;
}

html, body {
  overscroll-behavior-y: contain;
  background-color: var(--color-oneui-canvas);
  color: var(--color-ink-primary);
}
```

---

## 3. ระบบไอคอนจริงแบบ Offline-Safe (Iconography)

* **ชุดไอคอนเดียวทั้งระบบ:** บังคับใช้ **`lucide-react`** เท่านั้น (Inline SVG ทำงาน Offline 100%)
* **สไตล์เส้น:** `strokeWidth={2}`, `strokeLinecap="round"`, `strokeLinejoin="round"`
* **ขนาดมาตรฐาน:** `16px` (แบดจ์/ชิป), `20px` (ปุ่ม/อินพุต/รายการ/ปุ่มสลับธีม), `24px` (Floating Pill Bar, ชัตเตอร์, ปุ่มไฟฉาย)

| ตำแหน่ง / ฟังก์ชัน | Component ใน `lucide-react` |
| :--- | :--- |
| โลโก้แอป / สแกนซอง / ความเป็นส่วนตัว | `ScanText`, `Lock` |
| สลับโหมดสว่าง / โหมดมืด (Theme Toggle) | `Sun`, `Moon` |
| ขั้นที่ 1–6 | `User`, `Truck`, `Package`, `Banknote`, `Camera`, `Download` |
| สแกนบาร์โค้ด / วางแยกช่อง / รายการพัสดุ | `ScanBarcode`, `ClipboardPaste`, `ClipboardList` |
| สถานะ (ผ่าน / เตือน / ผิดพลาด) | `CheckCircle2`, `AlertTriangle`, `AlertCircle` |
| ควบคุมกล้อง (ถ่าย / เลือกรูป / ต่อเนื่อง / หยุด / ไฟฉาย / เสียง) | `Camera`, `ImagePlus`, `Layers`, `Square`, `Flashlight` / `FlashlightOff`, `Volume2` / `VolumeX` |
| ตั้งค่า / ขยาย / จัดการรายการ | `SlidersHorizontal`, `ChevronDown`, `Pencil`, `Trash2`, `LogOut`, `X`, `ArrowLeft`, `ArrowRight` |

---

## 4. ระบบตัวอักษร (One UI Typography)

* **Headings & UI:** `"IBM Plex Sans Thai", "Noto Sans Thai", system-ui, sans-serif`
* **ตัวเลขและรหัส (`font-mono tabular-nums`):** บังคับใช้กับเบอร์โทร, รหัสไปรษณีย์, เลขพัสดุ 13 หลัก, ยอดเงิน COD, น้ำหนัก/ขนาด, ชื่อไฟล์ `.xlsx` และตัวนับจำนวนชิ้น
* **การเรนเดอร์ใน Dark Mode:** เปิด `-webkit-font-smoothing: antialiased` เมื่อ `[data-theme="dark"]` เพื่อไม่ให้เส้นตัวอักษรภาษาไทยดูหนาเกินไปบนพื้นสีดำ AMOLED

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
* **Wrapper:** `min-h-[100dvh] flex flex-col bg-[var(--color-oneui-canvas)] text-[var(--color-ink-primary)]`
* **Safe Area:** รองรับ `env(safe-area-inset-top)` และ `env(safe-area-inset-bottom)` โดยเฉพาะด้านล่างต้องเว้นระยะให้ Android Gesture Navigation Bar ไม่ชนปุ่ม
* **Top Header (Canvas-Blended):** วางบนพื้น `var(--color-oneui-canvas)` โดยตรง
  * **ฝั่งซ้าย:** ชื่อแอป `CMP Smart Scanner` + ไอคอน `Lock` + `ไม่เก็บประวัติการใช้งาน` (`text-[var(--color-ink-secondary)]`)
  * **ฝั่งขวา (Action Cluster เว้นระยะ `gap-2`):**
    1. **ปุ่มสลับธีม (`Light / Dark`):** ทรงกลม `min-h-[48px] min-w-[48px] rounded-full bg-[var(--color-oneui-surface)] text-[var(--color-ink-primary)]` (Light: `shadow-xs` | Dark: `border border-[var(--color-oneui-rim)]`)
    2. **ปุ่ม `จบงาน`:** ทรง `rounded-full min-h-[48px] px-4 bg-[var(--color-oneui-surface)] text-[var(--color-ink-primary)]` (Light: `shadow-xs` | Dark: `border border-[var(--color-oneui-rim)]`)

### 5.2 กฎป้องกันจุดบอดของ Android Browser
1. **กัน Pull-to-Refresh ลั่นทำข้อมูลหาย:** บังคับ `overscroll-behavior-y: contain;` ที่ `html, body`
2. **จัดการคีย์บอร์ด Android:** ใส่ `interactive-widget=resizes-content` ใน `<meta name="viewport">` และซ่อน Bottom Action Bar ชั่วคราวเมื่อโฟกัสช่อง Input เพื่อไม่ให้บัง Dropdown ของ `AddressAutocomplete`
3. **รองรับ Android Back Gesture:** ผูก History API (`pushState` / `popstate`) กับ Modal และ Bottom Sheet ทุกตัว เพื่อให้การปัดขอบจอย้อนกลับปิดเฉพาะ Modal
4. **System Theme Bar Sync:** อัปเดต `<meta name="theme-color" content="...">` ทันทีที่สลับโหมด (`#F6F6F8` สำหรับ Light และ `#010101` สำหรับ Dark) เพื่อให้ Chrome Address Bar และแถบระบบ Android เปลี่ยนสีตามโดยไม่เกิดแถบสีตัดกัน

### 5.3 กฎจุดสัมผัสและการตอบสนอง (One UI Touch Feedback)
* **Touch Target:** ปุ่มทุกปุ่ม (รวมถึงปุ่มสลับธีม) สูงขั้นต่ำ **`48px`** (`min-h-[48px]`) และปุ่มชัตเตอร์ **`52px`** (`min-h-[52px]`)
* **No Sticky Hover:** ล็อก `:hover` ให้อยู่ใน `@media (hover: hover)` เท่านั้น
* **Press Effect:** ใช้ `active:scale-[0.97]` คู่กับสีพื้นเปลี่ยนแปลงชัดเจน (Light: เข้มขึ้นเล็กน้อย | Dark: สว่างขึ้นเล็กน้อยแบบ One UI Highlight Overlay `rgba(255,255,255,0.06)`), ใส่ `touch-action: manipulation`, ปิด `-webkit-tap-highlight-color: transparent`, และใส่ `select-none` บนปุ่ม/แท็บทั้งหมด (เปิด `select-text` เฉพาะเลขพัสดุ เบอร์โทร และชื่อไฟล์)

---

## 6. รูปทรง การยกชั้น และ Z-Index

### 6.1 Border Radius & Surface Elevation
* `rounded-[26px]`–`rounded-[28px]`: **Focus Block** (การ์ดหลัก, การ์ด Stepper), กรอบกล้อง, Bottom-Anchored Dialog, หัว Bottom Sheet
  * *Light Mode:* ใช้ความต่างสีขาวบนพื้นเทา + เงาบาง (`shadow-xs` เฉพาะองค์ประกอบลอย)
  * *Dark Mode:* ใช้พื้น `#17171A` (การ์ด) หรือ `#222227` (ลอยตัว/Sheet) + `border border-[var(--color-oneui-rim)]` เฉพาะองค์ประกอบลอยตัว (**ไม่ใช้ Drop Shadow หนัก**)
* `rounded-full`: **ปุ่ม CTA หลัก/รอง**, **ปุ่มสลับธีม**, **Segmented Pill Control**, **Floating Pill Bar**, ชิปน้ำหนัก, แบดจ์สถานะ, ช่องค้นหาพื้นที่, Snackbar
* `rounded-[18px]`–`rounded-[20px]`: ช่อง Input แบบ Soft Filled (`bg-[var(--color-oneui-surface-alt)]`), การ์ดตัวเลือกบริการ/กล่อง, ช่อง Readout 4 ช่องของ Master Address

### 6.2 Z-Index Hierarchy
* `z-10`: Empty state ภายในกรอบกล้อง
* `z-20`: แถบสถานะสแกนต่อเนื่อง (`AutoStatus`) และปุ่มไฟฉายบนกรอบกล้อง
* `z-25`: โอเวอร์เลย์กำลังอ่าน OCR กลางกรอบกล้อง
* `z-30`: Sticky/Floating Bottom Bar, ติ๊กถูกสำเร็จ
* `z-40`: Dropdown ค้นหาพื้นที่ของ `AddressAutocomplete` (พื้น `var(--color-oneui-surface-elevated)` + `border-[var(--color-oneui-rim)]`)
* `z-50`: `ItemEditorModal`, `SenderScannerModal`, `ExitGuardModal`, `StepOverviewSheet`, Snackbar
* `z-[70]`: `BarcodeScannerModal` (ซ้อนเหนือ `ItemEditorModal`)

> **ข้อกำหนด Portal:** Modal ทั้งหมด render ผ่าน `createPortal(..., document.body)` และมี **`ItemEditorModal` เพียง 1 ตัวที่ `App.tsx`** เสมอ

---

## 7. สเปกองค์ประกอบแต่ละขั้นตอน (Component Upgrades)

### 7.1 การ์ดความคืบหน้า 6 ขั้นตอน ([StepHeaderBar.tsx](src/components/StepHeaderBar.tsx))
* แสดงเป็น **Focus Block** (`bg-[var(--color-oneui-surface)] rounded-[26px] p-4`)
* แถวบน: วงกลมไอคอนพื้น `var(--color-brand-red-tint)` ไอคอนสี `var(--color-brand-red)` + ข้อความ `ขั้นตอนที่ X จาก 6 · ชื่อขั้นตอน` (บรรทัดล่างแสดงค่าปัจจุบัน) + ปุ่ม **`ดูทั้งหมด ∨`** ทรง `rounded-full bg-[var(--color-oneui-surface-alt)]`
* แถวล่าง: **Segmented Progress Bar 6 ขีด** สูง `4px` ทรง `rounded-full` ขั้นที่ผ่าน/ปัจจุบันใช้สี `var(--color-brand-red)` ขั้นที่ยังไม่ถึงใช้สี `var(--color-progress-track)`
* กดที่การ์ดหรือปุ่ม `ดูทั้งหมด` เพื่อเปิด **Step Overview Bottom Sheet**

### 7.2 ขั้นที่ 1: ข้อมูลผู้ส่ง ([BatchSetupPanel.tsx](src/components/BatchSetupPanel.tsx))
* **Segmented Pill Control (`สแกนซอง | วางแยกช่อง`):** แถบเต็มความกว้าง `rounded-full bg-[var(--color-oneui-surface-alt)] p-1` ปุ่มที่เลือกใช้พื้น `var(--color-segment-active-bg)` ตัวอักษร `var(--color-segment-active-ink)` ทรง `rounded-full`
* **Soft Filled Inputs:** ช่องกรอกชื่อ, เบอร์โทร (`font-mono`), ที่อยู่ ใช้พื้น `var(--color-oneui-surface-alt) rounded-[18px] px-4 min-h-[48px]` ไร้ขอบปกติ (แสดง `ring-2 ring-[var(--color-brand-red)]` เมื่อ Focus)
* **AddressAutocomplete:** ช่องค้นหาทรง `rounded-full bg-[var(--color-oneui-surface-alt)]` คู่กับแบดจ์ `รอเลือกพื้นที่` ทรง `rounded-full bg-[var(--color-warning-bg)] text-[var(--color-warning-ink)]` และตาราง Readout 4 ช่องพื้น `var(--color-oneui-surface-alt) rounded-[18px]` ไร้ขอบ

### 7.3 ขั้นที่ 2–3: เลือกบริการ & บรรจุภัณฑ์ ([BatchSetupPanel.tsx](src/components/BatchSetupPanel.tsx))
* **Borderless Unselected Tiles:** รายการบริการ (กริด 2 คอลัมน์) และขนาดกล่อง (กริด 3 คอลัมน์) ที่ *ยังไม่ถูกเลือก* ใช้พื้น `var(--color-oneui-surface-alt) rounded-[20px]` **ไม่มีเส้นขอบ**
* **Selected State:** เปลี่ยนเป็นพื้น `var(--color-brand-red-tint)` พร้อม `ring-[1.5px] ring-[var(--color-brand-red)]` ตัวอักษรหลักสี `var(--color-brand-red-on-tint)` และวงกลมติ๊กถูกสี `var(--color-brand-red-solid)`
* **ชิปน้ำหนักด่วน (`100 / 250 / 500 / 1000 ก.`):** ทรง `rounded-full min-h-[44px]` พื้น `var(--color-oneui-surface-alt)` → เลือกแล้วเป็น `var(--color-brand-red-tint)` ขอบ `var(--color-brand-red)` ตัวอักษร `var(--color-brand-red-on-tint)`
* **ปุ่มค้นหาทั้งหมด (`87 บริการ` / `74 แบบ`):** แถบทรง `rounded-full bg-[var(--color-oneui-surface-alt)] min-h-[48px]` พร้อมไอคอน `Search` และ `ChevronRight`

### 7.4 ขั้นที่ 4: เก็บเงินปลายทาง COD ([BatchSetupPanel.tsx](src/components/BatchSetupPanel.tsx))
* ใช้ **Segmented Pill Control** (`ไม่มี COD | มี COD`) เต็มความกว้าง `rounded-full bg-[var(--color-oneui-surface-alt)] p-1` ตัวที่เลือกใช้พื้น `var(--color-segment-active-bg)` ตัวอักษร `var(--color-segment-active-ink)` พร้อมไอคอน `Check` (หรือพื้น `var(--color-brand-red-solid)` ตัวอักษร `#FFFFFF` เมื่อเลือก `มี COD` เพื่อเน้นย้ำ)

### 7.5 ขั้นที่ 5: หน้ากล้องสแกนผู้รับ ([CameraScanner.tsx](src/components/CameraScanner.tsx))
```
┌─────────────────────────────────────────┐
│ Focus Block: [5/6 สแกนผู้รับ]  [ดูทั้งหมด v] │
│ ████ ████ ████ ████ ████ ░░░░           │
├─────────────────────────────────────────┤
│ ┌─────────────────────────────────────┐ │
│ │ Camera Viewfinder (55–65% Height)   │ │
│ │ rounded-[26px] + rim border (Dark)  │ │
│ │ [สถานะ]         [ไฟฉาย 48px] [N ชิ้น] │ │
│ │     ┌─────────────────────────┐     │ │
│ │     │  Dual-Stroke Reticle    │     │ │
│ │     └─────────────────────────┘     │ │
│ │ [Auto-Scan Status Pill]             │ │
│ └─────────────────────────────────────┘ │
│                                         │
│ [ตั้งค่าโหมด: กดถ่ายเอง · ตรวจทีละซอง]   │  <-- Status Pill (rounded-full)
│                                         │
│ (  เปิดกล้องหลัง / ถ่าย  )  ( เลือกรูป ) │  <-- Primary Action Row (52px)
│                                         │
│ ╭─────────────────────────────────────╮ │
│ │ ( กล้อง )   วางรวม   รายการ (0) | ส่งออก→│  <-- Floating Pill Bar (โซนนิ้วโป้ง)
│ ╰─────────────────────────────────────╯ │
└─────────────────────────────────────────┘
```
* **ย้ายแท็บสลับโหมดลงล่าง:** `[กล้อง | วางรวม | รายการ (N)]` เป็น **Floating Pill Bar** ในโซนนิ้วโป้ง ใช้พื้น `var(--color-oneui-surface-elevated)` พร้อม `border border-[var(--color-oneui-rim)]` ใน Dark Mode (หรือเพิ่ม `backdrop-blur-xl bg-[#222227]/90` แบบ One UI 9 เมื่อเลื่อนทับคอนเทนต์) ลดความแออัดของแถบปุ่มด้านล่างที่เคยซ้อนกัน 2 ชั้น
* **Viewfinder Boundary ใน Dark Mode:** กรอบกล้องใช้พื้นสีดำ `#000000` พร้อมขอบบาง `border border-[var(--color-oneui-rim)]` เพื่อให้เห็นขอบเขตกรอบเล็งชัดเจนบน Canvas `#010101`
* **Dual-Stroke Reticle:** มุมกรอบเล็ง 4 ด้านแบบเส้นคู่ (ขาว `#FFFFFF` + ขอบเงาดำ `1.5px`) มองเห็นชัดบนซองทุกสีทั้งสองโหมด พร้อม **ปุ่มไฟฉาย `48×48px`** มุมขวาบนของ Viewfinder

### 7.6 Bottom Action Bar (Steps 1–4 & 6)
* ลอยเหนือขอบล่างพร้อมระยะ Safe Area สำหรับ Android Gesture Bar
* ปุ่ม **`ย้อนกลับ`**: ทรง `rounded-full min-h-[50px] bg-[var(--color-oneui-surface-elevated)] text-[var(--color-ink-primary)]` (Light: `shadow-xs` | Dark: `border border-[var(--color-oneui-rim)]`)
* ปุ่ม **`ถัดไป: ...`**: ทรง `rounded-full min-h-[50px] bg-[var(--color-brand-red-solid)] active:bg-[var(--color-brand-red-pressed)] text-white font-semibold` (ขยายเต็มความกว้างที่เหลือ `flex-1`)

### 7.7 หน้าต่างตรวจซอง & ป้องกันข้อมูลหาย ([ItemEditorModal.tsx](src/components/ItemEditorModal.tsx), [ExitGuardModal.tsx](src/components/ExitGuardModal.tsx))
* **Backdrop Scrim:** ใช้ `bg-[var(--color-scrim)]` (เข้มขึ้นเป็น `72%` ใน Dark Mode เพื่อแยกชั้น Sheet ออกจากพื้นดำด้านหลัง)
* **`ItemEditorModal`:** One UI Bottom Sheet (`rounded-t-[26px] max-h-[92dvh] bg-[var(--color-oneui-surface-elevated)] border-t border-[var(--color-oneui-rim)]`) มี Drag Handle สี `var(--color-divider)` และ Sticky Footer ปุ่มทรง `rounded-full` (ปุ่มหลักใช้ `var(--color-brand-red-solid)` ตัวอักษรขาว, ปุ่มลบแบบ Flat Destructive `bg-[var(--color-oneui-surface-alt)] text-[var(--color-destructive-ink)]`)
* **`ExitGuardModal`:** **One UI 9 Bottom-Anchored Dialog** (`rounded-[26px] bg-[var(--color-oneui-surface-elevated)] border border-[var(--color-oneui-rim)]` ลอยชิดล่างห่างขอบ `16px`) ปุ่มยืนยันวางเรียงแนวนอนในระยะนิ้วโป้ง

---

## 8. แอนิเมชัน เสียง และประสบการณ์ตอบสนอง (Motion & Feedback)

| เอฟเฟกต์ | การกำหนดค่า | ตำแหน่งใช้งาน |
| :--- | :--- | :--- |
| `.animate-scan-beam` | เส้นสแกนสี `var(--color-brand-red)` เลื่อน `0% → 100%` (`1.8s linear infinite`) | `BarcodeScannerModal` |
| `.animate-check-pop` | `scale(0.85) → 1` (`0.2s cubic-bezier(0.22, 1, 0.36, 1)`) | โอเวอร์เลย์ติ๊กถูกสี `var(--color-success-ink)` เมื่ออ่านซองสำเร็จ |
| Theme Toggle Rotation | `rotate(0deg → 180deg)` (`200ms cubic-bezier(0.22, 1, 0.36, 1)`) บนไอคอน `Sun`/`Moon` | ปุ่มสลับ Light/Dark Mode บน Top Header |
| เสียงแจ้งเตือน | Web Audio API Sine Wave 2 โทน (`880 Hz` 140ms + `1318.5 Hz` 220ms) | สแกนผู้ส่ง ผู้รับ หรือบาร์โค้ดสำเร็จ |
| แรงสั่นสะเทือน | `navigator.vibrate([40, 25, 65])` | อุปกรณ์ Android เมื่อสแกนสำเร็จ |
| Screen Wake Lock | `navigator.wakeLock.request('screen')` | เปิดอัตโนมัติระหว่างโหมด `สแกนต่อเนื่อง` |
| One UI Snackbar | แถบ Pill พื้น `var(--color-snackbar-bg)` ตัวอักษร `var(--color-snackbar-ink)` ขอบ `var(--color-oneui-rim)` (`rounded-full bottom-24 z-50`) หายใน `3 วินาที` | แจ้งผลเพิ่มรายการ ดาวน์โหลด ส่งอีเมล เปลี่ยนโหมดธีม และล้างข้อมูล |