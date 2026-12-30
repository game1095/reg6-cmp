import { parseBulkPasteText, parseSenderBlock, parseThaiLabelText } from '../src/lib/thaiParser';
import { confirmReviewed, nextToReview, settleWarnings } from '../src/lib/reviewState';
import { isExactMasterAddress } from '../src/lib/masterData';
import {
  detectCod,
  extractTrackingWithStatus,
  isValidS10Tracking,
  repairS10Tracking,
} from '../src/lib/parser/fieldExtractors';
import { fuseReceiverFrames } from '../src/lib/localOcr';
import { computeGrayMetrics, computeMad } from '../src/lib/ocr/frameQuality';

let failed = 0;
function assert(cond: boolean, label: string, detail?: unknown) {
  if (!cond) {
    failed++;
    console.error(`FAIL: ${label}`, detail ?? '');
  } else {
    console.log(`PASS: ${label}`);
  }
}

// --- Round 2 Regression Tests ---
{
  const res = parseBulkPasteText(
    'นายทดสอบ ใจดี 154/16 หมู่ 1 ต.นครสวรรคออก อ.เมือง จ.นครสวรรค์ 60000 โทร 081-234-5678',
  )[0];
  assert(
    res.receiver_telephone === '0812345678' &&
      res.receiver_subdistrict === 'นครสวรรค์ออก' &&
      (res.warnings?.length ?? 0) === 0,
    `Fix2 Row 1: phone=0812345678, sub=นครสวรรค์ออก, warnings=0`,
    res,
  );
}

{
  const res = parseBulkPasteText(
    'นายทดสอบ ใจดี 111/2 หม 1 ค.พุงสัง a.พุงใหญ่ 8. นครครีกรมราช 80240 โทร: 017-872-2664',
  )[0];
  assert(
    res.receiver_address === '111/2 หมู่ 1' &&
      res.receiver_subdistrict === 'ทุ่งสัง' &&
      res.receiver_district_state === 'ทุ่งใหญ่' &&
      res.receiver_telephone === '0178722664' &&
      (res.warnings?.length ?? 0) === 2,
    `Fix2 Row 2: addr="111/2 หมู่ 1", ทุ่งสัง/ทุ่งใหญ่, phone=0178722664, 2 warnings`,
    res,
  );

  const item = {
    id: 'row2',
    receiver_telephone: res.receiver_telephone,
    receiver_subdistrict: res.receiver_subdistrict,
    receiver_district_state: res.receiver_district_state,
    receiver_province_city: res.receiver_province_city,
    receiver_postalcode: res.receiver_postalcode,
    warnings: res.warnings || [],
    weakLines: ['ค.พุงสัง a.พุงใหญ่'],
    reviewed: false,
  };
  const afterPhoneFix = settleWarnings(item, { ...item, receiver_telephone: '0812345678' }, 'receiver');
  assert(
    (afterPhoneFix.warnings?.length ?? 0) === 1 &&
      !afterPhoneFix.warnings![0].startsWith('เบอร์โทร'),
    `Fix2 Workflow 1a: phone fix clears phone warning only, keeps region warning`,
    afterPhoneFix,
  );

  const afterConfirm = confirmReviewed(afterPhoneFix);
  assert(
    afterConfirm.warnings?.length === 0 &&
      afterConfirm.weakLines?.length === 0 &&
      afterConfirm.reviewed === true,
    `Fix2 Workflow 1b: confirmReviewed clears all warnings & weakLines and sets reviewed=true`,
    afterConfirm,
  );
}

{
  const res = parseBulkPasteText(
    'นายทดสอบ ใจดี 22 ม. 14 ตเขากะลา พยุหะ คีรี นครสวรรค์ 60130',
  )[0];
  assert(
    res.receiver_subdistrict === 'เขากะลา' && res.receiver_district_state === 'พยุหะคีรี',
    `Fix2 Row 3: เขากะลา/พยุหะคีรี`,
    res,
  );
}

{
  const batch = [
    { id: 'p1', reviewed: false, warnings: ['w1'] },
    { id: 'p2', reviewed: false, warnings: [] },
    { id: 'p3', reviewed: false, warnings: [] },
  ];
  const skipped = new Set<string>();
  const first = nextToReview(batch, skipped);
  assert(first?.id === 'p1', `Review queue 1st -> p1`);
  skipped.add('p1');
  const second = nextToReview(batch, skipped);
  assert(second?.id === 'p2', `Review queue after deferring p1 -> p2`);
  batch[1] = confirmReviewed(batch[1]);
  const third = nextToReview(batch, skipped);
  assert(third?.id === 'p3', `Review queue after confirming p2 -> p3`);
  batch[2] = confirmReviewed(batch[2]);
  assert(nextToReview(batch, skipped) === null, `Review queue after confirming p3 -> null`);
}

