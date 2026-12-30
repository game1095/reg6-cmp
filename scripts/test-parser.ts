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
import { computeChangedRatio, computeGrayMetrics, computeMad } from '../src/lib/ocr/frameQuality';
import { createAutoScanner, sameEnvelope, type ReceiverFields } from '../src/lib/autoScan';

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

// 8. Fusion rejects mixed Thai+Latin OCR noise in favor of clean Thai frame
{
  const noisyFrame = parseThaiLabelText(
    'คุณพิพัฒน์ นิตโย\n4 ซอยสาทร 13 แยก 6 ถนนสาทรใa\nแขวงยานนาวา เขตสาทร กรุงเทพฯ 10120\nโทร 081-234-5678',
    '',
    [],
    { stripRawText: true },
  );
  // Simulate an un-repaired mixed Thai+Latin OCR artifact surviving in street/name
  noisyFrame.receiver_name = 'คุณพิพัฒน์ นิตโa';
  noisyFrame.receiver_address = '4 ซอยสาทร 13 ถนนสาทรใx';

  const cleanFrame = parseThaiLabelText(
    'คุณพิพัฒน์ นิตโย\n4 ซอยสาทร 13 ถนนสาทรใต้\nแขวงยานนาวา เขตสาทร กรุงเทพฯ 10120\nโทร 081-234-5678',
    '',
    [],
    { stripRawText: true },
  );

  const fused = fuseReceiverFrames([
    { label: { text: '', bannerText: '', confidence: 92, minCharConf: 0.82, weak: [] }, parsed: noisyFrame },
    { label: { text: '', bannerText: '', confidence: 88, minCharConf: 0.86, weak: [] }, parsed: cleanFrame },
  ]);

  assert(
    fused.parsed.receiver_name === 'คุณพิพัฒน์ นิตโย' &&
      fused.parsed.receiver_address === '4 ซอยสาทร 13 ถนนสาทรใต้',
    `Fusion rejects mixed Thai+Latin OCR noise (got name="${fused.parsed.receiver_name}", addr="${fused.parsed.receiver_address}")`,
    fused.parsed,
  );
}

// 9. CTC Double-Decode (สลาทร / ซชอย / เซตสาทร) + Dangling Region Prefix (แร) + Post-Fusion Street Repair
{
  const res1 = parseThaiLabelText(
    'กรุณาส่ง คุณพิพัฒน์ นิตโย\n4 ซอยลาทร 13 แยก 6 ถนนสลาทรใต้ แร\nแขวงยานนาวา เขตสาทร\nกรุงเทพฯ 10120',
  );
  assert(
    res1.receiver_address === '4 ซอยสาทร 13 แยก 6 ถนนสาทรใต้' &&
      res1.receiver_subdistrict === 'ยานนาวา' &&
      res1.receiver_district_state === 'สาทร',
    `CTC double-decode & dangling prefix: 4 ซอยลาทร ... ถนนสลาทรใต้ แร -> "${res1.receiver_address}"`,
    res1,
  );

  const res2 = parseThaiLabelText(
    'กรุณาส่ง คุณพิพัฒน์ นิตโย\n4 ซชอยสาทร 13 แยก 6 ถนนสาทรใต้\nแขวงยานนาวา เซตสาทร\nกรุงเทพฯ 10120',
  );
  assert(
    res2.receiver_address === '4 ซอยสาทร 13 แยก 6 ถนนสาทรใต้' &&
      res2.receiver_subdistrict === 'ยานนาวา' &&
      res2.receiver_district_state === 'สาทร',
    `CTC double-decode keyword & เซตสาทร strip: got "${res2.receiver_address}"`,
    res2,
  );

  // Frame A has higher conf on address line but missed region (so street wasn't repaired in Frame A);
  // Frame B matched exact Master Address (ยานนาวา/สาทร). Post-fusion repair must fix Frame A's street!
  const frameNoRegion = parseThaiLabelText(
    'คุณพิพัฒน์ นิตโย\n4 ซอยลาทร 13 แยก 6 ถนนสลาทรใต้',
    '',
    [],
    { stripRawText: true },
  );
  const frameWithRegion = parseThaiLabelText(
    'คุณพิพัฒน์ นิตโย\n4 ซอยสาทร 13 แยก 6 ถนนสาทรใต้\nแขวงยานนาวา เขตสาทร กรุงเทพฯ 10120',
    '',
    [],
    { stripRawText: true },
  );
  const fused = fuseReceiverFrames([
    { label: { text: '', bannerText: '', confidence: 95, minCharConf: 0.88, weak: [] }, parsed: frameNoRegion },
    { label: { text: '', bannerText: '', confidence: 86, minCharConf: 0.78, weak: [] }, parsed: frameWithRegion },
  ]);
  assert(
    fused.parsed.receiver_address === '4 ซอยสาทร 13 แยก 6 ถนนสาทรใต้' &&
      fused.parsed.receiver_district_state === 'สาทร',
    `Post-fusion street repair with winning Master Address: got "${fused.parsed.receiver_address}"`,
    fused.parsed,
  );
}

