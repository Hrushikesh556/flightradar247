import {
  AircraftPhoto,
  AircraftState,
  AirportSummary,
  FlightProgressInfo,
  RadarStats,
  TrackPoint,
  VerifiedRoute,
} from '../../src/types/aviation.ts';
import { cacheService } from '../cache.ts';
import { AdsbFiProvider } from '../providers/adsbFi.ts';
import { AdsbLolProvider } from '../providers/adsbLol.ts';
import { aviationstackProvider } from '../providers/aviationstack.ts';
import { OpenSkyProvider } from '../providers/openSky.ts';
import { ViewportQuery } from '../providers/types.ts';
import {
  airportService,
  angleDiffDeg,
  bearingDeg,
  haversineNm,
} from './airports.ts';
import {
  computeFlightProgress,
  fetchAircraftPhoto,
  fetchHexDbAirframe,
  fetchHexDbRoute,
} from './enrichment.ts';

interface HubRegion {
  name: string;
  lat: number;
  lon: number;
  radiusNm: number;
}

// Interleaved across all continents so every sweep pair lights up the entire globe simultaneously
const GLOBAL_HUBS: HubRegion[] = [
  { name: 'Central Europe', lat: 50.03, lon: 8.57, radiusNm: 250 },
  { name: 'US Northeast', lat: 40.64, lon: -73.78, radiusNm: 250 },
  { name: 'Japan & Korea', lat: 35.55, lon: 139.78, radiusNm: 250 },
  { name: 'Brazil Southeast', lat: -23.43, lon: -46.47, radiusNm: 250 },
  { name: 'Persian Gulf', lat: 25.25, lon: 55.36, radiusNm: 250 },
  { name: 'US West Coast', lat: 33.94, lon: -118.41, radiusNm: 250 },
  { name: 'UK & Ireland', lat: 51.47, lon: -0.45, radiusNm: 250 },
  { name: 'Southeast Asia', lat: 1.36, lon: 103.99, radiusNm: 250 },
  { name: 'South Asia', lat: 28.56, lon: 77.1, radiusNm: 250 },
  { name: 'US Midwest', lat: 41.97, lon: -87.9, radiusNm: 250 },
  { name: 'Turkey & Eastern Med', lat: 41.27, lon: 28.75, radiusNm: 250 },
  { name: 'Oceania & Australia', lat: -33.95, lon: 151.18, radiusNm: 250 },
  { name: 'US Southeast', lat: 33.64, lon: -84.42, radiusNm: 250 },
  { name: 'Iberia & Western Med', lat: 40.47, lon: -3.57, radiusNm: 250 },
  { name: 'East China', lat: 31.14, lon: 121.8, radiusNm: 250 },
  { name: 'Colombia & Northern Andes', lat: 4.7, lon: -74.14, radiusNm: 250 },
  { name: 'Southern Africa', lat: -26.14, lon: 28.25, radiusNm: 250 },
  { name: 'US South Central', lat: 32.89, lon: -97.04, radiusNm: 250 },
  { name: 'Italy & Central Med', lat: 41.8, lon: 12.25, radiusNm: 250 },
  { name: 'Nordics', lat: 59.65, lon: 17.92, radiusNm: 250 },
  { name: 'Egypt & Levant', lat: 30.12, lon: 31.4, radiusNm: 250 },
  { name: 'Eastern Canada', lat: 43.68, lon: -79.63, radiusNm: 250 },
  { name: 'Argentina & River Plate', lat: -34.82, lon: -58.54, radiusNm: 250 },
  { name: 'Pacific Northwest', lat: 47.45, lon: -122.31, radiusNm: 250 },
  { name: 'Mexico & Caribbean', lat: 19.44, lon: -99.07, radiusNm: 250 },
  { name: 'West Africa', lat: 6.58, lon: 3.32, radiusNm: 250 },
  { name: 'East Africa', lat: -1.32, lon: 36.92, radiusNm: 250 },
  { name: 'Peru & West Andes', lat: -12.02, lon: -77.11, radiusNm: 250 },
];

