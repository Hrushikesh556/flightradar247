import { z } from 'zod';
import {
  AircraftState,
  ProviderHealth,
  TrackPoint,
} from '../../src/types/aviation.ts';
import {
  AircraftDataProvider,
  ViewportQuery,
  classifyAircraft,
  fetchJsonWithTimeout,
  resolveOperatorFromCallsign,
} from './types.ts';

const openSkyResponseSchema = z.object({
  time: z.number(),
  states: z.array(z.array(z.unknown())).nullable(),
});

const openSkyTrackSchema = z.object({
  icao24: z.string(),
  callsign: z.string().nullable().optional(),
  path: z.array(z.array(z.unknown())).optional().default([]),
});

export class OpenSkyProvider implements AircraftDataProvider {
  readonly id = 'opensky' as const;
  private status: ProviderHealth['status'] = 'operational';
  private lastSuccessAt: string | null = null;
  private lastLatencyMs: number | null = null;
  private lastError: string | null = null;
  private rateLimitUntil = 0;
  private networkCooldownUntil = 0;
  private cachedToken: { token: string; expiresAt: number } | null = null;

  private resolveCredentials(): { clientId: string; clientSecret: string } | null {
    if (process.env.OPENSKY_CLIENT_ID && process.env.OPENSKY_CLIENT_SECRET) {
      return {
        clientId: process.env.OPENSKY_CLIENT_ID,
        clientSecret: process.env.OPENSKY_CLIENT_SECRET,
      };
    }
    if (process.env.OPENSKY_CREDENTIALS_JSON) {
      try {
        const parsed = JSON.parse(process.env.OPENSKY_CREDENTIALS_JSON) as {
          clientId?: string;
          clientSecret?: string;
        };
        if (parsed.clientId && parsed.clientSecret) {
          return {
            clientId: parsed.clientId,
            clientSecret: parsed.clientSecret,
          };
        }
      } catch {
        console.warn('Invalid OPENSKY_CREDENTIALS_JSON format');
      }
    }
    return null;
  }

  isTemporarilyUnavailable(): boolean {
    const now = Date.now();
    return now < this.rateLimitUntil || now < this.networkCooldownUntil;
  }