// 10. White-envelope stroke change detection + sameEnvelope + multi-parcel Continuous Auto-Scan
{
  const w = 160, h = 120;
  const env1 = new Uint8Array(w * h).fill(235);
  const env2 = new Uint8Array(w * h).fill(235);
  // 2.5% of pixels have dark text strokes in different lines on white envelopes
  for (let i = 3000; i < 3480; i++) env1[i] = 155;
  for (let i = 6000; i < 6480; i++) env2[i] = 155;
  const mad = computeMad(env1, env2);
  const changedRatio = computeChangedRatio(env1, env2, 16);
  assert(
    mad < 5.0 && changedRatio >= 0.022,
    `White-envelope swap detected via changedRatio=${changedRatio.toFixed(4)} even when MAD=${mad.toFixed(2)} < 5.0`,
  );

  const pA: ReceiverFields = {
    receiver_name: 'คุณสมชาย ใจดี',
    receiver_telephone: '0811112222',
    receiver_address: '12 หมู่ 3',
    receiver_subdistrict: 'ยานนาวา',
    receiver_district_state: 'สาทร',
    receiver_province_city: 'กรุงเทพมหานคร',
    receiver_postalcode: '10120',
    tracking_number: '',
  };
  const pB: ReceiverFields = {
    ...pA,
    receiver_name: 'คุณสมหญิง ใจดี',
    receiver_telephone: '0899998888',
    receiver_address: '15 หมู่ 3',
  };
  assert(!sameEnvelope(pA, pB, true), 'sameEnvelope does NOT merge two different customers in same postal code');
  assert(sameEnvelope(pA, { ...pA }, true), 'sameEnvelope still catches exact duplicate');
}

// 11. English & Bilingual Thailand Domestic + Guardrail + FROM/TO Role Split
{
  const en1 = parseThaiLabelText(
    'FROM: ABC Store\n12 Silom Rd, Bang Rak, Bangkok 10500\nTO: Mr. Phiphat Nitayo\n4 Sathorn Soi 13, Yaek 6, South Sathorn Rd.\nYannawa, Sathorn, Bangkok 10120\nTel: +66 (0) 81-234-5678',
  );
  assert(
    en1.receiver_name === 'Mr. Phiphat Nitayo' &&
      en1.receiver_address === '4 Sathorn Soi 13, Yaek 6, South Sathorn Rd' &&
      en1.receiver_subdistrict === 'ยานนาวา' &&
      en1.receiver_district_state === 'สาทร' &&
      en1.receiver_province_city === 'กรุงเทพมหานคร' &&
      en1.receiver_postalcode === '10120' &&
      en1.receiver_telephone === '0812345678',
    `English domestic Sathorn + FROM/TO split + +66(0) phone (got addr="${en1.receiver_address}", sub="${en1.receiver_subdistrict}")`,
    en1,
  );

  const en2 = parseThaiLabelText(
    'Ship To: Ms. Somying Jaidee\n154/16 Moo 1, Pak Nam Pho\nMueang Nakhon Sawan, Nakhon Sawan 60000\nPhone: +66 89-876-5432\nCOD 450',
  );
  assert(
    en2.receiver_name === 'Ms. Somying Jaidee' &&
      en2.receiver_address === '154/16 Moo 1' &&
      en2.receiver_subdistrict === 'ปากน้ำโพ' &&
      en2.receiver_district_state === 'เมืองนครสวรรค์' &&
      en2.receiver_province_city === 'นครสวรรค์' &&
      en2.receiver_postalcode === '60000' &&
      en2.receiver_telephone === '0898765432' &&
      en2.isCod &&
      en2.cod_amount === '450',
    `English provincial Nakhon Sawan + Mueang peel + COD (got addr="${en2.receiver_address}", sub="${en2.receiver_subdistrict}")`,
    en2,
  );

  const enNoSub = parseThaiLabelText(
    'TO: Sarah Connor\n77 Sathorn Tower, Sathorn\nBangkok 10120\nTel: 081-999-0001',
  );
  assert(
    enNoSub.receiver_name === 'Sarah Connor' &&
      enNoSub.receiver_subdistrict === '' &&
      enNoSub.receiver_district_state === 'สาทร' &&
      enNoSub.receiver_postalcode === '10120' &&
      enNoSub.addressCandidates.length === 3,
    `English guardrail: missing subdistrict stays blank + 3 Sathorn candidates (got sub="${enNoSub.receiver_subdistrict}", cands=${enNoSub.addressCandidates.length})`,
    enNoSub,
  );
}

