import {
  AircraftCategory,
  AircraftState,
  ProviderHealth,
  TrackPoint,
} from '../../src/types/aviation.ts';

export interface ViewportQuery {
  lat: number;
  lon: number;
  radiusNm: number;
  lamin: number;
  lomin: number;
  lamax: number;
  lomax: number;
}

export interface AircraftDataProvider {
  readonly id: 'adsb.lol' | 'adsb.fi' | 'opensky';
  fetchByViewport(query: ViewportQuery): Promise<AircraftState[]>;
  fetchByHex(icao24: string): Promise<AircraftState | null>;
  fetchByQuery(query: string): Promise<AircraftState[]>;
  fetchTrack?(icao24: string): Promise<TrackPoint[]>;
  getHealth(): ProviderHealth;
}

const HELICOPTER_TYPES = new Set([
  'R22', 'R44', 'R66', 'B06', 'B206', 'B407', 'B412', 'B429', 'B430', 'B505',
  'EC20', 'EC30', 'EC35', 'EC45', 'EC55', 'EC75', 'H125', 'H130', 'H135',
  'H145', 'H155', 'H160', 'H175', 'H215', 'H225', 'AS50', 'AS55', 'AS65',
  'AW09', 'AW39', 'AW69', 'AW89', 'S76', 'S92', 'S61', 'S70', 'H60', 'UH60',
  'MH60', 'MD50', 'MD52', 'MD60', 'MD90', 'BK17', 'CH47', 'H47', 'V22',
]);

const CARGO_PREFIXES = [
  'FDX', 'UPS', 'GTI', 'ABX', 'ATN', 'CLX', 'GEC', 'BOX', 'CKS', 'K4',
  'PAC', 'SQC', 'DHL', 'BCS', 'TAY', 'NCR', 'MPH', 'KZR', 'CJT', 'AZG',
  'VDA', 'ADB', 'SOO', 'KAL', 'EVA', 'NCA',
];

const CARGO_TYPES = new Set([
  'B74F', 'B748', 'B744', 'B77F', 'B77L', 'B76F', 'B75F', 'MD11', 'A306',
  'A30B', 'A33F', 'B73F', 'DC10', 'AN12', 'AN24', 'IL76', 'C130', 'C17',
]);

const PRIVATE_GA_TYPES = new Set([
  'C152', 'C172', 'C182', 'C206', 'C208', 'C210', 'C25A', 'C25B', 'C25C',
  'C510', 'C525', 'C550', 'C560', 'C56X', 'C650', 'C680', 'C700', 'C750',
  'PA28', 'PA32', 'PA34', 'PA44', 'PA46', 'SR20', 'SR22', 'DA40', 'DA42',
  'DA62', 'BE36', 'BE58', 'BE9L', 'BE20', 'BE30', 'BE35', 'BE40', 'PC12',
  'PC24', 'TBM7', 'TBM8', 'TBM9', 'GLF4', 'GLF5', 'GLF6', 'G550', 'G650',
  'G280', 'GLEX', 'GL5T', 'GL7T', 'CL30', 'CL35', 'CL60', 'FA50', 'FA7X',
  'FA8X', 'F900', 'F2TH', 'LJ35', 'LJ45', 'LJ60', 'LJ75', 'HDJT', 'EA50',
  'E50P', 'E55P', 'PRM1', 'SF50', 'P28A', 'M20P', 'RV7', 'RV10',
]);

