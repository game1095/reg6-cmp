import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import XLSX from 'xlsx';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

const templatePath = path.join(rootDir, 'LabelTemplate', 'Domestic', 'template_domestic.xlsx');
const descPath = path.join(rootDir, 'LabelTemplate', 'Domestic', 'description_domestic.xlsx');
const outDir = path.join(rootDir, 'src', 'data');

fs.mkdirSync(outDir, { recursive: true });

// 1. Read exact template columns
const tplWb = XLSX.readFile(templatePath);
const tplSheetName = tplWb.SheetNames[0];
const tplRows = XLSX.utils.sheet_to_json(tplWb.Sheets[tplSheetName], { header: 1 });
const templateColumns = (tplRows[0] || []).map((c) => String(c).trim()).filter(Boolean);

// 2. Read description_domestic.xlsx
const descWb = XLSX.readFile(descPath);

// Master Address: [subdistrict, district, province, postalcode]
const masterRaw = XLSX.utils.sheet_to_json(descWb.Sheets['Master Address'], { header: 1 });
const masterAddresses = [];
for (let i = 1; i < masterRaw.length; i++) {
  const row = masterRaw[i];
  if (!row || !row[0] || !row[3]) continue;
  const sub = String(row[0]).trim();
  const dist = String(row[1] || '').trim();
  const prov = String(row[2] || '').trim();
  const zip = String(row[3]).trim().padStart(5, '0');
  masterAddresses.push([sub, dist, prov, zip]);
}

// Box Dimension
const boxRaw = XLSX.utils.sheet_to_json(descWb.Sheets['Box Dimension'], { header: 1 });
const boxes = [];
for (let i = 1; i < boxRaw.length; i++) {
  const row = boxRaw[i];
  if (!row || !row[0]) continue;
  boxes.push({
    id: String(row[0]).trim(),
    nameTh: String(row[1] || '').trim(),
    nameEn: String(row[2] || '').trim(),
    width: row[3] !== undefined && row[3] !== '' ? Number(row[3]) : null,
    length: row[4] !== undefined && row[4] !== '' ? Number(row[4]) : null,
    height: row[5] !== undefined && row[5] !== '' ? Number(row[5]) : null,
  });
}

// Service
const svcRaw = XLSX.utils.sheet_to_json(descWb.Sheets['Service'], { header: 1 });
const services = [];
for (let i = 1; i < svcRaw.length; i++) {
  const row = svcRaw[i];
  if (!row || !row[0]) continue;
  services.push({
    id: String(row[0]).trim(),
    nameTh: String(row[1] || '').trim(),
    nameEn: String(row[2] || '').trim(),
    type: String(row[3] || '').trim(),
  });
}

// Add-on
const addonRaw = XLSX.utils.sheet_to_json(descWb.Sheets['Add-on'], { header: 1 });
const addons = [];
for (let i = 1; i < addonRaw.length; i++) {
  const row = addonRaw[i];
  if (!row || !row[0]) continue;
  const compatStr = String(row[4] || '');
  const compatibleServices = compatStr
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  addons.push({
    id: String(row[0]).trim(),
    nameTh: String(row[1] || '').trim(),
    nameEn: String(row[2] || '').trim(),
    type: String(row[3] || '').trim(),
    compatibleServices,
  });
}

fs.writeFileSync(
  path.join(outDir, 'cmp-meta.json'),
  JSON.stringify({ templateSheetName: tplSheetName, templateColumns, services, addons, boxes }, null, 2),
  'utf8',
);

fs.writeFileSync(
  path.join(outDir, 'master-address.json'),
  JSON.stringify(masterAddresses),
  'utf8',
);

console.log(
  `Extracted CMP data successfully:\n` +
    `- templateColumns: ${templateColumns.length} (${tplSheetName})\n` +
    `- masterAddresses: ${masterAddresses.length}\n` +
    `- boxes: ${boxes.length}\n` +
    `- services: ${services.length}\n` +
    `- addons: ${addons.length}`,
);