class AircraftCollectorService {
  private readonly adsbLol = new AdsbLolProvider();
  private readonly adsbFi = new AdsbFiProvider();
  private readonly openSky = new OpenSkyProvider();

  // Rolling global cache keyed by ICAO24 (updated across viewport & hub sweeps)
  private readonly globalAircraft = new Map<string, AircraftState>();
  // In-memory observed track breadcrumbs per ICAO24 (max 80 points each)
  private readonly trackHistory = new Map<string, TrackPoint[]>();
  // Throttle selective cache persistence of tracked aircraft positions
  private readonly lastCacheWriteByIcao = new Map<string, number>();

  private lastSnapshotAt: string = new Date().toISOString();
  private hubPointer = 0;
  private warmInFlight: Promise<void> | null = null;
  private sweepInFlight = false;
  private harvesterStarted = false;

  constructor() {
    if (!process.env.VERCEL) {
      this.startBackgroundHarvester();
    }
  }

  private startBackgroundHarvester() {
    if (this.harvesterStarted) return;
    this.harvesterStarted = true;

    const timer = setInterval(() => {
      if (this.warmInFlight || this.sweepInFlight) return;
      this.sweepInFlight = true;
      void this.sweepNextHubPair().finally(() => {
        this.sweepInFlight = false;
      });
    }, 1650);
    if (typeof timer.unref === 'function') {
      timer.unref();
    }
  }

  private buildHubQuery(hub: HubRegion): ViewportQuery {
    return {
      lat: hub.lat,
      lon: hub.lon,
      radiusNm: hub.radiusNm,
      lamin: hub.lat - 4,
      lomin: hub.lon - 4,
      lamax: hub.lat + 4,
      lomax: hub.lon + 4,
    };
  }

  private async sweepNextHubPair(): Promise<void> {
    const hubA = GLOBAL_HUBS[this.hubPointer % GLOBAL_HUBS.length];
    const hubB = GLOBAL_HUBS[(this.hubPointer + 1) % GLOBAL_HUBS.length];

    const [aOk, bOk] = await Promise.all([
      this.adsbFi
        .fetchByViewport(this.buildHubQuery(hubA))
        .then((list) => {
          this.ingestAircraft(list);
          return true;
        })
        .catch(() => false),
      this.adsbLol
        .fetchByViewport(this.buildHubQuery(hubB))
        .then((list) => {
          this.ingestAircraft(list);
          return true;
        })
        .catch(() => false),
    ]);

    if (!bOk && aOk) {
      // ADSB.lol is cooling down; advance only past hubA so hubB is picked up next by ADSB.fi
      this.hubPointer = (this.hubPointer + 1) % GLOBAL_HUBS.length;
    } else {
      this.hubPointer = (this.hubPointer + 2) % GLOBAL_HUBS.length;
    }
  }

  private pruneStaleAircraft() {
    const cutoffMs = Date.now() - 180 * 1000;
    for (const [icao, ac] of this.globalAircraft.entries()) {
      const obsMs = Date.parse(ac.lastObservedAt);
      if (!Number.isFinite(obsMs) || obsMs < cutoffMs) {
        this.globalAircraft.delete(icao);
      }
    }
  }

