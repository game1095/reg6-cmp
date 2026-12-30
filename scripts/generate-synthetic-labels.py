#!/usr/bin/env python3
"""
Synthetic Thai Parcel Label Generator (100% Synthetic Data — Zero Customer PII).

Generates 120 realistic Thai shipping label PNG images + ground-truth `manifest.json`
using local Thai TrueType fonts and synthetic names/phones/streets/S10 tracking codes
paired with CMP Master Address combinations.

Covers real-world capture conditions:
- Clean crisp labels
- Mild skew/rotation (-7° to +7°)
- 90° vertical orientation (for Orientation Probe verification)
- Blur (motion/defocus)
- Specular glare patch
- Faded thermal printer ink (low contrast)
- Sensor noise
- Dark inverted COD banners + explicit NON-COD labels
- Two-block Sender + Receiver layout

Usage:
  python3 scripts/generate-synthetic-labels.py --count 120 --out benchmarks/synthetic
"""
import argparse
import json
import math
import os
import random
import re
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

FONT_DIR = Path("/usr/share/fonts/truetype/tlwg")
FONT_CANDIDATES = [
    ("Loma", FONT_DIR / "Loma.ttf", FONT_DIR / "Loma-Bold.ttf"),
    ("Garuda", FONT_DIR / "Garuda.ttf", FONT_DIR / "Garuda-Bold.ttf"),
    ("Laksaman", FONT_DIR / "Laksaman.ttf", FONT_DIR / "Laksaman-Bold.ttf"),
    ("Waree", FONT_DIR / "Waree.ttf", FONT_DIR / "Waree-Bold.ttf"),
    ("Umpush", FONT_DIR / "Umpush.ttf", FONT_DIR / "Umpush-Bold.ttf"),
]

# 100% Synthetic (fictional) Thai names, streets, and shops — NEVER real customer data
PREFIXES = ["คุณ", "นาย", "นาง", "นางสาว"]
FIRST_NAMES = [
    "ทดสอบ", "จำลอง", "สายลม", "ตะวัน", "นภา", "ภูผา", "ธารา", "อรุณ",
    "มณี", "ไพลิน", "กานดา", "วายุ", "ชลธี", "ปภาดา", "ศิริ", "ธนกร",
]
LAST_NAMES = [
    "ใจดี", "จำลอง", "แสนสุข", "รุ่งเรือง", "สุขสันต์", "พัฒนา", "เจริญ", "มั่นคง",
    "สดใส", "พิทักษ์", "วงศ์ทอง", "สมมติ", "รักดี", "ศรีสวัสดิ์", "มีสุข", "ทองดี",
]
SHOP_NAMES = [
    "ร้านทดสอบจำลอง", "ร้านสมมติออนไลน์", "บจก. ซินเทติกเทรด", "ร้านตัวอย่างการค้า",
]
ROADS = [
    "ถนนพหลโยธิน", "ถนนสุขุมวิท", "ถนนมิตรภาพ", "ถนนเพชรเกษม", "ถนนลาดพร้าว",
    "ซอยสุขใจ 5", "ซอยร่มเย็น 12", "ถนนราชดำเนิน", "หมู่บ้านจำลองวิลล์",
]
COD_AMOUNTS = ["199", "350", "490", "750", "1250", "1890", "2500"]
S10_WEIGHTS = [8, 6, 4, 2, 3, 5, 9, 7]


def make_valid_s10(rng: random.Random) -> str:
    prefix = rng.choice(["EF", "EO", "ED", "EB", "EI", "RP"])
    digits = [rng.randint(0, 9) for _ in range(8)]
    total = sum(d * w for d, w in zip(digits, S10_WEIGHTS))
    rem = 11 - (total % 11)
    check = 0 if rem == 10 else (5 if rem == 11 else rem)
    return f"{prefix}{''.join(str(d) for d in digits)}{check}TH"


def make_synthetic_phone(rng: random.Random) -> str:
    # Synthetic mobile 08x/09x/06x formatted cleanly
    p = rng.choice(["080", "081", "089", "092", "065"])
    mid = f"{rng.randint(100, 999)}"
    tail = f"{rng.randint(1000, 9999)}"
    return f"{p}{mid}{tail}"


