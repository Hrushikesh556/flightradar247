import { z } from 'zod';
import {
  AircraftState,
  ProviderHealth,
  VerifiedRoute,
} from '../../src/types/aviation.ts';
import {
  AircraftDataProvider,
  ViewportQuery,
  classifyAircraft,
  fetchJsonWithTimeout,
  resolveOperatorFromCallsign,
} from './types.ts';

const adsbAircraftSchema = z.object({
  hex: z.string(),
  flight: z.string().optional().nullable(),
  r: z.string().optional().nullable(),
  t: z.string().optional().nullable(),
  lat: z.number().min(-90).max(90).optional(),
  lon: z.number().min(-180).max(180).optional(),
  alt_baro: z.union([z.number(), z.literal('ground')]).optional().nullable(),
  alt_geom: z.number().optional().nullable(),
  gs: z.number().optional().nullable(),
  track: z.number().optional().nullable(),
  true_heading: z.number().optional().nullable(),
  mag_heading: z.number().optional().nullable(),
  baro_rate: z.number().optional().nullable(),
  geom_rate: z.number().optional().nullable(),
  squawk: z.string().optional().nullable(),
  category: z.string().optional().nullable(),
  seen: z.number().optional().nullable(),
  seen_pos: z.number().optional().nullable(),
  ownOp: z.string().optional().nullable(),
  desc: z.string().optional().nullable(),
  ias: z.number().optional().nullable(),
  tas: z.number().optional().nullable(),
  mach: z.number().optional().nullable(),
  nav_altitude_mcp: z.number().optional().nullable(),
  nav_qnh: z.number().optional().nullable(),
  oat: z.number().optional().nullable(),
  wd: z.number().optional().nullable(),
  ws: z.number().optional().nullable(),
});

const adsbResponseSchema = z.object({
  ac: z.array(adsbAircraftSchema).optional().default([]),
  now: z.number().optional(),
  total: z.number().optional(),
});

const adsbRoutesetSchema = z.array(
  z.object({
    callsign: z.string().optional(),
    airport_codes: z.string().optional(),
    _airports: z
      .array(
        z.object({
          icao: z.string().optional().nullable(),
          iata: z.string().optional().nullable(),
          name: z.string().optional().nullable(),
          lat: z.number().optional().nullable(),
          lon: z.number().optional().nullable(),
          countryiso2: z.string().optional().nullable(),
          location: z.string().optional().nullable(),
        })
      )
      .optional(),
  })
);

