import { z } from 'zod';
import {
  AircraftPhoto,
  AircraftState,
  FlightProgressInfo,
  TrackPoint,
  VerifiedRoute,
} from '../../src/types/aviation.ts';
import { cacheService } from '../cache.ts';
import { fetchJsonWithTimeout } from '../providers/types.ts';
import { airportService, haversineNm } from './airports.ts';

const planespottersSchema = z.object({
  photos: z
    .array(
      z.object({
        thumbnail: z
          .object({
            src: z.string(),
          })
          .optional(),
        thumbnail_large: z
          .object({
            src: z.string(),
          })
          .optional(),
        link: z.string().optional(),
        photographer: z.string().optional().nullable(),
      })
    )
    .optional()
    .default([]),
});

const airportDataThumbSchema = z.object({
  status: z.number().optional(),
  data: z
    .array(
      z.object({
        image: z.string().optional(),
        link: z.string().optional(),
        photographer: z.string().optional().nullable(),
      })
    )
    .optional()
    .default([]),
});

const hexDbAircraftSchema = z.object({
  Registration: z.string().optional().nullable(),
  Manufacturer: z.string().optional().nullable(),
  ICAOTypeCode: z.string().optional().nullable(),
  Type: z.string().optional().nullable(),
  RegisteredOwners: z.string().optional().nullable(),
});

const hexDbRouteSchema = z.object({
  flight: z.string().optional(),
  route: z.string().optional(),
});

export interface HexDbAirframeInfo {
  registration: string | null;
  manufacturer: string | null;
  aircraftType: string | null;
  aircraftDescription: string | null;
  registeredOwner: string | null;
}

export async function fetchAircraftPhoto(
  icao24: string,
  registration?: string | null
): Promise<AircraftPhoto | null> {
  const cleanHex = icao24.trim().toLowerCase();
  if (!cleanHex) return null;

  const cacheKey = `photo:v1:${cleanHex}`;
  const cached = await cacheService.get<AircraftPhoto | { none: true }>(
    cacheKey
  );
  if (cached) {
    return 'none' in cached ? null : cached;
  }

  // 1. Planespotters.net by Mode-S hex
  try {
    const res = await fetchJsonWithTimeout<unknown>(
      `https://api.planespotters.net/pub/photos/hex/${encodeURIComponent(
        cleanHex
      )}`,
      {},
      3500
    );
    if (res.ok && res.data) {
      const parsed = planespottersSchema.safeParse(res.data);
      const first = parsed.success ? parsed.data.photos[0] : undefined;
      const src = first?.thumbnail_large?.src || first?.thumbnail?.src;
      if (first && src) {
        const photo: AircraftPhoto = {
          imageUrl: src,
          thumbnailUrl: first.thumbnail?.src || null,
          link: first.link || `https://www.planespotters.net/hex/${cleanHex}`,
          photographer: first.photographer || null,
          source: 'planespotters.net',
        };
        await cacheService.set(cacheKey, photo, 1800);
        return photo;
      }
    }
  } catch {
    // Try registration / fallback below
  }

  // 2. Planespotters.net by registration if provided
  if (registration && registration.trim().length >= 3) {
    try {
      const res = await fetchJsonWithTimeout<unknown>(
        `https://api.planespotters.net/pub/photos/reg/${encodeURIComponent(
          registration.trim().toUpperCase()
        )}`,
        {},
        3000
      );
      if (res.ok && res.data) {
        const parsed = planespottersSchema.safeParse(res.data);
        const first = parsed.success ? parsed.data.photos[0] : undefined;
        const src = first?.thumbnail_large?.src || first?.thumbnail?.src;
        if (first && src) {
          const photo: AircraftPhoto = {
            imageUrl: src,
            thumbnailUrl: first.thumbnail?.src || null,
            link:
              first.link ||
              `https://www.planespotters.net/search?q=${encodeURIComponent(
                registration
              )}`,
            photographer: first.photographer || null,
            source: 'planespotters.net',
          };
          await cacheService.set(cacheKey, photo, 1800);
          return photo;
        }
      }
    } catch {
      // Fallback to airport-data
    }
  }

  // 3. Airport-Data thumbnail fallback
  try {
    const res = await fetchJsonWithTimeout<unknown>(
      `https://airport-data.com/api/ac_thumb.json?m=${encodeURIComponent(
        cleanHex
      )}&n=1`,
      {},
      3000
    );
    if (res.ok && res.data) {
      const parsed = airportDataThumbSchema.safeParse(res.data);
      const first = parsed.success ? parsed.data.data[0] : undefined;
      if (first?.image) {
        const photo: AircraftPhoto = {
          imageUrl: first.image,
          thumbnailUrl: first.image,
          link:
            first.link ||
            `https://airport-data.com/aircraft/photo/${encodeURIComponent(
              cleanHex
            )}`,
          photographer: first.photographer || null,
          source: 'airport-data.com',
        };
        await cacheService.set(cacheKey, photo, 1800);
        return photo;
      }
    }
  } catch {
    // No photo available
  }

  await cacheService.set(cacheKey, { none: true }, 300);
  return null;
}