def format_phone_display(phone: str, rng: random.Random) -> str:
    style = rng.choice(["hyphen", "space", "plain"])
    if style == "hyphen":
        return f"{phone[:3]}-{phone[3:6]}-{phone[6:]}"
    if style == "space":
        return f"{phone[:3]} {phone[3:6]} {phone[6:]}"
    return phone


def load_master_addresses(root: Path) -> list[dict]:
    """Parse synthetic-safe public postal subdistrict/district/province rows from masterData.ts."""
    # Check if masterData.ts imports a JSON or embeds rows
    master_ts = root / "src" / "lib" / "masterData.ts"
    text = master_ts.read_text(encoding="utf-8")
    # Look for imported JSON file
    m = re.search(r"from\s+['\"]([^'\"]+\.json)['\"]", text)
    if m:
        json_path = (master_ts.parent / m.group(1)).resolve()
        data = json.loads(json_path.read_text(encoding="utf-8"))
        if isinstance(data, list) and data:
            return data
        if isinstance(data, dict):
            for k in ("addresses", "masterAddresses", "rows", "data"):
                if isinstance(data.get(k), list):
                    return data[k]
    # Fallback curated Thailand Post public master address sample
    return [
        {"subdistrict": "นครสวรรค์ออก", "district": "เมืองนครสวรรค์", "province": "นครสวรรค์", "postalcode": "60000"},
        {"subdistrict": "ปากน้ำโพ", "district": "เมืองนครสวรรค์", "province": "นครสวรรค์", "postalcode": "60000"},
        {"subdistrict": "เขากะลา", "district": "พยุหะคีรี", "province": "นครสวรรค์", "postalcode": "60130"},
        {"subdistrict": "ทุ่งสัง", "district": "ทุ่งใหญ่", "province": "นครศรีธรรมราช", "postalcode": "80240"},
        {"subdistrict": "ปากน้ำ", "district": "เมืองสมุทรปราการ", "province": "สมุทรปราการ", "postalcode": "10270"},
        {"subdistrict": "จตุจักร", "district": "จตุจักร", "province": "กรุงเทพมหานคร", "postalcode": "10900"},
        {"subdistrict": "ลาดยาว", "district": "จตุจักร", "province": "กรุงเทพมหานคร", "postalcode": "10900"},
        {"subdistrict": "สุเทพ", "district": "เมืองเชียงใหม่", "province": "เชียงใหม่", "postalcode": "50200"},
        {"subdistrict": "ในเมือง", "district": "เมืองขอนแก่น", "province": "ขอนแก่น", "postalcode": "40000"},
        {"subdistrict": "หาดใหญ่", "district": "หาดใหญ่", "province": "สงขลา", "postalcode": "90110"},
        {"subdistrict": "แสนสุข", "district": "เมืองชลบุรี", "province": "ชลบุรี", "postalcode": "20130"},
        {"subdistrict": "ในเมือง", "district": "เมืองนครราชสีมา", "province": "นครราชสีมา", "postalcode": "30000"},
        {"subdistrict": "หัวหิน", "district": "หัวหิน", "province": "ประจวบคีรีขันธ์", "postalcode": "77110"},
        {"subdistrict": "ตลาดใหญ่", "district": "เมืองภูเก็ต", "province": "ภูเก็ต", "postalcode": "83000"},
        {"subdistrict": "ช้างเผือก", "district": "เมืองเชียงใหม่", "province": "เชียงใหม่", "postalcode": "50300"},
        {"subdistrict": "คลองเตย", "district": "คลองเตย", "province": "กรุงเทพมหานคร", "postalcode": "10110"},
    ]