{
  const res = parseBulkPasteText('คุณทดสอบ ใจดี 9 ถนนพหลโยธิน อำเภอเมือง นครสวรรค์ 60000')[0];
  assert(
    res.receiver_subdistrict === '' &&
      res.receiver_postalcode === '60000' &&
      (res.addressCandidates?.length ?? 0) === 15,
    `Regression: Missing subdistrict -> blank + 15 candidates of 60000`,
    res,
  );

  const snd = parseSenderBlock(
    'ผู้ส่ง: นายทดสอบ ใจดี 154/16 ม.1 ต.นครสวรรค์ออก อ.เมือง นครสวรรค์ 60000 โทร 017-872-2664',
  );
  assert(
    snd.sender_telephone === '0178722664' &&
      snd.warnings.some((w) => w.startsWith('เบอร์โทร')) &&
      isExactMasterAddress(
        snd.sender_subdistrict,
        snd.sender_district_state,
        snd.sender_province_city,
        snd.sender_postalcode,
      ),
    `Sender uses parseThaiLabel telephone & warnings`,
    snd,
  );
}

// --- Phase 1 & 2 Upgrade Tests (function.md) ---

// 1. Weighted Thai Confusion Cost (visually similar Thai chars: บ↔ป, ด↔ต↔ค)
{
  const res = parseThaiLabelText(
    'คุณสมชาย จำลอง 45/2 ถนนสุขุมวิท ต.บากน้ำ อ.เมืองสมุทรปราการ จ.สมุทรปราการ 10270 โทร 089-111-2233',
  );
  assert(
    res.receiver_subdistrict === 'ปากน้ำ' &&
      res.receiver_district_state === 'เมืองสมุทรปราการ' &&
      res.receiver_postalcode === '10270',
    `Weighted Thai Confusion: บากน้ำ -> ปากน้ำ (got ${res.receiver_subdistrict})`,
    res,
  );
}

// 2. Zip-Confusion Recovery (1-digit OCR error in postal code + low charConf/top2 hint)
{
  const res = parseThaiLabelText(
    'คุณสายฝน จำลอง 88/9 ม.2 ต.นครสวรรค์ออก อ.เมืองนครสวรรค์ จ.นครสวรรค์ 60008 โทร 081-999-8877',
    '',
    [],
    {
      zipHints: [
        {
          zip: '60008',
          charConfs: [0.98, 0.99, 0.97, 0.95, 0.42],
          top2: ['6', '0', '0', '0', '0'],
        },
      ],
      stripRawText: true,
    },
  );
  assert(
    res.receiver_postalcode === '60000' &&
      res.receiver_subdistrict === 'นครสวรรค์ออก' &&
      res.rawText === '' &&
      res.warnings.length > 0,
    `Zip-Confusion Recovery + Data Minimization: 60008 -> 60000 & rawText stripped`,
    res,
  );
}

// 3. S10 Check-Digit Validation & Repair using top2/charConfs
{
  // Valid S10: EF026787749TH (check: 0*8+2*6+6*4+7*2+8*3+7*5+7*9+4*7 = 0+12+24+14+24+35+63+28 = 200; 200%11=2; 11-2=9 -> valid!)
  assert(isValidS10Tracking('EF026787749TH'), `S10 valid check digit: EF026787749TH`);
  assert(!isValidS10Tracking('EF026787748TH'), `S10 invalid check digit detected: EF026787748TH`);

  const repaired = repairS10Tracking('EF026787748TH', {
    raw: 'EF026787748TH',
    digitConfs: [0.99, 0.98, 0.97, 0.96, 0.95, 0.98, 0.97, 0.96, 0.41],
    digitTop2: ['0', '2', '6', '7', '8', '7', '7', '4', '9'],
  });
  assert(
    repaired.valid && repaired.repaired && repaired.tracking === 'EF026787749TH',
    `S10 Check-Digit Repair: EF026787748TH -> EF026787749TH via top2`,
    repaired,
  );

  const trackRes = extractTrackingWithStatus('Tracking EF026787748TH', [
    {
      raw: 'EF026787748TH',
      digitConfs: [0.99, 0.98, 0.97, 0.96, 0.95, 0.98, 0.97, 0.96, 0.41],
      digitTop2: ['0', '2', '6', '7', '8', '7', '7', '4', '9'],
    },
  ]);
  assert(
    trackRes.tracking === 'EF026787749TH' && trackRes.repaired,
    `extractTrackingWithStatus repairs S10 using OCR hint`,
    trackRes,
  );
}

