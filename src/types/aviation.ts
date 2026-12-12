export type AircraftCategory =
  | 'commercial'
  | 'cargo'
  | 'private'
  | 'helicopter'
  | 'other';

export interface AircraftState {
  icao24: string;
  callsign: string | null;
  registration: string | null;
  aircraftType: string | null;
  aircraftDescription?: string | null;
  manufacturer?: string | null;
  registeredOwner?: string | null;
  operator: string | null;
  latitude: number;
  longitude: number;
  altitudeFt: number | null;
  geometricAltitudeFt?: number | null;
  selectedAltitudeFt?: number | null;
  groundSpeedKts: number | null;
  indicatedAirspeedKts?: number | null;
  trueAirspeedKts?: number | null;
  mach?: number | null;
  headingDeg: number | null;
  verticalRateFpm: number | null;
  barometricQnhHpa?: number | null;
  outsideAirTempC?: number | null;
  windDirectionDeg?: number | null;
  windSpeedKts?: number | null;
  squawk: string | null;
  onGround: boolean;
  emitterCategory: string | null;
  aircraftClass: AircraftCategory;
  lastObservedAt: string;
  seenSeconds: number;
  provider: 'adsb.lol' | 'adsb.fi' | 'opensky';
  originIcao?: string | null;
  destinationIcao?: string | null;
}

export interface AircraftPhoto {
  imageUrl: string;
  thumbnailUrl: string | null;
  link: string;
  photographer: string | null;
  source: 'planespotters.net' | 'airport-data.com';
}

export interface FlightProgressInfo {
  totalDistanceNm: number | null;
  flownDistanceNm: number | null;
  remainingDistanceNm: number | null;
  progressPercent: number | null;
  estimatedRemainingMinutes: number | null;
  estimatedArrivalUtc: string | null;
  observedDurationMinutes: number | null;
  observedStartUtc: string | null;
}

export interface TrackPoint {
  latitude: number;
  longitude: number;
  altitudeFt: number | null;
  groundSpeedKts: number | null;
  headingDeg: number | null;
  observedAt: string;
  provider: string;
}

export interface AirportSummary {
  ident: string;
  icaoCode: string | null;
  iataCode: string | null;
  name: string;
  type: string;
  latitude: number;
  longitude: number;
  elevationFt: number | null;
  isoCountry: string | null;
  municipality: string | null;
}

export interface VerifiedRoute {
  callsign: string;
  origin: AirportSummary | null;
  destination: AirportSummary | null;
  waypoints: AirportSummary[];
  source: 'adsb.lol' | 'aviationstack' | 'hexdb.io';
  scheduledDeparture?: string | null;
  actualDeparture?: string | null;
  scheduledArrival?: string | null;
  estimatedArrival?: string | null;
  departureTerminal?: string | null;
  departureGate?: string | null;
  arrivalTerminal?: string | null;
  arrivalGate?: string | null;
  flightStatus?: string | null;
}

export interface ProviderHealth {
  id: string;
  name: string;
  status:
    | 'operational'
    | 'degraded'
    | 'rate_limited'
    | 'offline'
    | 'unconfigured';
  lastSuccessAt: string | null;
  lastLatencyMs: number | null;
  lastError: string | null;
  license: string;
  attributionUrl: string;
}

export interface RadarStats {
  visibleCount: number;
  trackedGlobalCount: number;
  airportsCount: number;
  freshnessSeconds: number | null;
  snapshotTimestamp: string;
  cacheBackend: 'upstash-redis' | 'memory';
  providers: ProviderHealth[];
}

export interface AircraftFilters {
  categories: AircraftCategory[];
  status: 'all' | 'airborne' | 'ground';
  minAltitudeFt: number;
  maxAltitudeFt: number;
  minSpeedKts: number;
  maxSpeedKts: number;
  operatorQuery: string;
}

export interface SavedFlightRecord {
  id: number;
  icao24: string;
  callsign: string | null;
  registration: string | null;
  aircraftType: string | null;
  originIcao: string | null;
  destinationIcao: string | null;
  notes: string | null;
  isFavorite: boolean;
  createdAt: string;
}

export interface SavedSearchRecord {
  id: number;
  label: string;
  query: string;
  filtersJson: string | null;
  createdAt: string;
}

export interface UserPreferencesRecord {
  altitudeUnit: 'ft' | 'm';
  speedUnit: 'kts' | 'kmh' | 'mph';
  refreshIntervalSec: number;
  showAirportMarkers: boolean;
  showTrackLines: boolean;
  defaultLat: number;
  defaultLon: number;
  defaultZoom: number;
}