function normalizeAdsbAircraft(
  raw: z.infer<typeof adsbAircraftSchema>,
  nowMs: number
): AircraftState | null {
  if (typeof raw.lat !== 'number' || typeof raw.lon !== 'number') {
    return null;
  }
  const icao24 = raw.hex.trim().toLowerCase();
  if (!/^[a-f0-9~]{4,8}$/i.test(icao24) || icao24.startsWith('~')) {
    return null;
  }

  const callsign = raw.flight ? raw.flight.trim().toUpperCase() || null : null;
  const onGround = raw.alt_baro === 'ground';
  const altitudeFt =
    typeof raw.alt_baro === 'number'
      ? Math.round(raw.alt_baro)
      : typeof raw.alt_geom === 'number'
      ? Math.round(raw.alt_geom)
      : onGround
      ? 0
      : null;

  const headingDeg =
    typeof raw.track === 'number'
      ? Math.round(raw.track)
      : typeof raw.true_heading === 'number'
      ? Math.round(raw.true_heading)
      : typeof raw.mag_heading === 'number'
      ? Math.round(raw.mag_heading)
      : null;

  const verticalRateFpm =
    typeof raw.baro_rate === 'number'
      ? Math.round(raw.baro_rate)
      : typeof raw.geom_rate === 'number'
      ? Math.round(raw.geom_rate)
      : null;

  const seenSeconds =
    typeof raw.seen_pos === 'number'
      ? Math.max(0, Math.round(raw.seen_pos))
      : typeof raw.seen === 'number'
      ? Math.max(0, Math.round(raw.seen))
      : 0;

  const aircraftType = raw.t ? raw.t.trim().toUpperCase() || null : null;
  const emitterCategory = raw.category ? raw.category.trim().toUpperCase() : null;
  const operator =
    (raw.ownOp ? raw.ownOp.trim() : null) || resolveOperatorFromCallsign(callsign);

  return {
    icao24,
    callsign,
    registration: raw.r ? raw.r.trim().toUpperCase() || null : null,
    aircraftType,
    aircraftDescription: raw.desc ? raw.desc.trim() || null : null,
    operator,
    latitude: raw.lat,
    longitude: raw.lon,
    altitudeFt,
    geometricAltitudeFt:
      typeof raw.alt_geom === 'number' ? Math.round(raw.alt_geom) : null,
    selectedAltitudeFt:
      typeof raw.nav_altitude_mcp === 'number'
        ? Math.round(raw.nav_altitude_mcp)
        : null,
    groundSpeedKts:
      typeof raw.gs === 'number' ? Math.round(raw.gs) : null,
    indicatedAirspeedKts:
      typeof raw.ias === 'number' ? Math.round(raw.ias) : null,
    trueAirspeedKts:
      typeof raw.tas === 'number' ? Math.round(raw.tas) : null,
    mach:
      typeof raw.mach === 'number' ? Number(raw.mach.toFixed(3)) : null,
    headingDeg,
    verticalRateFpm,
    barometricQnhHpa:
      typeof raw.nav_qnh === 'number' ? Number(raw.nav_qnh.toFixed(1)) : null,
    outsideAirTempC:
      typeof raw.oat === 'number' ? Math.round(raw.oat) : null,
    windDirectionDeg:
      typeof raw.wd === 'number' ? Math.round(raw.wd) : null,
    windSpeedKts:
      typeof raw.ws === 'number' ? Math.round(raw.ws) : null,
    squawk: raw.squawk ? raw.squawk.trim() : null,
    onGround,
    emitterCategory,
    aircraftClass: classifyAircraft({
      emitterCategory,
      aircraftType,
      callsign,
    }),
    lastObservedAt: new Date(nowMs - seenSeconds * 1000).toISOString(),
    seenSeconds,
    provider: 'adsb.lol',
  };
}

export class AdsbLolProvider implements AircraftDataProvider {
  readonly id = 'adsb.lol' as const;
  private status: ProviderHealth['status'] = 'operational';
  private lastSuccessAt: string | null = null;
  private lastLatencyMs: number | null = null;
  private lastError: string | null = null;
  private rateLimitUntil = 0;
  private lastRequestAt = 0;
  private queue: Promise<void> = Promise.resolve();