  private async getAuthHeaders(): Promise<Record<string, string>> {
    const creds = this.resolveCredentials();
    if (!creds || Date.now() < this.networkCooldownUntil) return {};
    const { clientId, clientSecret } = creds;

    if (this.cachedToken && this.cachedToken.expiresAt > Date.now() + 30000) {
      return { Authorization: `Bearer ${this.cachedToken.token}` };
    }

    try {
      const body = new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: clientId,
        client_secret: clientSecret,
      });
      const res = await fetch(
        'https://auth.opensky-network.org/auth/realms/opensky-network/protocol/openid-connect/token',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body,
          signal: AbortSignal.timeout(2500),
        }
      );
      if (res.ok) {
        const json = (await res.json()) as {
          access_token?: string;
          expires_in?: number;
        };
        if (json.access_token) {
          this.cachedToken = {
            token: json.access_token,
            expiresAt: Date.now() + (json.expires_in || 1500) * 1000,
          };
          return { Authorization: `Bearer ${this.cachedToken.token}` };
        }
      }
    } catch {
      this.networkCooldownUntil = Date.now() + 120_000;
      this.status = 'degraded';
      this.lastError = 'Upstream auth timeout';
    }
    return {};
  }

  private normalizeStateRow(row: unknown[], nowSec: number): AircraftState | null {
    const icao24 = typeof row[0] === 'string' ? row[0].trim().toLowerCase() : '';
    const lon = typeof row[5] === 'number' ? row[5] : null;
    const lat = typeof row[6] === 'number' ? row[6] : null;
    if (!icao24 || lat === null || lon === null) return null;
    if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;

    const callsign =
      typeof row[1] === 'string' ? row[1].trim().toUpperCase() || null : null;
    const lastContact = typeof row[4] === 'number' ? row[4] : nowSec;
    const baroAltM = typeof row[7] === 'number' ? row[7] : null;
    const geoAltM = typeof row[13] === 'number' ? row[13] : null;
    const onGround = Boolean(row[8]);
    const velocityMs = typeof row[9] === 'number' ? row[9] : null;
    const trueTrack = typeof row[10] === 'number' ? row[10] : null;
    const verticalRateMs = typeof row[11] === 'number' ? row[11] : null;
    const squawk = typeof row[14] === 'string' ? row[14].trim() : null;
    const catCode = typeof row[17] === 'number' ? row[17] : null;

    const altMeters = baroAltM ?? geoAltM;
    const altitudeFt =
      altMeters !== null ? Math.round(altMeters * 3.28084) : onGround ? 0 : null;
    const emitterCategory =
      catCode === 8 ? 'A7' : catCode !== null ? `OS${catCode}` : null;

    return {
      icao24,
      callsign,
      registration: null,
      aircraftType: null,
      operator: resolveOperatorFromCallsign(callsign),
      latitude: lat,
      longitude: lon,
      altitudeFt,
      groundSpeedKts:
        velocityMs !== null ? Math.round(velocityMs * 1.94384) : null,
      headingDeg: trueTrack !== null ? Math.round(trueTrack) : null,
      verticalRateFpm:
        verticalRateMs !== null ? Math.round(verticalRateMs * 196.85) : null,
      squawk,
      onGround,
      emitterCategory,
      aircraftClass: classifyAircraft({
        emitterCategory,
        aircraftType: null,
        callsign,
      }),
      lastObservedAt: new Date(lastContact * 1000).toISOString(),
      seenSeconds: Math.max(0, Math.round(nowSec - lastContact)),
      provider: 'opensky',
    };
  }

  private async fetchStatesUrl(url: string): Promise<AircraftState[]> {
    if (this.isTemporarilyUnavailable()) {
      throw new Error('OpenSky cooldown active');
    }

    const start = Date.now();
    const headers = await this.getAuthHeaders();
    if (Date.now() < this.networkCooldownUntil) {
      throw new Error('OpenSky upstream unreachable');
    }

    let res;
    try {
      res = await fetchJsonWithTimeout<unknown>(url, { headers }, 3500);
    } catch {
      this.status = 'degraded';
      this.networkCooldownUntil = Date.now() + 120_000;
      this.lastError = 'Upstream timeout';
      throw new Error(this.lastError);
    }
    const latency = Date.now() - start;

    if (res.status === 429) {
      this.status = 'rate_limited';
      this.rateLimitUntil = Date.now() + (res.retryAfter || 60) * 1000;
      this.lastError = 'HTTP 429 Rate Limit Exceeded';
      throw new Error(this.lastError);
    }

    if (!res.ok || !res.data) {
      this.status = 'degraded';
      this.lastError = `HTTP ${res.status}`;
      throw new Error(`OpenSky returned status ${res.status}`);
    }

    const parsed = openSkyResponseSchema.safeParse(res.data);
    if (!parsed.success) {
      this.status = 'degraded';
      this.lastError = 'Invalid OpenSky response';
      throw new Error(this.lastError);
    }

    this.status = 'operational';
    this.lastSuccessAt = new Date().toISOString();
    this.lastLatencyMs = latency;
    this.lastError = null;

    const states = parsed.data.states || [];
    const results: AircraftState[] = [];
    for (const row of states) {
      const item = this.normalizeStateRow(row, parsed.data.time);
      if (item) results.push(item);
    }
    return results;
  }

  async fetchByViewport(query: ViewportQuery): Promise<AircraftState[]> {
    const lamin = Math.max(-90, query.lamin).toFixed(3);
    const lomin = Math.max(-180, query.lomin).toFixed(3);
    const lamax = Math.min(90, query.lamax).toFixed(3);
    const lomax = Math.min(180, query.lomax).toFixed(3);
    return this.fetchStatesUrl(
      `https://opensky-network.org/api/states/all?lamin=${lamin}&lomin=${lomin}&lamax=${lamax}&lomax=${lomax}`
    );
  }

  async fetchByHex(icao24: string): Promise<AircraftState | null> {
    const clean = encodeURIComponent(icao24.trim().toLowerCase());
    const list = await this.fetchStatesUrl(
      `https://opensky-network.org/api/states/all?icao24=${clean}`
    );
    return list[0] ?? null;
  }

  async fetchByQuery(_query: string): Promise<AircraftState[]> {
    return [];
  }

  async fetchTrack(icao24: string): Promise<TrackPoint[]> {
    if (this.isTemporarilyUnavailable()) return [];
    try {
      const headers = await this.getAuthHeaders();
      if (this.isTemporarilyUnavailable()) return [];
      const clean = encodeURIComponent(icao24.trim().toLowerCase());
      const res = await fetchJsonWithTimeout<unknown>(
        `https://opensky-network.org/api/tracks/all?icao24=${clean}&time=0`,
        { headers },
        3000
      );
      if (!res.ok || !res.data) return [];
      const parsed = openSkyTrackSchema.safeParse(res.data);
      if (!parsed.success) return [];

      return parsed.data.path
        .map((pt): TrackPoint | null => {
          const ts = typeof pt[0] === 'number' ? pt[0] : null;
          const lat = typeof pt[1] === 'number' ? pt[1] : null;
          const lon = typeof pt[2] === 'number' ? pt[2] : null;
          const altM = typeof pt[3] === 'number' ? pt[3] : null;
          const heading = typeof pt[4] === 'number' ? pt[4] : null;
          if (ts === null || lat === null || lon === null) return null;
          return {
            latitude: lat,
            longitude: lon,
            altitudeFt: altM !== null ? Math.round(altM * 3.28084) : null,
            groundSpeedKts: null,
            headingDeg: heading !== null ? Math.round(heading) : null,
            observedAt: new Date(ts * 1000).toISOString(),
            provider: 'opensky',
          };
        })
        .filter((x): x is TrackPoint => x !== null);
    } catch {
      this.networkCooldownUntil = Date.now() + 120_000;
      this.status = 'degraded';
      this.lastError = 'Track upstream timeout';
      return [];
    }
  }

  getHealth(): ProviderHealth {
    if (Date.now() < this.rateLimitUntil) {
      this.status = 'rate_limited';
    }
    return {
      id: 'opensky',
      name: 'OpenSky Network',
      status: this.status,
      lastSuccessAt: this.lastSuccessAt,
      lastLatencyMs: this.lastLatencyMs,
      lastError: this.lastError,
      license: 'Non-Commercial Research & Personal Use License',
      attributionUrl: 'https://openskynetwork.github.io/opensky-api/',
    };
  }
}
