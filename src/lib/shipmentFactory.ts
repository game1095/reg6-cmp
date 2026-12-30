import { getCodAddonForService } from './masterData';
import type { BatchDefaults, ParsedLabelResult, ShipmentItem } from '../types/cmp';

export function createFreshBatchDefaults(): BatchDefaults {
  return {
    sender: {
      hide_sender: 'N',
      sender_name: '',
      sender_telephone: '',
      sender_address: '',
      sender_subdistrict: '',
      sender_district_state: '',
      sender_province_city: '',
      sender_postalcode: '',
    },
    useSameSenderForAll: true,
    service_no: '2572', // EMS ในประเทศ
    additional_service_nos: [],
    box_id: '302', // กล่องสำเร็จรูปแบบ ก.
    box_width: '',
    box_length: '',
    box_height: '',
    total_weight: '500',
    hide_receiver: 'N',
    codDefaults: {
      hasCod: false,
      cod_phone_number: '',
      codPhoneCustom: false,
      cod_item_name: '',
      codDetailMode: 'shared',
      cod_item_size: '',
      cod_item_qty: '1',
      cod_item_color: '',
      cod_item_volume: '500',
      codVolumeCustom: false,
    },
  };
}

export const INITIAL_BATCH_DEFAULTS: BatchDefaults = createFreshBatchDefaults();

export function formatWeightVolume(weightGrams: string): string {
  return weightGrams.replace(/\D/g, '');
}

export function createBlankParsedResult(): ParsedLabelResult {
  return {
    receiver_name: '',
    receiver_telephone: '',
    receiver_address: '',
    receiver_subdistrict: '',
    receiver_district_state: '',
    receiver_province_city: '',
    receiver_postalcode: '',
    addressConfidence: 'missing',
    addressCandidates: [],
    warnings: [],
    weakLines: [],
    isCod: false,
    cod_amount: '',
    cod_item_name: '',
    tracking_number: '',
    rawText: '',
    notes: [],
  };
}

export function createShipmentFromParsed(
  parsed: ParsedLabelResult,
  defaults: BatchDefaults,
  source: ShipmentItem['source'],
): ShipmentItem {
  const addonSet = new Set(defaults.additional_service_nos);
  if (parsed.isCod) {
    const codAddon = getCodAddonForService(defaults.service_no);
    if (codAddon) addonSet.add(codAddon.id);
  }

  const useSharedCodDetails =
    defaults.codDefaults.hasCod && defaults.codDefaults.codDetailMode === 'shared';
  const defaultVolume =
    defaults.codDefaults.cod_item_volume || formatWeightVolume(defaults.total_weight);

  const isFromImageOrCamera =
    source === 'camera-auto' || source === 'camera-manual' || source === 'photo';

  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    createdAt: Date.now(),
    source,
    tracking_number: parsed.tracking_number || '',
    service_no: defaults.service_no,
    additional_service_nos: Array.from(addonSet),
    reference_no: '',
    hide_sender: 'N',
    sender_name: defaults.sender.sender_name,
    sender_telephone: defaults.sender.sender_telephone,
    sender_address: defaults.sender.sender_address,
    sender_subdistrict: defaults.sender.sender_subdistrict,
    sender_district_state: defaults.sender.sender_district_state,
    sender_province_city: defaults.sender.sender_province_city,
    sender_postalcode: defaults.sender.sender_postalcode,
    hide_receiver: defaults.hide_receiver,
    receiver_name: parsed.receiver_name,
    receiver_telephone: parsed.receiver_telephone,
    receiver_address: parsed.receiver_address,
    receiver_subdistrict: parsed.receiver_subdistrict,
    receiver_district_state: parsed.receiver_district_state,
    receiver_province_city: parsed.receiver_province_city,
    receiver_postalcode: parsed.receiver_postalcode,
    isCod: parsed.isCod,
    cod_amount: parsed.isCod ? parsed.cod_amount : '',
    cod_phone_number: parsed.isCod
      ? defaults.codDefaults.cod_phone_number || defaults.sender.sender_telephone
      : '',
    cod_item_name: parsed.isCod
      ? parsed.cod_item_name || defaults.codDefaults.cod_item_name
      : '',
    cod_item_size: parsed.isCod
      ? parsed.cod_item_size || (useSharedCodDetails ? defaults.codDefaults.cod_item_size : '')
      : '',
    cod_item_value: parsed.isCod ? parsed.cod_item_value || parsed.cod_amount : '',
    cod_item_qty: parsed.isCod ? parsed.cod_item_qty || defaults.codDefaults.cod_item_qty || '1' : '',
    cod_item_color: parsed.isCod
      ? parsed.cod_item_color || (useSharedCodDetails ? defaults.codDefaults.cod_item_color : '')
      : '',
    cod_item_volume: parsed.isCod
      ? parsed.cod_item_volume || (useSharedCodDetails ? defaultVolume : '')
      : '',
    characteristics: '',
    insurance: '',
    box_id: defaults.box_id,
    box_width: defaults.box_id === '436' ? defaults.box_width : '',
    box_length: defaults.box_id === '436' ? defaults.box_length : '',
    box_height: defaults.box_id === '436' ? defaults.box_height : '',
    total_weight: defaults.total_weight || '500',
    addressConfidence: parsed.addressConfidence,
    addressCandidates: parsed.addressCandidates || [],
    warnings: parsed.warnings || [],
    weakLines: parsed.weakLines || [],
    reviewed: !isFromImageOrCamera,
  };
}

/**
 * Upgrade an unreviewed auto-scanned item with a cleaner reading of the same envelope.
 */