  private ingestAircraft(list: AircraftState[]) {
    const nowIso = new Date().toISOString();
    for (const ac of list) {
      const existing = this.globalAircraft.get(ac.icao24);
      const merged: AircraftState = existing
        ? {
            ...ac,
            callsign: ac.callsign || existing.callsign,
            registration: ac.registration || existing.registration,
            aircraftType: ac.aircraftType || existing.aircraftType,
            operator: ac.operator || existing.operator,
            originIcao: ac.originIcao || existing.originIcao,
            destinationIcao: ac.destinationIcao || existing.destinationIcao,
          }
        : ac;

      this.globalAircraft.set(ac.icao24, merged);

      const points = this.trackHistory.get(ac.icao24) || [];
      const last = points[points.length - 1];
      const movedEnough =
        !last ||
        Math.abs(last.latitude - ac.latitude) > 0.002 ||
        Math.abs(last.longitude - ac.longitude) > 0.002;
      if (movedEnough) {
        points.push({
          latitude: ac.latitude,
          longitude: ac.longitude,
          altitudeFt: ac.altitudeFt,
          groundSpeedKts: ac.groundSpeedKts,
          headingDeg: ac.headingDeg,
          observedAt: ac.lastObservedAt || nowIso,
          provider: ac.provider,
        });
        if (points.length > 80) {
          points.shift();
        }
        this.trackHistory.set(ac.icao24, points);
      }
    }

    if (list.length > 0) {
      this.lastSnapshotAt = nowIso;
    }
  }

  private async warmGlobalHubsIfNeeded(): Promise<void> {
    if (this.globalAircraft.size > 0) return;

    if (!this.warmInFlight) {
      this.warmInFlight = (async () => {
        const cachedGlobal = await cacheService.get<AircraftState[]>(
          'global:seed:v2'
        );
        if (cachedGlobal && cachedGlobal.length > 0) {
          this.ingestAircraft(cachedGlobal);
          return;
        }

        // Seed 6 major continental hubs quickly across both open ADS-B providers
        const seedPairs: Array<[HubRegion, HubRegion]> = [
          [GLOBAL_HUBS[0], GLOBAL_HUBS[1]], // Central Europe (adsb.fi) + US Northeast (adsb.lol)
          [GLOBAL_HUBS[2], GLOBAL_HUBS[3]], // Japan/Korea (adsb.fi) + Brazil (adsb.lol)
          [GLOBAL_HUBS[4], GLOBAL_HUBS[5]], // Persian Gulf (adsb.fi) + US West (adsb.lol)
        ];
        this.hubPointer = 6;

        for (const [fiHub, lolHub] of seedPairs) {
          await Promise.all([
            this.adsbFi
              .fetchByViewport(this.buildHubQuery(fiHub))
              .then((list) => this.ingestAircraft(list))
              .catch(() => {}),
            this.adsbLol
              .fetchByViewport(this.buildHubQuery(lolHub))
              .then((list) => this.ingestAircraft(list))
              .catch(() => {}),
          ]);
        }

        if (this.globalAircraft.size > 0) {
          await cacheService.set(
            'global:seed:v2',
            Array.from(this.globalAircraft.values()).slice(0, 3000),
            20
          );
        }
      })().finally(() => {
        this.warmInFlight = null;
      });
    }

    await this.warmInFlight;
  }