def apply_degradation(img: Image.Image, profile: str, rng: random.Random) -> Image.Image:
    if profile == "clean":
        return img

    if profile == "skew":
        angle = rng.choice([-6.5, -4.0, -2.5, 2.5, 4.5, 6.5])
        return img.rotate(angle, resample=Image.BICUBIC, expand=True, fillcolor=(232, 232, 235))

    if profile == "vertical90":
        return img.rotate(rng.choice([90, 270]), expand=True)

    if profile == "blur":
        return img.filter(ImageFilter.GaussianBlur(radius=rng.uniform(0.8, 1.4)))

    if profile == "faded":
        arr = np.asarray(img, dtype=np.float32)
        # Simulate faded thermal receipt ink (lift blacks toward gray)
        arr = arr * 0.58 + 102.0
        noise = rng.random() * 6.0
        arr = np.clip(arr + np.random.default_rng(rng.randint(0, 99999)).normal(0, 4 + noise, arr.shape), 0, 255)
        return Image.fromarray(arr.astype(np.uint8))

    if profile == "glare":
        arr = np.asarray(img, dtype=np.float32)
        h, w, _ = arr.shape
        cx = rng.uniform(0.25, 0.75) * w
        cy = rng.uniform(0.25, 0.75) * h
        rad = rng.uniform(0.18, 0.28) * min(w, h)
        yy, xx = np.ogrid[:h, :w]
        dist2 = (xx - cx) ** 2 + (yy - cy) ** 2
        glow = np.exp(-dist2 / (2.0 * rad * rad)) * 125.0
        arr = np.clip(arr + glow[:, :, None], 0, 255)
        return Image.fromarray(arr.astype(np.uint8))

    if profile == "noise_skew":
        rotated = img.rotate(rng.uniform(-5.0, 5.0), resample=Image.BICUBIC, expand=True, fillcolor=(228, 228, 230))
        arr = np.asarray(rotated, dtype=np.float32)
        arr = np.clip(arr + np.random.default_rng(rng.randint(0, 99999)).normal(0, 10.0, arr.shape), 0, 255)
        return Image.fromarray(arr.astype(np.uint8))

    return img


def render_label(idx: int, addr: dict, sender_addr: dict, profile: str, rng: random.Random) -> tuple[Image.Image, dict]:
    available_fonts = [f for f in FONT_CANDIDATES if f[1].exists() and f[2].exists()]
    font_name, reg_path, bold_path = rng.choice(available_fonts)

    w, h = 920, 620
    bg_color = (248, 248, 246) if profile != "faded" else (242, 241, 236)
    img = Image.new("RGB", (w, h), bg_color)
    draw = ImageDraw.Draw(img)

    # Outer parcel card border
    draw.rectangle([18, 18, w - 18, h - 18], outline=(60, 60, 65), width=2)

    f_title = ImageFont.truetype(str(bold_path), 24)
    f_sender = ImageFont.truetype(str(reg_path), 21)
    f_recv_bold = ImageFont.truetype(str(bold_path), 30)
    f_recv = ImageFont.truetype(str(reg_path), 28)
    f_meta = ImageFont.truetype(str(bold_path), 26)

    # Synthetic Sender (top-left)
    sender_name = rng.choice(SHOP_NAMES)
    sender_phone = make_synthetic_phone(rng)
    draw.text((42, 36), f"ผู้ส่ง: {sender_name} โทร {format_phone_display(sender_phone, rng)}", fill=(40, 40, 45), font=f_sender)
    draw.text(
        (42, 68),
        f"99/1 {rng.choice(ROADS)} ต.{sender_addr['subdistrict']} อ.{sender_addr['district']} จ.{sender_addr['province']} {sender_addr['postalcode']}",
        fill=(65, 65, 70),
        font=f_sender,
    )
    draw.line([(32, 112), (w - 32, 112)], fill=(150, 150, 155), width=2)

    # Synthetic Receiver (main block)
    r_name = f"{rng.choice(PREFIXES)}{rng.choice(FIRST_NAMES)} {rng.choice(LAST_NAMES)}"
    r_phone = make_synthetic_phone(rng)
    house_no = f"{rng.randint(1, 399)}/{rng.randint(1, 49)}" if rng.random() < 0.7 else str(rng.randint(1, 500))
    moo = f" หมู่ {rng.randint(1, 15)}" if rng.random() < 0.6 else ""
    road = rng.choice(ROADS)
    r_street = f"{house_no}{moo} {road}"

    is_bkk = addr["province"] == "กรุงเทพมหานคร"
    sub_prefix = "แขวง" if is_bkk else "ต."
    dist_prefix = "เขต" if is_bkk else "อ."
    prov_prefix = "" if is_bkk else "จ."

    y = 140
    draw.text((54, y), f"ผู้รับ: {r_name}", fill=(12, 12, 15), font=f_recv_bold)
    y += 50
    draw.text((54, y), r_street, fill=(20, 20, 25), font=f_recv)
    y += 46
    draw.text(
        (54, y),
        f"{sub_prefix}{addr['subdistrict']} {dist_prefix}{addr['district']}",
        fill=(20, 20, 25),
        font=f_recv,
    )
    y += 46
    draw.text(
        (54, y),
        f"{prov_prefix}{addr['province']} {addr['postalcode']}",
        fill=(12, 12, 15),
        font=f_recv_bold,
    )
    y += 48
    draw.text((54, y), f"โทร {format_phone_display(r_phone, rng)}", fill=(15, 15, 20), font=f_recv)

    # Synthetic Tracking & COD banner (bottom)
    has_tracking = rng.random() < 0.75
    tracking = make_valid_s10(rng) if has_tracking else ""
    is_cod = rng.random() < 0.45
    cod_amount = rng.choice(COD_AMOUNTS) if is_cod else ""

    draw.line([(32, 435), (w - 32, 435)], fill=(150, 150, 155), width=2)
    if tracking:
        draw.text((54, 460), f"EMS: {tracking}", fill=(15, 15, 20), font=f_meta)

    if is_cod:
        # Dark inverted COD banner
        draw.rectangle([500, 452, w - 42, 520], fill=(20, 20, 24))
        formatted_amt = f"{int(cod_amount):,}"
        draw.text((524, 468), f"COD ฿{formatted_amt}", fill=(250, 250, 250), font=f_meta)
    else:
        draw.text((520, 468), "NON-COD ไม่เก็บเงินปลายทาง", fill=(70, 70, 75), font=f_title)

    # Small footer disclaimer (tests Localized COD Negation!)
    draw.text((54, 545), "CMP Synthetic Test Label — ข้อมูลจำลอง 100%", fill=(110, 110, 115), font=f_sender)

    final_img = apply_degradation(img, profile, rng)
    truth = {
        "id": f"syn-{idx:03d}",
        "file": f"label_{idx:03d}_{profile}.png",
        "profile": profile,
        "font": font_name,
        "receiver_name": r_name,
        "receiver_telephone": r_phone,
        "receiver_address": r_street,
        "receiver_subdistrict": addr["subdistrict"],
        "receiver_district_state": addr["district"],
        "receiver_province_city": addr["province"],
        "receiver_postalcode": str(addr["postalcode"]),
        "isCod": is_cod,
        "cod_amount": cod_amount,
        "tracking_number": tracking,
    }
    return final_img, truth


