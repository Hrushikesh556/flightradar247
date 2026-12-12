import { AirportSummary, ProviderHealth } from '../../src/types/aviation.ts';

const OURAIRPORTS_CSV_URLS = [
  'https://davidmegginson.github.io/ourairports-data/airports.csv',
  'https://raw.githubusercontent.com/davidmegginson/ourairports-data/main/airports.csv',
];

function parseCsvLine(line: string): string[] {
  const fields: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      fields.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  fields.push(current);
  return fields;
}

export function haversineNm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 3440.065; // Earth radius in nautical miles
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export function bearingDeg(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const toDeg = (rad: number) => (rad * 180) / Math.PI;
  const y = Math.sin(toRad(lon2 - lon1)) * Math.cos(toRad(lat2));
  const x =
    Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) -
    Math.sin(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.cos(toRad(lon2 - lon1));
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

export function angleDiffDeg(a: number, b: number): number {
  const diff = Math.abs(a - b) % 360;
  return diff > 180 ? 360 - diff : diff;
}

class AirportService {
  private airports: AirportSummary[] = [];
  private byCode = new Map<string, AirportSummary>();
  private loadingPromise: Promise<void> | null = null;
  private lastLoadedAt: string | null = null;
  private lastLatencyMs: number | null = null;
  private lastError: string | null = null;
  private status: ProviderHealth['status'] = 'operational';

  async ensureLoaded(): Promise<void> {
    if (this.airports.length > 0) return;
    if (this.loadingPromise) {
      await this.loadingPromise;
      return;
    }

    this.loadingPromise = this.loadInternal().finally(() => {
      this.loadingPromise = null;
    });
    await this.loadingPromise;
  }

  private indexAirports(list: AirportSummary[]) {
    this.airports = list;
    this.byCode.clear();
    for (const ap of list) {
      if (ap.ident) this.byCode.set(ap.ident.toUpperCase(), ap);
      if (ap.icaoCode) this.byCode.set(ap.icaoCode.toUpperCase(), ap);
      if (ap.iataCode) this.byCode.set(ap.iataCode.toUpperCase(), ap);
    }
  }

  private async loadInternal(): Promise<void> {
    // Fetch live OurAirports global CSV into memory
    const start = Date.now();
    for (const url of OURAIRPORTS_CSV_URLS) {
      try {
        const res = await fetch(url, {
          headers: { 'User-Agent': 'flightradar247/1.0' },
          signal: AbortSignal.timeout(15000),
        });
        if (!res.ok) continue;

        const csvText = await res.text();
        const lines = csvText.split(/\r?\n/);
        if (lines.length < 2) continue;

        const header = parseCsvLine(lines[0]);
        const idx = (name: string) => header.indexOf(name);
        const iIdent = idx('ident');
        const iType = idx('type');
        const iName = idx('name');
        const iLat = idx('latitude_deg');
        const iLon = idx('longitude_deg');
        const iElev = idx('elevation_ft');
        const iCountry = idx('iso_country');
        const iMuni = idx('municipality');
        const iGps = idx('gps_code');
        const iIata = idx('iata_code');
        const iIcao = idx('icao_code');

        const parsed: AirportSummary[] = [];
        for (let r = 1; r < lines.length; r += 1) {
          const line = lines[r];
          if (!line) continue;
          const cols = parseCsvLine(line);
          const type = cols[iType] || '';
          const iata = (cols[iIata] || '').trim().toUpperCase() || null;
          const icao =
            (cols[iIcao] || cols[iGps] || '').trim().toUpperCase() || null;

          // Include all large & medium airports, plus small airports with IATA codes
          if (
            type !== 'large_airport' &&
            type !== 'medium_airport' &&
            !(type === 'small_airport' && iata)
          ) {
            continue;
          }

          const lat = parseFloat(cols[iLat]);
          const lon = parseFloat(cols[iLon]);
          if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;

          const elev = parseInt(cols[iElev], 10);
          parsed.push({
            ident: (cols[iIdent] || '').trim().toUpperCase(),
            icaoCode: icao,
            iataCode: iata,
            name: (cols[iName] || '').trim(),
            type,
            latitude: lat,
            longitude: lon,
            elevationFt: Number.isFinite(elev) ? elev : null,
            isoCountry: (cols[iCountry] || '').trim() || null,
            municipality: (cols[iMuni] || '').trim() || null,
          });
        }

        if (parsed.length > 0) {
          this.indexAirports(parsed);
          this.lastLoadedAt = new Date().toISOString();
          this.lastLatencyMs = Date.now() - start;
          this.lastError = null;
          this.status = 'operational';
          return;
        }
      } catch (err) {
        this.lastError =
          err instanceof Error ? err.message : 'OurAirports fetch failed';
      }
    }

    if (this.airports.length === 0) {
      this.status = 'degraded';
    }
  }

  findByCode(code: string): AirportSummary | null {
    const clean = code.trim().toUpperCase();
    return this.byCode.get(clean) ?? null;
  }

  async getAirportsInBounds(
    lamin: number,
    lomin: number,
    lamax: number,
    lomax: number,
    limit = 200,
    majorOnly = false
  ): Promise<AirportSummary[]> {
    await this.ensureLoaded();
    const matches: AirportSummary[] = [];
    for (const ap of this.airports) {
      if (majorOnly && ap.type !== 'large_airport') continue;
      if (
        ap.latitude >= lamin &&
        ap.latitude <= lamax &&
        ap.longitude >= lomin &&
        ap.longitude <= lomax
      ) {
        matches.push(ap);
      }
    }

    // Prioritize large airports first, then medium with IATA
    matches.sort((a, b) => {
      const rank = (ap: AirportSummary) =>
        ap.type === 'large_airport'
          ? 0
          : ap.type === 'medium_airport' && ap.iataCode
          ? 1
          : 2;
      return rank(a) - rank(b);
    });

    return matches.slice(0, limit);
  }

  async searchAirports(query: string, limit = 20): Promise<AirportSummary[]> {
    await this.ensureLoaded();
    const q = query.trim().toLowerCase();
    if (!q) {
      return this.airports
        .filter((a) => a.type === 'large_airport')
        .slice(0, limit);
    }

    const qUpper = q.toUpperCase();
    const exact = this.byCode.get(qUpper);
    const scored: { airport: AirportSummary; score: number }[] = [];

    for (const ap of this.airports) {
      let score = 0;
      if (ap.iataCode === qUpper || ap.icaoCode === qUpper || ap.ident === qUpper) {
        score = 100;
      } else if (
        ap.iataCode?.startsWith(qUpper) ||
        ap.icaoCode?.startsWith(qUpper) ||
        ap.ident.startsWith(qUpper)
      ) {
        score = 80;
      } else if (ap.name.toLowerCase().includes(q)) {
        score = ap.type === 'large_airport' ? 70 : 50;
      } else if (ap.municipality?.toLowerCase().includes(q)) {
        score = ap.type === 'large_airport' ? 60 : 40;
      }

      if (score > 0) {
        if (ap.type === 'large_airport') score += 10;
        scored.push({ airport: ap, score });
      }
    }

    scored.sort((a, b) => b.score - a.score);
    const list = scored.slice(0, limit).map((s) => s.airport);
    if (exact && !list.some((a) => a.ident === exact.ident)) {
      list.unshift(exact);
    }
    return list.slice(0, limit);
  }

  getCount(): number {
    return this.airports.length;
  }

  getHealth(): ProviderHealth {
    return {
      id: 'ourairports',
      name: 'OurAirports Global Database',
      status: this.airports.length > 0 ? this.status : 'offline',
      lastSuccessAt: this.lastLoadedAt,
      lastLatencyMs: this.lastLatencyMs,
      lastError: this.lastError,
      license: 'Public Domain (CC0)',
      attributionUrl: 'https://ourairports.com/data/',
    };
  }
}

export const airportService = new AirportService();