  async getAircraftForViewport(params: {
    lamin: number;
    lomin: number;
    lamax: number;
    lomax: number;
    zoom: number;
  }): Promise<{
    aircraft: AircraftState[];
    stats: RadarStats;
    fromCache: boolean;
  }> {
    this.pruneStaleAircraft();

    const centerLat = Math.max(
      -85,
      Math.min(85, (params.lamin + params.lamax) / 2)
    );
    const centerLon = Math.max(
      -180,
      Math.min(180, (params.lomin + params.lomax) / 2)
    );
    const spanDeg = Math.max(
      Math.abs(params.lamax - params.lamin),
      Math.abs(params.lomax - params.lomin)
    );

    if (this.globalAircraft.size === 0) {
      await this.warmGlobalHubsIfNeeded();
    }

    let fromCache = false;
    if (params.zoom >= 3.0 && spanDeg < 140) {
      const approxRadiusNm = Math.min(
        250,
        Math.max(45, Math.round(spanDeg * 28))
      );
      const qLat = Math.round(centerLat * 2) / 2;
      const qLon = Math.round(centerLon * 2) / 2;
      const qRad = Math.round(approxRadiusNm / 25) * 25;
      const cacheKey = `vp:${qLat}:${qLon}:${qRad}`;

      const cached = await cacheService.get<AircraftState[]>(cacheKey);
      if (cached) {
        fromCache = true;
        this.ingestAircraft(cached);
      } else {
        const vpQuery: ViewportQuery = {
          lat: centerLat,
          lon: centerLon,
          radiusNm: approxRadiusNm,
          lamin: params.lamin,
          lomin: params.lomin,
          lamax: params.lamax,
          lomax: params.lomax,
        };

        let fetched: AircraftState[] = [];
        try {
          fetched = await this.adsbFi.fetchByViewport(vpQuery);
        } catch {
          fetched = [];
        }
        if (fetched.length === 0) {
          try {
            fetched = await this.adsbLol.fetchByViewport(vpQuery);
          } catch {
            if (!this.openSky.isTemporarilyUnavailable()) {
              fetched = await this.openSky.fetchByViewport(vpQuery).catch(() => []);
            }
          }
        }

        if (fetched.length > 0) {
          this.ingestAircraft(fetched);
          await cacheService.set(cacheKey, fetched, 8);
        }
      }
    }

    // When zoomed out globally, show ALL live flights tracked everywhere at once.
    // When zoomed in, still include global flights within/near the active viewport.
    const isGlobalView = params.zoom < 4.5 || spanDeg >= 100;
    let visible: AircraftState[];

    if (isGlobalView) {
      visible = Array.from(this.globalAircraft.values());
    } else {
      visible = [];
      for (const ac of this.globalAircraft.values()) {
        const inLat =
          ac.latitude >= params.lamin - 2 && ac.latitude <= params.lamax + 2;
        const inLon =
          params.lomin <= params.lomax
            ? ac.longitude >= params.lomin - 2 && ac.longitude <= params.lomax + 2
            : ac.longitude >= params.lomin - 2 || ac.longitude <= params.lomax + 2;
        if (inLat && inLon) {
          visible.push(ac);
        }
      }
    }

    const bounded = visible.slice(0, 15000);

    const freshnessSeconds = Math.max(
      0,
      Math.round((Date.now() - Date.parse(this.lastSnapshotAt)) / 1000)
    );

    const stats: RadarStats = {
      visibleCount: bounded.length,
      trackedGlobalCount: this.globalAircraft.size,
      airportsCount: airportService.getCount(),
      freshnessSeconds: Number.isFinite(freshnessSeconds)
        ? freshnessSeconds
        : null,
      snapshotTimestamp: this.lastSnapshotAt,
      cacheBackend: cacheService.backend,
      providers: [
        this.adsbLol.getHealth(),
        this.adsbFi.getHealth(),
        this.openSky.getHealth(),
        airportService.getHealth(),
        aviationstackProvider.getHealth(),
      ],
    };

    return { aircraft: bounded, stats, fromCache };
  }