export async function fetchHexDbAirframe(
  icao24: string
): Promise<HexDbAirframeInfo | null> {
  const cleanHex = icao24.trim().toLowerCase();
  if (!cleanHex) return null;

  const cacheKey = `hexdb:ac:v1:${cleanHex}`;
  const cached = await cacheService.get<HexDbAirframeInfo | { none: true }>(
    cacheKey
  );
  if (cached) {
    return 'none' in cached ? null : cached;
  }

  try {
    const res = await fetchJsonWithTimeout<unknown>(
      `https://hexdb.io/api/v1/aircraft/${encodeURIComponent(cleanHex)}`,
      {},
      2800
    );
    if (res.ok && res.data) {
      const parsed = hexDbAircraftSchema.safeParse(res.data);
      if (parsed.success) {
        const d = parsed.data;
        const mfr = d.Manufacturer?.trim() || null;
        const model = d.Type?.trim() || null;
        const info: HexDbAirframeInfo = {
          registration: d.Registration?.trim().toUpperCase() || null,
          manufacturer: mfr,
          aircraftType: d.ICAOTypeCode?.trim().toUpperCase() || null,
          aircraftDescription:
            mfr && model
              ? model.toLowerCase().startsWith(mfr.toLowerCase())
                ? model
                : `${mfr} ${model}`
              : model || mfr,
          registeredOwner: d.RegisteredOwners?.trim() || null,
        };
        await cacheService.set(cacheKey, info, 3600);
        return info;
      }
    }
  } catch {
    // Ignore transient HexDB lookup timeout
  }

  await cacheService.set(cacheKey, { none: true }, 300);
  return null;
}

export async function fetchHexDbRoute(
  callsign: string
): Promise<VerifiedRoute | null> {
  const clean = callsign.trim().toUpperCase();
  if (!clean) return null;

  const cacheKey = `hexdb:route:v1:${clean}`;
  const cached = await cacheService.get<VerifiedRoute | { none: true }>(
    cacheKey
  );
  if (cached) {
    return 'none' in cached ? null : cached;
  }

  try {
    await airportService.ensureLoaded();
    const res = await fetchJsonWithTimeout<unknown>(
      `https://hexdb.io/api/v1/route/icao/${encodeURIComponent(clean)}`,
      {},
      2800
    );
    if (res.ok && res.data) {
      const parsed = hexDbRouteSchema.safeParse(res.data);
      const rawRoute = parsed.success ? parsed.data.route : undefined;
      if (rawRoute && rawRoute.includes('-')) {
        const parts = rawRoute
          .split('-')
          .map((p) => p.trim().toUpperCase())
          .filter(Boolean);
        if (parts.length >= 2) {
          const origin = airportService.findByCode(parts[0]);
          const destination = airportService.findByCode(parts[parts.length - 1]);
          if (origin || destination) {
            const waypoints = [origin, destination].filter(
              (x): x is NonNullable<typeof x> => x !== null
            );
            const route: VerifiedRoute = {
              callsign: clean,
              origin,
              destination,
              waypoints,
              source: 'hexdb.io',
            };
            await cacheService.set(cacheKey, route, 600);
            return route;
          }
        }
      }
    }
  } catch {
    // Ignore HexDB route lookup errors
  }

  await cacheService.set(cacheKey, { none: true }, 180);
  return null;
}

export function computeFlightProgress(
  aircraft: AircraftState | null,
  route: VerifiedRoute | null,
  track: TrackPoint[]
): FlightProgressInfo | null {
  if (!aircraft) return null;

  const observedStartUtc = track[0]?.observedAt ?? null;
  let observedDurationMinutes: number | null = null;
  if (observedStartUtc) {
    const diffMs = Date.parse(aircraft.lastObservedAt) - Date.parse(observedStartUtc);
    if (Number.isFinite(diffMs) && diffMs >= 0) {
      observedDurationMinutes = Math.round(diffMs / 60_000);
    }
  }

  if (!route?.origin || !route?.destination) {
    return {
      totalDistanceNm: null,
      flownDistanceNm: null,
      remainingDistanceNm: null,
      progressPercent: null,
      estimatedRemainingMinutes: null,
      estimatedArrivalUtc: null,
      observedDurationMinutes,
      observedStartUtc,
    };
  }

  const totalDist = haversineNm(
    route.origin.latitude,
    route.origin.longitude,
    route.destination.latitude,
    route.destination.longitude
  );

  const distFromOrigin = haversineNm(
    route.origin.latitude,
    route.origin.longitude,
    aircraft.latitude,
    aircraft.longitude
  );

  const distToDest = haversineNm(
    aircraft.latitude,
    aircraft.longitude,
    route.destination.latitude,
    route.destination.longitude
  );

  const totalDistanceNm = Math.max(1, Math.round(totalDist));
  const remainingDistanceNm = Math.round(distToDest);
  const flownDistanceNm = Math.max(
    0,
    Math.min(totalDistanceNm, Math.round(distFromOrigin))
  );

  // Use ratio of origin->ac over (origin->ac + ac->dest) for smooth great-circle progress
  const denom = Math.max(1, distFromOrigin + distToDest);
  const progressPercent = Math.max(
    0,
    Math.min(100, Math.round((distFromOrigin / denom) * 100))
  );

  let estimatedRemainingMinutes: number | null = null;
  let estimatedArrivalUtc: string | null = null;

  if (
    !aircraft.onGround &&
    aircraft.groundSpeedKts !== null &&
    aircraft.groundSpeedKts > 60
  ) {
    estimatedRemainingMinutes = Math.max(
      1,
      Math.round((distToDest / aircraft.groundSpeedKts) * 60)
    );
    estimatedArrivalUtc = new Date(
      Date.now() + estimatedRemainingMinutes * 60_000
    ).toISOString();
  }

  return {
    totalDistanceNm,
    flownDistanceNm,
    remainingDistanceNm,
    progressPercent,
    estimatedRemainingMinutes,
    estimatedArrivalUtc,
    observedDurationMinutes,
    observedStartUtc,
  };
}
