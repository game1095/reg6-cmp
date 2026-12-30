import cmpMetaRaw from '../data/cmp-meta.json';
import masterAddressRaw from '../data/master-address.json';
import type {
  AddonOption,
  BoxOption,
  CmpMeta,
  MasterAddressItem,
  MasterAddressTuple,
  ServiceOption,
} from '../types/cmp';

export const CMP_META = cmpMetaRaw as CmpMeta;

const tuples = masterAddressRaw as MasterAddressTuple[];

export const MASTER_ADDRESSES: MasterAddressItem[] = tuples.map(
  ([subdistrict, district, province, postalcode]) => ({
    subdistrict,
    district,
    province,
    postalcode,
  }),
);

// Fast lookup maps
export const ADDRESS_BY_ZIP = new Map<string, MasterAddressItem[]>();
export const ADDRESS_BY_PROVINCE = new Map<string, MasterAddressItem[]>();
const EXACT_KEY_SET = new Set<string>();

for (const item of MASTER_ADDRESSES) {
  const byZip = ADDRESS_BY_ZIP.get(item.postalcode);
  if (byZip) byZip.push(item);
  else ADDRESS_BY_ZIP.set(item.postalcode, [item]);

  const byProv = ADDRESS_BY_PROVINCE.get(item.province);
  if (byProv) byProv.push(item);
  else ADDRESS_BY_PROVINCE.set(item.province, [item]);

  EXACT_KEY_SET.add(
    `${item.subdistrict}|${item.district}|${item.province}|${item.postalcode}`,
  );
}

export const ALL_PROVINCES: string[] = Array.from(ADDRESS_BY_PROVINCE.keys()).sort((a, b) =>
  a.localeCompare(b, 'th'),
);

export function isExactMasterAddress(
  subdistrict: string,
  district: string,
  province: string,
  postalcode: string,
): boolean {
  return EXACT_KEY_SET.has(
    `${subdistrict.trim()}|${district.trim()}|${province.trim()}|${postalcode.trim()}`,
  );
}

export function normalizeProvinceAlias(text: string): string {
  return text
    .replace(/ก\.?\s*ท\.?\s*ม\.?/g, 'กรุงเทพมหานคร')
    .replace(/กรุงเทพฯ/g, 'กรุงเทพมหานคร')
    .replace(/กรุงเทพ(?!มหานคร)/g, 'กรุงเทพมหานคร');
}

export function searchMasterAddresses(query: string, limit = 15): MasterAddressItem[] {
  const cleaned = normalizeProvinceAlias(query)
    .replace(/(ตำบล|ต\.|แขวง|อำเภอ|อ\.|เขต|จังหวัด|จ\.)/g, ' ')
    .trim();

  if (!cleaned) return [];

  // Exact 5-digit zip shortcut
  if (/^\d{5}$/.test(cleaned)) {
    return (ADDRESS_BY_ZIP.get(cleaned) || []).slice(0, limit);
  }

  const tokens = cleaned.split(/\s+/).filter(Boolean);
  const results: Array<{ item: MasterAddressItem; score: number }> = [];

  // If any token is a 5-digit zip, search only that bucket
  const zipToken = tokens.find((t) => /^\d{5}$/.test(t));
  const pool = zipToken ? ADDRESS_BY_ZIP.get(zipToken) || MASTER_ADDRESSES : MASTER_ADDRESSES;

  for (const item of pool) {
    const haystack = `${item.subdistrict} ${item.district} ${item.province} ${item.postalcode}`;
    let matchedAll = true;
    let score = 0;

    for (const tok of tokens) {
      if (item.postalcode.startsWith(tok)) {
        score += 40;
      } else if (item.subdistrict.startsWith(tok)) {
        score += 35;
      } else if (item.district.startsWith(tok)) {
        score += 25;
      } else if (item.province.startsWith(tok)) {
        score += 20;
      } else if (haystack.includes(tok)) {
        score += 10;
      } else {
        matchedAll = false;
        break;
      }
    }

    if (matchedAll) {
      results.push({ item, score });
    }
  }

  results.sort((a, b) => b.score - a.score);
  return results.slice(0, limit).map((r) => r.item);
}

export const POPULAR_SERVICE_IDS = [
  '2572', // EMS ในประเทศ
  '500006', // จดหมายในประเทศซอง(ลงทะเบียน)
  '500007', // จดหมายในประเทศหีบห่อ(ลงทะเบียน)
  '2580', // จดหมายในประเทศ ซอง
  '356420', // eCo-Post
  '2579', // พัสดุไปรษณีย์
  '363473', // EMS ในประเทศ (ขนาดใหญ่)
  '8509', // EMS Jumbo น้ำหนัก
];

export const POPULAR_BOX_IDS = [
  '302', // กล่อง ก.
  '303', // กล่อง ข.
  '304', // กล่อง ค.
  '305', // กล่อง ง.
  '319', // ซอง DL
  '320', // ซอง C5
  '321', // ซอง C4
  '316', // ซองพลาสติก A4
  '436', // กำหนดขนาดเอง
];

export function getServiceById(id: string): ServiceOption | undefined {
  return CMP_META.services.find((s) => s.id === id);
}

export function getBoxById(id: string): BoxOption | undefined {
  return CMP_META.boxes.find((b) => b.id === id);
}

export function getAddonById(id: string): AddonOption | undefined {
  return CMP_META.addons.find((a) => a.id === id);
}

export function getCompatibleAddons(serviceNo: string): AddonOption[] {
  if (!serviceNo) return [];
  return CMP_META.addons.filter((a) => a.compatibleServices.includes(serviceNo));
}

export function getCodAddonForService(serviceNo: string): AddonOption | undefined {
  return CMP_META.addons.find(
    (a) => a.type === 'COD_ADDON' && a.compatibleServices.includes(serviceNo),
  );
}
