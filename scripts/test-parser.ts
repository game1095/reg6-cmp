import { parseBulkPasteText, parseSenderBlock, parseThaiLabelText } from '../src/lib/thaiParser';
import { confirmReviewed, nextToReview, settleWarnings } from '../src/lib/reviewState';
import { isExactMasterAddress } from '../src/lib/masterData';

let failed = 0;
function assert(cond: boolean, label: string, detail?: unknown) {
  if (!cond) {
    failed++;
    console.error(`FAIL: ${label}`, detail ?? '');
  } else {
    console.log(`PASS: ${label}`);
  }
}

// GRAVITY-FIX-2 Table Row 1
{
  const res = parseBulkPasteText(
    'นายทดสอบ ใจดี 154/16 หมู่ 1 ต.นครสวรรคออก อ.เมือง จ.นครสวรรค์ 60000 โทร 081-234-5678',
  )[0];
  assert(
    res.receiver_telephone === '0812345678' &&
      res.receiver_subdistrict === 'นครสวรรค์ออก' &&
      (res.warnings?.length ?? 0) === 0,
    `Fix2 Row 1: phone=0812345678, sub=นครสวรรค์ออก, warnings=0 (got tel=${res.receiver_telephone}, sub=${res.receiver_subdistrict}, warn=${res.warnings?.length})`,
    res,
  );
}

// GRAVITY-FIX-2 Table Row 2 + settleWarnings / confirmReviewed workflow test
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
    `Fix2 Row 2: addr="111/2 หมู่ 1", ทุ่งสัง/ทุ่งใหญ่, phone=0178722664, 2 warnings (got addr="${res.receiver_address}", ${res.receiver_subdistrict}/${res.receiver_district_state}, tel=${res.receiver_telephone}, warn=${res.warnings?.length})`,
    res,
  );

  // Simulate editing phone to 0812345678 -> phone warning disappears, region warning stays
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
    `Fix2 Workflow 1a: phone fix clears phone warning only, keeps region warning (${afterPhoneFix.warnings?.join('; ')})`,
    afterPhoneFix,
  );

  // Simulate clicking เสร็จสิ้น -> confirmReviewed clears all warnings + weakLines + sets reviewed=true
  const afterConfirm = confirmReviewed(afterPhoneFix);
  assert(
    afterConfirm.warnings?.length === 0 &&
      afterConfirm.weakLines?.length === 0 &&
      afterConfirm.reviewed === true,
    `Fix2 Workflow 1b: confirmReviewed clears all warnings & weakLines and sets reviewed=true`,
    afterConfirm,
  );
}

// GRAVITY-FIX-2 Table Row 3
{
  const res = parseBulkPasteText(
    'นายทดสอบ ใจดี 22 ม. 14 ตเขากะลา พยุหะ คีรี นครสวรรค์ 60130',
  )[0];
  assert(
    res.receiver_subdistrict === 'เขากะลา' && res.receiver_district_state === 'พยุหะคีรี',
    `Fix2 Row 3: เขากะลา/พยุหะคีรี (got ${res.receiver_subdistrict}/${res.receiver_district_state})`,
    res,
  );
}

// Review queue test: 3 photos + skip ("ไว้แก้ทีหลัง")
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

// Round 1 regression checks (missing subdistrict -> 15 candidates of 60000; sender hyphens & warnings)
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
    `Sender uses parseThaiLabel telephone & warnings (got tel=${snd.sender_telephone}, warnings=${snd.warnings.length})`,
    snd,
  );
}

if (failed > 0) process.exit(1);
console.log('\nAll Round 2 parser, phone, warning-settle, and review-queue tests passed!');
