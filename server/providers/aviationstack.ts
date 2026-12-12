import { z } from 'zod';
import { ProviderHealth, VerifiedRoute } from '../../src/types/aviation.ts';
import { fetchJsonWithTimeout } from './types.ts';
import { airportService } from '../services/airports.ts';

const aviationstackSchema = z.object({
  data: z
    .array(
      z.object({
        flight_status: z.string().nullable().optional(),
        flight: z
          .object({
            icao: z.string().nullable().optional(),
            iata: z.string().nullable().optional(),
          })
          .optional(),
        departure: z
          .object({
            icao: z.string().nullable().optional(),
            iata: z.string().nullable().optional(),
            airport: z.string().nullable().optional(),
            terminal: z.string().nullable().optional(),
            gate: z.string().nullable().optional(),
            scheduled: z.string().nullable().optional(),
            actual: z.string().nullable().optional(),
          })
          .optional(),
        arrival: z
          .object({
            icao: z.string().nullable().optional(),
            iata: z.string().nullable().optional(),
            airport: z.string().nullable().optional(),
            terminal: z.string().nullable().optional(),
            gate: z.string().nullable().optional(),
            scheduled: z.string().nullable().optional(),
            estimated: z.string().nullable().optional(),
          })
          .optional(),
      })
    )
    .optional()
    .default([]),
});

export class AviationstackProvider {
  private lastSuccessAt: string | null = null;
  private lastLatencyMs: number | null = null;
  private lastError: string | null = null;
  private status: ProviderHealth['status'] = process.env.AVIATIONSTACK_API_KEY
    ? 'operational'
    : 'unconfigured';

  isConfigured(): boolean {
    return Boolean(process.env.AVIATIONSTACK_API_KEY);
  }

  async lookupFlightRoute(callsign: string): Promise<VerifiedRoute | null> {
    const apiKey = process.env.AVIATIONSTACK_API_KEY;
    if (!apiKey || !callsign) return null;

    const clean = callsign.trim().toUpperCase();
    try {
      const start = Date.now();
      const url = `http://api.aviationstack.com/v1/flights?access_key=${encodeURIComponent(
        apiKey
      )}&flight_icao=${encodeURIComponent(clean)}&limit=1`;
      const res = await fetchJsonWithTimeout<unknown>(url, {}, 6500);
      this.lastLatencyMs = Date.now() - start;

      if (res.status === 429) {
        this.status = 'rate_limited';
        this.lastError = 'HTTP 429 Quota/Rate Limit';
        return null;
      }

      if (!res.ok || !res.data) {
        this.status = 'degraded';
        this.lastError = `HTTP ${res.status}`;
        return null;
      }

      const parsed = aviationstackSchema.safeParse(res.data);
      if (!parsed.success || !parsed.data.data[0]) return null;

      this.status = 'operational';
      this.lastSuccessAt = new Date().toISOString();
      this.lastError = null;

      const flight = parsed.data.data[0];
      const depCode = flight.departure?.icao || flight.departure?.iata;
      const arrCode = flight.arrival?.icao || flight.arrival?.iata;
      const origin = depCode ? airportService.findByCode(depCode) : null;
      const destination = arrCode ? airportService.findByCode(arrCode) : null;

      if (!origin && !destination) return null;
      const waypoints = [origin, destination].filter(
        (x): x is NonNullable<typeof x> => x !== null
      );

      return {
        callsign: clean,
        origin,
        destination,
        waypoints,
        source: 'aviationstack',
        scheduledDeparture: flight.departure?.scheduled ?? null,
        actualDeparture: flight.departure?.actual ?? null,
        scheduledArrival: flight.arrival?.scheduled ?? null,
        estimatedArrival: flight.arrival?.estimated ?? null,
        departureTerminal: flight.departure?.terminal ?? null,
        departureGate: flight.departure?.gate ?? null,
        arrivalTerminal: flight.arrival?.terminal ?? null,
        arrivalGate: flight.arrival?.gate ?? null,
        flightStatus: flight.flight_status ?? null,
      };
    } catch (err: unknown) {
      this.status = 'degraded';
      this.lastError =
        err instanceof Error ? err.message : 'Aviationstack request failed';
      return null;
    }
  }

  getHealth(): ProviderHealth {
    return {
      id: 'aviationstack',
      name: 'Aviationstack (Optional)',
      status: this.isConfigured() ? this.status : 'unconfigured',
      lastSuccessAt: this.lastSuccessAt,
      lastLatencyMs: this.lastLatencyMs,
      lastError: this.lastError,
      license: 'Commercial / Free Tier Non-Commercial API Terms',
      attributionUrl: 'https://aviationstack.com/pricing',
    };
  }
}

export const aviationstackProvider = new AviationstackProvider();
