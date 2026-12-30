export type MasterAddressTuple = [
  subdistrict: string,
  district: string,
  province: string,
  postalcode: string,
];

export interface MasterAddressItem {
  subdistrict: string;
  district: string;
  province: string;
  postalcode: string;
}

export interface ServiceOption {
  id: string;
  nameTh: string;
  nameEn: string;
  type: string;
}

export interface AddonOption {
  id: string;
  nameTh: string;
  nameEn: string;
  type: string;
  compatibleServices: string[];
}

export interface BoxOption {
  id: string;
  nameTh: string;
  nameEn: string;
  width: number | null;
  length: number | null;
  height: number | null;
}

export interface CmpMeta {
  templateSheetName: string;
  templateColumns: string[];
  services: ServiceOption[];
  addons: AddonOption[];
  boxes: BoxOption[];
}

export interface SenderConfig {
  hide_sender: 'Y' | 'N';
  sender_name: string;
  sender_telephone: string;
  sender_address: string;
  sender_subdistrict: string;
  sender_district_state: string;
  sender_province_city: string;
  sender_postalcode: string;
}

export type CodDetailMode = 'shared' | 'per-item';
export type ScanMode = 'manual' | 'auto';
export type ReviewMode = 'each' | 'batch';
export type AutoScanSeconds = 2 | 3 | 5;

export interface CodDefaults {
  hasCod: boolean;
  cod_phone_number: string;
  codPhoneCustom: boolean;
  cod_item_name: string;
  codDetailMode: CodDetailMode;
  cod_item_size: string;
  cod_item_qty: string;
  cod_item_color: string;
  cod_item_volume: string;
  codVolumeCustom: boolean;
}

export interface BatchDefaults {
  sender: SenderConfig;
  useSameSenderForAll: boolean;
  service_no: string;
  additional_service_nos: string[];
  box_id: string;
  box_width: string;
  box_length: string;
  box_height: string;
  total_weight: string;
  hide_receiver: 'Y' | 'N';
  codDefaults: CodDefaults;
}

export interface ShipmentItem {
  id: string;
  createdAt: number;
  source: 'camera-auto' | 'camera-manual' | 'photo' | 'paste' | 'manual';
  tracking_number: string;
  service_no: string;
  additional_service_nos: string[];
  reference_no: string;
  hide_sender: 'Y' | 'N';
  sender_name: string;
  sender_telephone: string;
  sender_address: string;
  sender_subdistrict: string;
  sender_district_state: string;
  sender_province_city: string;
  sender_postalcode: string;
  hide_receiver: 'Y' | 'N';
  receiver_name: string;
  receiver_telephone: string;
  receiver_address: string;
  receiver_subdistrict: string;
  receiver_district_state: string;
  receiver_province_city: string;
  receiver_postalcode: string;
  isCod: boolean;
  cod_amount: string;
  cod_phone_number: string;
  cod_item_name: string;
  cod_item_size: string;
  cod_item_value: string;
  cod_item_qty: string;
  cod_item_color: string;
  cod_item_volume: string;
  characteristics: string;
  insurance: string;
  box_id: string;
  box_width: string;
  box_length: string;
  box_height: string;
  total_weight: string;
  addressConfidence: 'exact' | 'fuzzy' | 'missing';
  addressCandidates?: MasterAddressItem[];
  warnings?: string[];
  weakLines?: string[];
  reviewed?: boolean;
}

export interface ValidationIssue {
  field: string;
  message: string;
  severity: 'error' | 'warning';
}

export interface ParsedLabelResult {
  receiver_name: string;
  receiver_telephone: string;
  receiver_address: string;
  receiver_subdistrict: string;
  receiver_district_state: string;
  receiver_province_city: string;
  receiver_postalcode: string;
  addressConfidence: 'exact' | 'fuzzy' | 'missing';
  addressCandidates?: MasterAddressItem[];
  warnings?: string[];
  weakLines?: string[];
  isCod: boolean;
  cod_amount: string;
  cod_item_name: string;
  cod_item_value?: string;
  cod_item_size?: string;
  cod_item_qty?: string;
  cod_item_color?: string;
  cod_item_volume?: string;
  tracking_number: string;
  rawText: string;
  notes: string[];
}
