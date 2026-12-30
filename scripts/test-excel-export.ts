import path from 'node:path';
import XLSX from 'xlsx';
import { buildCmpWorkbook } from '../src/lib/excelExport';
import {
  INITIAL_BATCH_DEFAULTS,
  createShipmentFromParsed,
  syncSenderAndCodToItems,
} from '../src/lib/shipmentFactory';
import { parseThaiLabelText } from '../src/lib/thaiParser';
import { validateShipmentItem } from '../src/lib/validator';

const officialWb = XLSX.readFile(path.resolve('LabelTemplate/Domestic/template_domestic.xlsx'));
const officialSheet = officialWb.SheetNames[0];
const officialHeaders = (
  XLSX.utils.sheet_to_json(officialWb.Sheets[officialSheet], { header: 1 })[0] as string[]
).map((h) => String(h).trim());

// Simulate user scanning receiver BEFORE entering sender (Item 12 scenario!)
const parsedReceiver = parseThaiLabelText(`นายสมชาย ใจดี 089-123-4567
123/4 ม.2 ต.ปากน้ำโพ อ.เมือง จ.นครสวรรค์ 60000`);

const scannedItemBeforeSender = createShipmentFromParsed(
  parsedReceiver,
  INITIAL_BATCH_DEFAULTS,
  'camera-auto',
);

// Now user goes back to Setup and enters Sender "ปข.6"
const updatedDefaults = {
  ...INITIAL_BATCH_DEFAULTS,
  total_weight: '30',
  useSameSenderForAll: true,
  sender: {
    hide_sender: 'N' as const,
    sender_name: 'ปข.6',
    sender_telephone: '0917718542',
    sender_address: '154',
    sender_subdistrict: 'นครสวรรค์ออก',
    sender_district_state: 'เมืองนครสวรรค์',
    sender_province_city: 'นครสวรรค์',
    sender_postalcode: '60000',
  },
  codDefaults: {
    ...INITIAL_BATCH_DEFAULTS.codDefaults,
    hasCod: true,
    cod_phone_number: '0917718542',
    cod_item_name: 'เอกสาร',
    cod_item_size: 'S',
    cod_item_color: 'ขาว',
    cod_item_volume: '30',
  },
};

const codReceiver = parseThaiLabelText(`โทนี่ สตาร์ค 0899977789
99 ถ.จอมทอง แขวงจอมทอง เขตจอมทอง กรุงเทพมหานคร 10150`, '~ COD B1,500\nEMS : EF0267 87749 TH');
const codItem = {
  ...createShipmentFromParsed(codReceiver, updatedDefaults, 'camera-auto'),
  reviewed: false,
  warnings: ['คำเตือนทดสอบ'],
  weakLines: ['บรรทัดทดสอบ'],
};

const syncedItems = syncSenderAndCodToItems([scannedItemBeforeSender, codItem], updatedDefaults);

for (const it of syncedItems) {
  const issues = validateShipmentItem(it);
  if (issues.length > 0) {
    console.error('Validation failed after sender sync:', issues);
    process.exit(1);
  }
}

const { base64, fileName } = buildCmpWorkbook(syncedItems, updatedDefaults.sender.sender_name);

// Verify filename format: ปข.6_YYYY_MM_DD.xlsx (Item 15)
if (!/^ปข\.6_\d{4}_\d{2}_\d{2}\.xlsx$/.test(fileName)) {
  throw new Error(`Filename format mismatch: got ${fileName}`);
}

const generatedWb = XLSX.read(Buffer.from(base64, 'base64'), { type: 'buffer' });
const genWs = generatedWb.Sheets[officialSheet];
const genHeaders = (
  XLSX.utils.sheet_to_json<unknown[]>(genWs, { header: 1, raw: false })[0] as string[]
).map((h) => String(h).trim());

if (JSON.stringify(genHeaders) !== JSON.stringify(officialHeaders)) {
  throw new Error('Header mismatch against official template_domestic.xlsx!');
}
if (
  genHeaders.length !== 35 ||
  genHeaders.includes('reviewed') ||
  genHeaders.includes('warnings') ||
  genHeaders.includes('weakLines')
) {
  throw new Error('Internal review fields leaked into Excel headers!');
}

// Verify late-entered sender was synced into Excel (F2=ปข.6, G2=0917718542, H2=154)
if (genWs['F2']?.v !== 'ปข.6' || genWs['G2']?.v !== '0917718542' || genWs['H2']?.v !== '154') {
  throw new Error(
    `Sender sync failed in Excel: F2=${genWs['F2']?.v}, G2=${genWs['G2']?.v}, H2=${genWs['H2']?.v}`,
  );
}

// Verify COD row (row 3): tracking_number A3, cod_amount U3, cod_item_volume AB3 is pure number 30!
if (genWs['A3']?.v !== 'EF026787749TH') {
  throw new Error(`Tracking export mismatch: A3=${genWs['A3']?.v}`);
}
if (genWs['U3']?.v !== 1500) {
  throw new Error(`COD amount mismatch: U3=${genWs['U3']?.v}`);
}
if (genWs['AB3']?.v !== 30 || typeof genWs['AB3']?.v !== 'number') {
  throw new Error(`cod_item_volume must be pure numeric 30, got: ${JSON.stringify(genWs['AB3'])}`);
}

console.log(
  `PASS: Generated ${fileName} (35 columns, sender synced: ${genWs['F2']?.v}, tracking=${genWs['A3']?.v}, COD=฿${genWs['U3']?.v}, cod_item_volume=${genWs['AB3']?.v})!`,
);