def main():
    parser = argparse.ArgumentParser(description="Generate synthetic Thai shipping labels (Zero PII).")
    parser.add_argument("--count", type=int, default=120, help="Number of synthetic labels to generate")
    parser.add_argument("--seed", type=int, default=20261230, help="Deterministic PRNG seed")
    parser.add_argument("--out", type=str, default="benchmarks/synthetic", help="Output directory")
    args = parser.parse_args()

    root = Path(__file__).resolve().parent.parent
    out_dir = (root / args.out).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)

    rng = random.Random(args.seed)
    addresses = load_master_addresses(root)
    valid_addrs = [
        a for a in addresses
        if a.get("subdistrict") and a.get("district") and a.get("province") and a.get("postalcode")
    ]

    profiles = ["clean", "clean", "skew", "blur", "faded", "glare", "noise_skew", "vertical90"]
    manifest = []

    for i in range(1, args.count + 1):
        addr = rng.choice(valid_addrs)
        sender_addr = rng.choice(valid_addrs)
        while sender_addr["postalcode"] == addr["postalcode"] and len(valid_addrs) > 1:
            sender_addr = rng.choice(valid_addrs)
        profile = profiles[(i - 1) % len(profiles)]
        img, truth = render_label(i, addr, sender_addr, profile, rng)
        img.save(out_dir / truth["file"], format="PNG")
        manifest.append(truth)

    (out_dir / "manifest.json").write_text(
        json.dumps({"synthetic": True, "count": len(manifest), "items": manifest}, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    print(f"Generated {len(manifest)} synthetic Thai labels in {out_dir}")


if __name__ == "__main__":
    main()