  async getAircraftDetails(icao24: string): Promise<{
    aircraft: AircraftState | null;
    track: TrackPoint[];
    route: VerifiedRoute | null;
    photo: AircraftPhoto | null;
    progress: FlightProgressInfo | null;
  }> {
    const clean = icao24.trim().toLowerCase();
    const cacheKey = `ac:${clean}`;

    // Prefer fresh in-memory observation (<12s old) so clicking any plane on the map is instant
    const memAc = this.globalAircraft.get(clean);
    const memAgeMs = memAc ? Date.now() - Date.parse(memAc.lastObservedAt) : Infinity;
    let aircraft: AircraftState | null =
      memAc && memAgeMs < 12_000
        ? memAc
        : (await cacheService.get<AircraftState>(cacheKey)) ?? null;

    if (!aircraft) {
      aircraft =
        (await this.adsbFi.fetchByHex(clean).catch(() => null)) ||
        (await this.adsbLol.fetchByHex(clean).catch(() => null)) ||
        (!this.openSky.isTemporarilyUnavailable()
          ? await this.openSky.fetchByHex(clean).catch(() => null)
          : null) ||
        memAc ||
        null;

      if (aircraft) {
        this.ingestAircraft([aircraft]);
        await cacheService.set(cacheKey, aircraft, 6);
      }
    }

    if (aircraft) {
      this.recordTrackedPosition(aircraft).catch(() => {});
    }

    const memTrack = this.trackHistory.get(clean) || [];

    const cachedTrackPromise: Promise<TrackPoint[]> =
      cacheService.backend === 'upstash-redis'
        ? cacheService
            .get<TrackPoint[]>(`track_obs:${clean}`)
            .then((pts) => (Array.isArray(pts) ? pts : []))
            .catch(() => [])
        : Promise.resolve([]);

    const openSkyTrackPromise: Promise<TrackPoint[]> =
      memTrack.length < 3 && !this.openSky.isTemporarilyUnavailable()
        ? (async () => {
            const cachedTrack = await cacheService.get<TrackPoint[]>(
              `track:${clean}`
            );
            if (cachedTrack) return cachedTrack;
            const fetched = await this.openSky.fetchTrack(clean).catch(() => []);
            if (fetched.length > 0) {
              await cacheService.set(`track:${clean}`, fetched, 30);
            }
            return fetched;
          })()
        : Promise.resolve([]);

    const routePromise: Promise<VerifiedRoute | null> = aircraft?.callsign
      ? (async () => {
          const cs = aircraft!.callsign!;
          const routeCacheKey = `route:${cs}`;
          const cachedRoute = await cacheService.get<VerifiedRoute>(
            routeCacheKey
          );
          if (cachedRoute) return cachedRoute;

          let resolved = await this.adsbLol.fetchVerifiedRoute(
            cs,
            aircraft!.latitude,
            aircraft!.longitude
          );
          if (!resolved && aviationstackProvider.isConfigured()) {
            resolved = await aviationstackProvider.lookupFlightRoute(cs);
          }
          if (!resolved) {
            resolved = await fetchHexDbRoute(cs);
          }
          if (resolved) {
            await cacheService.set(routeCacheKey, resolved, 300);
          }
          return resolved;
        })()
      : Promise.resolve(null);

    const airframePromise = fetchHexDbAirframe(clean);
    const photoPromise = fetchAircraftPhoto(clean, aircraft?.registration);

    const [cachedObsTrack, openSkyTrack, route, airframe, photo] =
      await Promise.all([
        cachedTrackPromise,
        openSkyTrackPromise,
        routePromise,
        airframePromise,
        photoPromise,
      ]);

    const mergedMap = new Map<string, TrackPoint>();
    for (const pt of [...openSkyTrack, ...cachedObsTrack, ...memTrack]) {
      const key = `${pt.observedAt.slice(0, 19)}:${pt.latitude.toFixed(
        4
      )}:${pt.longitude.toFixed(4)}`;
      mergedMap.set(key, pt);
    }
    const track = Array.from(mergedMap.values()).sort(
      (a, b) => Date.parse(a.observedAt) - Date.parse(b.observedAt)
    );

    if (aircraft) {
      aircraft = {
        ...aircraft,
        registration: aircraft.registration || airframe?.registration || null,
        aircraftType: aircraft.aircraftType || airframe?.aircraftType || null,
        aircraftDescription:
          aircraft.aircraftDescription || airframe?.aircraftDescription || null,
        manufacturer: aircraft.manufacturer || airframe?.manufacturer || null,
        registeredOwner:
          aircraft.registeredOwner || airframe?.registeredOwner || null,
        operator: aircraft.operator || airframe?.registeredOwner || null,
        originIcao:
          route?.origin?.icaoCode ||
          route?.origin?.ident ||
          aircraft.originIcao ||
          null,
        destinationIcao:
          route?.destination?.icaoCode ||
          route?.destination?.ident ||
          aircraft.destinationIcao ||
          null,
      };
    }

    const progress = computeFlightProgress(aircraft, route, track);

    return { aircraft, track, route, photo, progress };
  }