// 4. Localized COD Negation (±55 chars window only)
{
  const farDisclaimer =
    'หมายเหตุสำคัญของร้านค้า: กรณีสินค้ามีปัญหาหรือเสียหายระหว่างจัดส่ง ทางร้านจะไม่เก็บเงินค่าสินค้าเพิ่มเติมใดๆ ทั้งสิ้นและยินดีเปลี่ยนชิ้นใหม่ให้ฟรี ภายใน 7 วันทำการ\n\nผู้รับ: นายจำลอง ใจดี\nCOD ฿1,250';
  const cod1 = detectCod(farDisclaimer);
  assert(
    cod1.isCod && cod1.codAmount === '1250',
    `Localized COD Negation: distant disclaimer does NOT suppress COD ฿1,250`,
    cod1,
  );

  const nearNegation = 'ผู้รับ: นายจำลอง ใจดี\nNON-COD ไม่เก็บเงินปลายทาง\nCOD ฿0';
  const cod2 = detectCod(nearNegation);
  assert(!cod2.isCod, `Localized COD Negation: adjacent NON-COD suppresses COD`, cod2);
}

// 5. Field-Level Fusion across multiple frames
{
  const f1 = parseThaiLabelText(
    'คุณสมหญิง จำลอง\n12/3 หมู่ 4 ต.นครสวรรค์ออก อ.เมือง จ.นครสวรรค์ 60000\nโทร 089-123-4567',
    'EF026787740TH',
    [],
    { stripRawText: true },
  );
  const f2 = parseThaiLabelText(
    'คุณสมหญิง จำลอง\n12/3 หมู่ 4 ต.นครสวรรค์ออก อ.เมือง จ.นครสวรรค์ 60000\nโทร 017-123-4567',
    'EF026787749TH\nCOD ฿590',
    [],
    { stripRawText: true },
  );
  const fused = fuseReceiverFrames([
    { label: { text: '', bannerText: '', confidence: 92, minCharConf: 0.88, weak: [] }, parsed: f1 },
    { label: { text: '', bannerText: '', confidence: 88, minCharConf: 0.84, weak: [] }, parsed: f2 },
  ]);
  assert(
    fused.parsed.receiver_telephone === '0891234567' &&
      fused.parsed.tracking_number === 'EF026787749TH' &&
      fused.parsed.receiver_subdistrict === 'นครสวรรค์ออก' &&
      fused.parsed.isCod &&
      fused.parsed.cod_amount === '590' &&
      fused.parsed.rawText === '',
    `Field-Level Fusion combines valid CMP phone + valid S10 + exact address + COD + strips rawText`,
    fused.parsed,
  );
}

// 6. Pre-OCR Frame Quality Metrics (Sharp vs Blur vs Glare + MAD)
{
  const w = 80, h = 60;
  const flatGray = new Uint8Array(w * h).fill(128);
  const sharpGray = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      sharpGray[y * w + x] = (x + y) % 2 === 0 ? 220 : 30;
    }
  }
  const whitePaperGray = new Uint8Array(w * h).fill(248);
  const glareGray = new Uint8Array(w * h).fill(254);

  const mFlat = computeGrayMetrics(flatGray, w, h);
  const mSharp = computeGrayMetrics(sharpGray, w, h);
  const mWhitePaper = computeGrayMetrics(whitePaperGray, w, h);
  const mGlare = computeGrayMetrics(glareGray, w, h);

  assert(
    mSharp.sharpness > 5000 && mFlat.sharpness === 0 && mWhitePaper.glareRatio === 0 && mGlare.glareRatio === 1,
    `Frame Quality Metrics: sharp=${mSharp.sharpness.toFixed(0)}, blur=${mFlat.sharpness}, whitePaperGlare=${mWhitePaper.glareRatio}, clippedGlare=${mGlare.glareRatio}`,
  );
  assert(
    computeMad(flatGray, flatGray) === 0 && computeMad(flatGray, glareGray) > 100,
    `Frame MAD: identical=0, changed=${computeMad(flatGray, glareGray).toFixed(1)}`,
  );
}

// 7. Thai Street Keyword & Same-Envelope Region Cross-Repair (e.g. รอยสาทร / ซ่อยสาทร / ถนนลาทรใa)
{
  const res = parseThaiLabelText(
    'กรุณาส่ง คุณพิพัฒน์ นิตโย\n4 รอยสาทร 13 แยก 6 ถนนลาทรใa\nแขวงยานนาวา เขตสาทร\nกรุงเทพฯ 10120',
  );
  assert(
    res.receiver_name === 'คุณพิพัฒน์ นิตโย' &&
      res.receiver_address === '4 ซอยสาทร 13 แยก 6 ถนนสาทรใต้' &&
      res.receiver_subdistrict === 'ยานนาวา' &&
      res.receiver_district_state === 'สาทร' &&
      res.receiver_province_city === 'กรุงเทพมหานคร' &&
      res.receiver_postalcode === '10120',
    `Street OCR repair: รอยสาทร & ถนนลาทรใa -> 4 ซอยสาทร 13 แยก 6 ถนนสาทรใต้ (got "${res.receiver_address}")`,
    res,
  );
}

if (failed > 0) process.exit(1);
console.log('\nAll parser, fusion, S10 repair, Zip recovery, COD negation, and frame quality tests passed!');