  private isRateLimited(): boolean {
    return Date.now() < this.rateLimitUntil;
  }

  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(async () => {
      const waitMs = Math.max(0, 1600 - (Date.now() - this.lastRequestAt));
      if (waitMs > 0) {
        await new Promise((r) => setTimeout(r, waitMs));
      }
      this.lastRequestAt = Date.now();
      return fn();
    });
    this.queue = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  }

  private async requestAndParse(url: string): Promise<AircraftState[]> {
    if (this.isRateLimited()) {
      throw new Error('ADSB.lol rate limit cooldown active');
    }

    return this.enqueue(async () => {
      if (this.isRateLimited()) {
        throw new Error('ADSB.lol rate limit cooldown active');
      }

      const start = Date.now();
      const res = await fetchJsonWithTimeout<unknown>(url, {}, 8500);
      const latency = Date.now() - start;

      if (res.status === 429) {
        this.status = 'rate_limited';
        this.rateLimitUntil = Date.now() + (res.retryAfter || 10) * 1000;
        this.lastError = 'HTTP 429 Too Many Requests';
        throw new Error(this.lastError);
      }

      if (!res.ok || !res.data) {
        this.status = 'degraded';
        this.lastError = `HTTP ${res.status}`;
        throw new Error(`ADSB.lol returned status ${res.status}`);
      }

      const parsed = adsbResponseSchema.safeParse(res.data);
      if (!parsed.success) {
        this.status = 'degraded';
        this.lastError = 'Invalid ADSB.lol response payload';
        throw new Error(this.lastError);
      }

      const nowMs = Date.now();
      this.status = 'operational';
      this.lastSuccessAt = new Date(nowMs).toISOString();
      this.lastLatencyMs = latency;
      this.lastError = null;

      const results: AircraftState[] = [];
      for (const item of parsed.data.ac) {
        const normalized = normalizeAdsbAircraft(item, nowMs);
        if (normalized) {
          results.push(normalized);
        }
      }
      return results;
    });
  }

  async fetchByViewport(query: ViewportQuery): Promise<AircraftState[]> {
    const dist = Math.min(250, Math.max(25, Math.round(query.radiusNm)));
    const lat = Number(query.lat.toFixed(3));
    const lon = Number(query.lon.toFixed(3));
    return this.requestAndParse(
      `https://api.adsb.lol/v2/lat/${lat}/lon/${lon}/dist/${dist}`
    );
  }

  async fetchByHex(icao24: string): Promise<AircraftState | null> {
    const clean = encodeURIComponent(icao24.trim().toLowerCase());
    const list = await this.requestAndParse(
      `https://api.adsb.lol/v2/hex/${clean}`
    );
    return list[0] ?? null;
  }

  async fetchByQuery(query: string): Promise<AircraftState[]> {
    const clean = query.trim().toUpperCase();
    if (!clean) return [];

    if (/^[A-F0-9]{6}$/i.test(clean)) {
      const byHex = await this.fetchByHex(clean).catch(() => null);
      if (byHex) return [byHex];
    }

    const [byCallsign, byReg] = await Promise.all([
      this.requestAndParse(
        `https://api.adsb.lol/v2/callsign/${encodeURIComponent(clean)}`
      ).catch(() => []),
      this.requestAndParse(
        `https://api.adsb.lol/v2/reg/${encodeURIComponent(clean)}`
      ).catch(() => []),
    ]);

    const dedup = new Map<string, AircraftState>();
    for (const ac of [...byCallsign, ...byReg]) {
      dedup.set(ac.icao24, ac);
    }
    return Array.from(dedup.values());
  }

  async fetchVerifiedRoute(
    callsign: string,
    lat: number,
    lon: number
  ): Promise<VerifiedRoute | null> {
    if (!callsign || this.isRateLimited()) return null;
    try {
      const res = await fetchJsonWithTimeout<unknown>(
        'https://api.adsb.lol/api/0/routeset',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            planes: [{ callsign: callsign.trim().toUpperCase(), lat, lng: lon }],
          }),
        },
        6000
      );
      if (!res.ok || !res.data) return null;
      const parsed = adsbRoutesetSchema.safeParse(res.data);
      if (!parsed.success || !parsed.data[0]) return null;
      const entry = parsed.data[0];
      const airports = (entry._airports || [])
        .filter((a) => typeof a.lat === 'number' && typeof a.lon === 'number')
        .map((a) => ({
          ident: a.icao || a.iata || 'UNKNOWN',
          icaoCode: a.icao || null,
          iataCode: a.iata || null,
          name: a.name || a.icao || a.iata || 'Unknown Airport',
          type: 'airport',
          latitude: a.lat as number,
          longitude: a.lon as number,
          elevationFt: null,
          isoCountry: a.countryiso2 || null,
          municipality: a.location || null,
        }));
      if (airports.length === 0) return null;
      return {
        callsign: callsign.trim().toUpperCase(),
        origin: airports[0] ?? null,
        destination: airports.length > 1 ? airports[airports.length - 1] : null,
        waypoints: airports,
        source: 'adsb.lol',
      };
    } catch {
      return null;
    }
  }

  getHealth(): ProviderHealth {
    if (this.isRateLimited()) {
      this.status = 'rate_limited';
    }
    return {
      id: 'adsb.lol',
      name: 'ADSB.lol Open ADS-B',
      status: this.status,
      lastSuccessAt: this.lastSuccessAt,
      lastLatencyMs: this.lastLatencyMs,
      lastError: this.lastError,
      license: 'Open Database License (ODbL v1.0)',
      attributionUrl: 'https://www.adsb.lol/docs/open-data/api',
    };
  }
}