  private async recordTrackedPosition(ac: AircraftState): Promise<void> {
    if (cacheService.backend !== 'upstash-redis') return;
    const now = Date.now();
    const lastWrite = this.lastCacheWriteByIcao.get(ac.icao24) || 0;
    if (now - lastWrite < 15000) return;

    this.lastCacheWriteByIcao.set(ac.icao24, now);
    try {
      const points = this.trackHistory.get(ac.icao24) || [];
      if (points.length > 0) {
        await cacheService.set(`track_obs:${ac.icao24}`, points.slice(-80), 3600);
      }
    } catch (err) {
      console.warn('Could not cache tracked position:', err);
    }
  }

  async searchAll(query: string): Promise<{
    aircraft: AircraftState[];
    airports: AirportSummary[];
  }> {
    const q = query.trim();
    if (!q) {
      return {
        aircraft: Array.from(this.globalAircraft.values()).slice(0, 15),
        airports: await airportService.searchAirports('', 10),
      };
    }

    const qLower = q.toLowerCase();
    const localMatches: AircraftState[] = [];
    for (const ac of this.globalAircraft.values()) {
      if (
        ac.icao24.includes(qLower) ||
        ac.callsign?.toLowerCase().includes(qLower) ||
        ac.registration?.toLowerCase().includes(qLower) ||
        ac.aircraftType?.toLowerCase().includes(qLower) ||
        ac.operator?.toLowerCase().includes(qLower)
      ) {
        localMatches.push(ac);
      }
    }

    const [fiAircraft, lolAircraft, airports] = await Promise.all([
      this.adsbFi.fetchByQuery(q).catch(() => []),
      this.adsbLol.fetchByQuery(q).catch(() => []),
      airportService.searchAirports(q, 15),
    ]);
    const remoteAircraft = [...fiAircraft, ...lolAircraft];

    if (remoteAircraft.length > 0) {
      this.ingestAircraft(remoteAircraft);
    }

    const dedup = new Map<string, AircraftState>();
    for (const ac of [...remoteAircraft, ...localMatches]) {
      dedup.set(ac.icao24, ac);
    }

    return {
      aircraft: Array.from(dedup.values()).slice(0, 30),
      airports,
    };
  }

  async getAirportTraffic(ident: string): Promise<{
    airport: AirportSummary | null;
    nearby: Array<
      AircraftState & {
        distanceNm: number;
        movement: 'approaching' | 'departing' | 'ground' | 'overflying';
      }
    >;
  }> {
    await airportService.ensureLoaded();
    const airport = airportService.findByCode(ident);
    if (!airport) {
      return { airport: null, nearby: [] };
    }

    const cacheKey = `ap_traffic:${airport.ident}`;
    let liveList = await cacheService.get<AircraftState[]>(cacheKey);
    if (!liveList) {
      liveList = await this.adsbLol
        .fetchByViewport({
          lat: airport.latitude,
          lon: airport.longitude,
          radiusNm: 65,
          lamin: airport.latitude - 1.2,
          lomin: airport.longitude - 1.2,
          lamax: airport.latitude + 1.2,
          lomax: airport.longitude + 1.2,
        })
        .catch(() => []);
      if (liveList.length > 0) {
        this.ingestAircraft(liveList);
        await cacheService.set(cacheKey, liveList, 10);
      }
    }

    const nearby = liveList
      .map((ac) => {
        const dist = haversineNm(
          airport.latitude,
          airport.longitude,
          ac.latitude,
          ac.longitude
        );
        const bearingToAp = bearingDeg(
          ac.latitude,
          ac.longitude,
          airport.latitude,
          airport.longitude
        );
        const bearingFromAp = (bearingToAp + 180) % 360;

        let movement: 'approaching' | 'departing' | 'ground' | 'overflying' =
          'overflying';

        if (ac.onGround || ((ac.groundSpeedKts ?? 100) < 40 && dist < 3)) {
          movement = 'ground';
        } else if (ac.headingDeg !== null && dist <= 55) {
          const towardDiff = angleDiffDeg(ac.headingDeg, bearingToAp);
          const awayDiff = angleDiffDeg(ac.headingDeg, bearingFromAp);
          const alt = ac.altitudeFt ?? 20000;
          const vRate = ac.verticalRateFpm ?? 0;

          if (towardDiff <= 45 && (vRate < -150 || alt < 14000)) {
            movement = 'approaching';
          } else if (awayDiff <= 50 && (vRate > 200 || (alt < 16000 && dist < 35))) {
            movement = 'departing';
          }
        }

        return {
          ...ac,
          distanceNm: Number(dist.toFixed(1)),
          movement,
        };
      })
      .filter((a) => a.distanceNm <= 65)
      .sort((a, b) => a.distanceNm - b.distanceNm);

    return { airport, nearby };
  }