// 12. Real Thailand Post Thermal Label OCR glitches (ผู้รืy / Iroก / แขวงจอมทองเขดจอมทอง / standalone 10150 + COD + S10)
{
  const thermal = parseThaiLabelText(
    'ผู้รืy : Tel. 0899977789\nโทนี่ สตาร์ค (Iroก Man)\nStark Tower Midtown Manhatta\nNew York City USA\nแขวงจอมทองเขดจอมทอง\nกรุงเทพมหานคร\n10150',
    'หนองแขม กทม 10160\nCOD ฿1,500\nEF026787749TH',
  );
  assert(
    thermal.receiver_name === 'โทนี่ สตาร์ค (Iron Man)' &&
      thermal.receiver_telephone === '0899977789' &&
      thermal.receiver_address === 'Stark Tower Midtown Manhatta New York City USA' &&
      thermal.receiver_subdistrict === 'จอมทอง' &&
      thermal.receiver_district_state === 'จอมทอง' &&
      thermal.receiver_province_city === 'กรุงเทพมหานคร' &&
      thermal.receiver_postalcode === '10150' &&
      thermal.isCod &&
      thermal.cod_amount === '1500' &&
      thermal.tracking_number === 'EF026787749TH',
    `Thailand Post thermal label: ผู้รืy + Iroก + แขวงจอมทองเขดจอมทอง + 10150 + COD ฿1,500 + S10`,
    thermal,
  );
}

async function runAsyncAutoScanTests() {
  const mkParcel = (name: string, addr: string, phone: string, zip: string): ReceiverFields => ({
    receiver_name: name,
    receiver_telephone: phone,
    receiver_address: addr,
    receiver_subdistrict: 'ยานนาวา',
    receiver_district_state: 'สาทร',
    receiver_province_city: 'กรุงเทพมหานคร',
    receiver_postalcode: zip,
    tracking_number: '',
  });

  const feed: (ReceiverFields | null)[] = [
    mkParcel('คุณสมชาย หนึ่ง', '10/1 ซอยสาทร 1', '0811111111', '10120'),
    mkParcel('คุณสมหญิง สอง', '20/2 ซอยสาทร 2', '0822222222', '10120'),
    mkParcel('คุณสมหญิง สอง', '20/2 ซอยสาทร 2', '0822222222', '10120'), // duplicate
    mkParcel('คุณสมศักดิ์ สาม', '30/3 ซอยสาทร 3', '0833333333', '10120'),
  ];

  const added: (ReceiverFields & { id: string; reviewed: boolean })[] = [];
  const statuses: string[] = [];
  let feedIdx = 0;
  let sceneResetCount = 0;
  let sceneBlocked = false;

  const scanner = createAutoScanner({
    seconds: 0.5,
    itemDelaySeconds: 0.2,
    startDelaySeconds: 0.25,
    checkFrame: () => {
      if (sceneBlocked) {
        // Simulate gate unlocking after 1 check once duplicate sits
        sceneBlocked = false;
        return { ok: false, reason: 'unchanged', hint: 'ซองเดิม' };
      }
      return { ok: true, reason: 'ok', hint: '' };
    },
    onSceneAccepted: () => {
      sceneBlocked = true;
    },
    onResetScene: () => {
      sceneBlocked = false;
      sceneResetCount++;
    },
    read: async () => {
      const next = feed[feedIdx] ?? null;
      if (feedIdx < feed.length) feedIdx++;
      return next;
    },
    getItems: () => added,
    onAdd: (p) => {
      const id = `item-${added.length + 1}`;
      added.push({ ...p, id, reviewed: false });
      return id;
    },
    onImprove: () => {},
    onStatus: (st) => {
      statuses.push(st);
    },
  });

  scanner.start();
  const deadline = Date.now() + 4500;
  while (added.length < 3 && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 40));
  }
  scanner.stop();

  const firstPrepIdx = statuses.indexOf('preparing');
  const firstReadIdx = statuses.indexOf('reading');
  assert(
    firstPrepIdx === 0 &&
      firstReadIdx > firstPrepIdx &&
      added.length === 3 &&
      added[0].receiver_name === 'คุณสมชาย หนึ่ง' &&
      added[1].receiver_name === 'คุณสมหญิง สอง' &&
      added[2].receiver_name === 'คุณสมศักดิ์ สาม' &&
      statuses.includes('duplicate') &&
      sceneResetCount >= 3,
    `Continuous Auto-Scan runs start prep countdown then reads 3 consecutive parcels without stalling (added=${added.length}, resets=${sceneResetCount})`,
    { added: added.map((a) => a.receiver_name), statuses, sceneResetCount },
  );
}

await runAsyncAutoScanTests();

if (failed > 0) process.exit(1);
console.log('\nAll parser, fusion, S10 repair, Zip recovery, COD negation, frame quality, and auto-scan tests passed!');