export function improveShipmentFromParsed(
  existing: ShipmentItem,
  better: ParsedLabelResult,
  defaults: BatchDefaults,
): ShipmentItem {
  const nextCod = existing.isCod || better.isCod;
  const addonSet = new Set(existing.additional_service_nos);
  if (nextCod) {
    const codAddon = getCodAddonForService(existing.service_no);
    if (codAddon) addonSet.add(codAddon.id);
  }

  const useSharedCodDetails =
    defaults.codDefaults.hasCod && defaults.codDefaults.codDetailMode === 'shared';
  const defaultVolume =
    defaults.codDefaults.cod_item_volume || formatWeightVolume(defaults.total_weight);

  const codAmount = nextCod ? better.cod_amount || existing.cod_amount : '';

  return {
    ...existing,
    tracking_number: better.tracking_number || existing.tracking_number,
    additional_service_nos: Array.from(addonSet),
    receiver_name: better.receiver_name || existing.receiver_name,
    receiver_telephone: better.receiver_telephone || existing.receiver_telephone,
    receiver_address: better.receiver_address || existing.receiver_address,
    receiver_subdistrict: better.receiver_subdistrict || existing.receiver_subdistrict,
    receiver_district_state: better.receiver_district_state || existing.receiver_district_state,
    receiver_province_city: better.receiver_province_city || existing.receiver_province_city,
    receiver_postalcode: better.receiver_postalcode || existing.receiver_postalcode,
    addressConfidence: better.addressConfidence,
    addressCandidates: better.addressCandidates || [],
    warnings: better.warnings || [],
    weakLines: better.weakLines || [],
    isCod: nextCod,
    cod_amount: codAmount,
    cod_phone_number: nextCod
      ? existing.cod_phone_number ||
        defaults.codDefaults.cod_phone_number ||
        defaults.sender.sender_telephone
      : '',
    cod_item_name: nextCod
      ? better.cod_item_name || existing.cod_item_name || defaults.codDefaults.cod_item_name
      : '',
    cod_item_size: nextCod
      ? better.cod_item_size ||
        existing.cod_item_size ||
        (useSharedCodDetails ? defaults.codDefaults.cod_item_size : '')
      : '',
    cod_item_value: nextCod
      ? better.cod_item_value || existing.cod_item_value || codAmount
      : '',
    cod_item_qty: nextCod
      ? better.cod_item_qty || existing.cod_item_qty || defaults.codDefaults.cod_item_qty || '1'
      : '',
    cod_item_color: nextCod
      ? better.cod_item_color ||
        existing.cod_item_color ||
        (useSharedCodDetails ? defaults.codDefaults.cod_item_color : '')
      : '',
    cod_item_volume: nextCod
      ? better.cod_item_volume ||
        existing.cod_item_volume ||
        (useSharedCodDetails ? defaultVolume : '')
      : '',
    reviewed: false,
  };
}

/**
 * Sync latest sender & COD defaults into existing items automatically.
 */
export function syncSenderAndCodToItems(
  items: ShipmentItem[],
  defaults: BatchDefaults,
  options: { includeServiceAndBox?: boolean } = {},
): ShipmentItem[] {
  const useSharedCodDetails =
    defaults.codDefaults.hasCod && defaults.codDefaults.codDetailMode === 'shared';
  const defaultVolume =
    defaults.codDefaults.cod_item_volume || formatWeightVolume(defaults.total_weight);

  return items.map((item) => {
    const next: ShipmentItem = { ...item };

    if (defaults.useSameSenderForAll) {
      next.sender_name = defaults.sender.sender_name;
      next.sender_telephone = defaults.sender.sender_telephone;
      next.sender_address = defaults.sender.sender_address;
      next.sender_subdistrict = defaults.sender.sender_subdistrict;
      next.sender_district_state = defaults.sender.sender_district_state;
      next.sender_province_city = defaults.sender.sender_province_city;
      next.sender_postalcode = defaults.sender.sender_postalcode;
    }

    if (options.includeServiceAndBox) {
      const addonSet = new Set(defaults.additional_service_nos);
      if (next.isCod) {
        const codAddon = getCodAddonForService(defaults.service_no);
        if (codAddon) addonSet.add(codAddon.id);
      }
      next.service_no = defaults.service_no;
      next.additional_service_nos = Array.from(addonSet);
      next.box_id = defaults.box_id;
      next.box_width = defaults.box_id === '436' ? defaults.box_width : '';
      next.box_length = defaults.box_id === '436' ? defaults.box_length : '';
      next.box_height = defaults.box_id === '436' ? defaults.box_height : '';
      next.total_weight = defaults.total_weight || next.total_weight;
    }

    if (next.isCod) {
      const effectiveCodPhone =
        defaults.codDefaults.cod_phone_number || defaults.sender.sender_telephone;
      if (effectiveCodPhone && (!next.cod_phone_number || !defaults.codDefaults.codPhoneCustom)) {
        next.cod_phone_number = effectiveCodPhone;
      } else if (defaults.codDefaults.hasCod && defaults.codDefaults.cod_phone_number) {
        next.cod_phone_number = defaults.codDefaults.cod_phone_number;
      }
      if (defaults.codDefaults.hasCod && defaults.codDefaults.cod_item_name && !next.cod_item_name) {
        next.cod_item_name = defaults.codDefaults.cod_item_name;
      }
      if (useSharedCodDetails) {
        if (defaults.codDefaults.cod_item_size) next.cod_item_size = defaults.codDefaults.cod_item_size;
        if (defaults.codDefaults.cod_item_color) next.cod_item_color = defaults.codDefaults.cod_item_color;
        if (defaultVolume) next.cod_item_volume = defaultVolume;
      }
    }

    return next;
  });
}