  private lastProbeAt = 0;

  async runHeartbeatCheck(): Promise<RadarStats> {
    const now = Date.now();
    if (now - this.lastProbeAt > 12_000) {
      this.lastProbeAt = now;
      const adsbHealth = this.adsbLol.getHealth();
      const adsbAgeMs = adsbHealth.lastSuccessAt
        ? now - Date.parse(adsbHealth.lastSuccessAt)
        : Infinity;
      const fiHealth = this.adsbFi.getHealth();
      const fiAgeMs = fiHealth.lastSuccessAt
        ? now - Date.parse(fiHealth.lastSuccessAt)
        : Infinity;

      await Promise.all([
        adsbAgeMs > 15_000
          ? this.adsbLol
              .fetchByViewport({
                lat: 40.64,
                lon: -73.78,
                radiusNm: 45,
                lamin: 39.8,
                lomin: -74.6,
                lamax: 41.4,
                lomax: -72.9,
              })
              .then((list) => {
                if (list.length > 0) this.ingestAircraft(list);
              })
              .catch(() => {})
          : Promise.resolve(),
        fiAgeMs > 15_000
          ? this.adsbFi
              .fetchByViewport({
                lat: 50.03,
                lon: 8.57,
                radiusNm: 45,
                lamin: 49.2,
                lomin: 7.5,
                lamax: 50.8,
                lomax: 9.5,
              })
              .then((list) => {
                if (list.length > 0) this.ingestAircraft(list);
              })
              .catch(() => {})
          : Promise.resolve(),
        !this.openSky.isTemporarilyUnavailable()
          ? this.openSky.fetchByHex('3c6444').catch(() => null)
          : Promise.resolve(),
        airportService.getCount() === 0
          ? airportService.ensureLoaded().catch(() => {})
          : Promise.resolve(),
      ]);
    }

    return this.getSystemStatus();
  }

  getSystemStatus(): RadarStats {
    this.pruneStaleAircraft();
    const freshnessSeconds = Math.max(
      0,
      Math.round((Date.now() - Date.parse(this.lastSnapshotAt)) / 1000)
    );
    return {
      visibleCount: this.globalAircraft.size,
      trackedGlobalCount: this.globalAircraft.size,
      airportsCount: airportService.getCount(),
      freshnessSeconds: Number.isFinite(freshnessSeconds)
        ? freshnessSeconds
        : null,
      snapshotTimestamp: this.lastSnapshotAt,
      cacheBackend: cacheService.backend,
      providers: [
        this.adsbLol.getHealth(),
        this.adsbFi.getHealth(),
        this.openSky.getHealth(),
        airportService.getHealth(),
        aviationstackProvider.getHealth(),
      ],
    };
  }
}

export const collectorService = new AircraftCollectorService();