const AIRLINE_OPERATORS: Record<string, string> = {
  AAL: 'American Airlines',
  DAL: 'Delta Air Lines',
  UAL: 'United Airlines',
  SWA: 'Southwest Airlines',
  JBU: 'JetBlue Airways',
  ASA: 'Alaska Airlines',
  FFT: 'Frontier Airlines',
  NKS: 'Spirit Airlines',
  ACA: 'Air Canada',
  WJA: 'WestJet',
  BAW: 'British Airways',
  DLH: 'Lufthansa',
  AFR: 'Air France',
  KLM: 'KLM Royal Dutch Airlines',
  RYR: 'Ryanair',
  EZY: 'easyJet',
  IBE: 'Iberia',
  SWR: 'SWISS',
  AUA: 'Austrian Airlines',
  SAS: 'Scandinavian Airlines',
  FIN: 'Finnair',
  TAP: 'TAP Air Portugal',
  THY: 'Turkish Airlines',
  UAE: 'Emirates',
  QTR: 'Qatar Airways',
  ETD: 'Etihad Airways',
  SVA: 'Saudia',
  SIA: 'Singapore Airlines',
  CPA: 'Cathay Pacific',
  ANA: 'All Nippon Airways',
  JAL: 'Japan Airlines',
  QFA: 'Qantas',
  ANZ: 'Air New Zealand',
  LAN: 'LATAM Airlines',
  AVA: 'Avianca',
  AMX: 'Aeromexico',
  FDX: 'FedEx Express',
  UPS: 'UPS Airlines',
  GTI: 'Atlas Air',
  CLX: 'Cargolux',
  DHL: 'DHL Air',
  BCS: 'European Air Transport',
  ABX: 'ABX Air',
  SKW: 'SkyWest Airlines',
  ENY: 'Envoy Air',
  RPA: 'Republic Airways',
  JZA: 'Jazz Aviation',
};

export function resolveOperatorFromCallsign(
  callsign: string | null
): string | null {
  if (!callsign) return null;
  const clean = callsign.trim().toUpperCase();
  const match = clean.match(/^([A-Z]{3})\d/);
  if (!match) return null;
  return AIRLINE_OPERATORS[match[1]] ?? null;
}

export function classifyAircraft(params: {
  emitterCategory: string | null;
  aircraftType: string | null;
  callsign: string | null;
}): AircraftCategory {
  const cat = params.emitterCategory?.toUpperCase() || '';
  const type = params.aircraftType?.toUpperCase() || '';
  const cs = params.callsign?.trim().toUpperCase() || '';

  if (cat === 'A7' || HELICOPTER_TYPES.has(type)) {
    return 'helicopter';
  }

  const csPrefix = cs.slice(0, 3);
  if (
    CARGO_PREFIXES.some((p) => cs.startsWith(p)) ||
    CARGO_TYPES.has(type)
  ) {
    return 'cargo';
  }

  const isAirlineCallsign = /^[A-Z]{3}\d{1,4}[A-Z]?$/.test(cs);
  if (isAirlineCallsign || ['A3', 'A4', 'A5'].includes(cat)) {
    if (!PRIVATE_GA_TYPES.has(type)) {
      return 'commercial';
    }
  }

  if (
    ['A1', 'A2'].includes(cat) ||
    PRIVATE_GA_TYPES.has(type) ||
    /^[NCGD]-?[A-Z0-9]{2,5}$/.test(cs) ||
    (cs.startsWith('N') && /^N\d{1,5}[A-Z]{0,2}$/.test(cs))
  ) {
    return 'private';
  }

  if (AIRLINE_OPERATORS[csPrefix]) {
    return 'commercial';
  }

  return 'other';
}

export async function fetchJsonWithTimeout<T>(
  url: string,
  init: RequestInit = {},
  timeoutMs = 8000
): Promise<{ ok: boolean; status: number; data?: T; retryAfter?: number }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      ...init,
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'flightradar247/1.0 (+https://flightradar247.vercel.app)',
        ...(init.headers || {}),
      },
    });
    if (response.status === 429) {
      const retryHeader = response.headers.get('retry-after');
      const retryAfter = retryHeader ? parseInt(retryHeader, 10) || 60 : 60;
      return { ok: false, status: 429, retryAfter };
    }
    if (!response.ok) {
      return { ok: false, status: response.status };
    }
    const data = (await response.json()) as T;
    return { ok: true, status: response.status, data };
  } finally {
    clearTimeout(timer);
  }
}
