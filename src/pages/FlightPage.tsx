import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  Camera,
  Clock,
  ExternalLink,
  Map as MapIcon,
  Navigation,
  Star,
} from 'lucide-react';
import {
  AircraftPhoto,
  AircraftState,
  FlightProgressInfo,
  TrackPoint,
  VerifiedRoute,
} from '../types/aviation.ts';
import {
  categoryLabel,
  formatAltitude,
  formatCoord,
  formatDurationMinutes,
  formatHeading,
  formatLocalClock,
  formatRelativeTime,
  formatSpeed,
  formatUtcClock,
  formatVerticalRate,
} from '../utils/formatters.ts';
import { useAuth } from '../context/AuthContext.tsx';

interface FlightPageProps {
  icao24: string;
  onNavigate: (path: string) => void;
  onFocusOnMap: (ac: AircraftState) => void;
}

export function FlightPage({
  icao24,
  onNavigate,
  onFocusOnMap,
}: FlightPageProps) {
  const { user, preferences, savedFlights, saveFlight, removeSavedFlight, signInWithGoogle } =
    useAuth();
  const [aircraft, setAircraft] = useState<AircraftState | null>(null);
  const [track, setTrack] = useState<TrackPoint[]>([]);
  const [route, setRoute] = useState<VerifiedRoute | null>(null);
  const [photo, setPhoto] = useState<AircraftPhoto | null>(null);
  const [progress, setProgress] = useState<FlightProgressInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(
          `/api/aircraft/${encodeURIComponent(icao24)}`
        );
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.error || 'Aircraft telemetry unavailable');
        }
        const data = await res.json();
        if (active) {
          setAircraft(data.aircraft);
          setTrack(data.track || []);
          setRoute(data.route || null);
          setPhoto(data.photo || null);
          setProgress(data.progress || null);
        }
      } catch (err: unknown) {
        if (active) {
          setError(
            err instanceof Error ? err.message : 'Unable to load flight'
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    const timer = setInterval(load, 10000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [icao24]);

  const saved = savedFlights.find(
    (f) => f.icao24.toLowerCase() === icao24.toLowerCase()
  );

  const handleSave = async (asFavorite: boolean) => {
    if (!user) {
      await signInWithGoogle();
      return;
    }
    if (!aircraft) return;
    if (saved && !asFavorite) {
      await removeSavedFlight(saved.id);
    } else {
      await saveFlight({
        icao24: aircraft.icao24,
        callsign: aircraft.callsign,
        registration: aircraft.registration,
        aircraftType: aircraft.aircraftType,
        originIcao: route?.origin?.icaoCode || route?.origin?.ident || null,
        destinationIcao:
          route?.destination?.icaoCode || route?.destination?.ident || null,
        isFavorite: asFavorite
          ? !(saved?.isFavorite ?? false)
          : saved?.isFavorite ?? false,
      });
    }
  };

  // Build SVG altitude polyline from real observed track points
  const altPoints = track.filter((p) => typeof p.altitudeFt === 'number');
  const maxAlt = Math.max(1000, ...altPoints.map((p) => p.altitudeFt || 0));
  const svgPoints = altPoints
    .map((pt, i) => {
      const x =
        altPoints.length > 1 ? (i / (altPoints.length - 1)) * 600 : 300;
      const y = 140 - ((pt.altitudeFt || 0) / maxAlt) * 120;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <main className="min-h-[calc(100vh-3.5rem)] bg-[#070A0F] px-4 py-8 lg:px-8">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="h-9 px-3 rounded-lg bg-[#111824] hover:bg-slate-800 border border-slate-800 text-xs font-medium text-slate-200 flex items-center gap-1.5"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to Radar</span>
            </button>
            <div>
              <h1 className="text-2xl font-display font-bold font-mono text-slate-100">
                {aircraft?.callsign || icao24.toUpperCase()}
              </h1>
              <p className="text-xs text-slate-400">
                ICAO24 <span className="font-mono">{icao24.toUpperCase()}</span>
                {aircraft?.registration ? ` · ${aircraft.registration}` : ''}
                {aircraft?.aircraftType ? ` · ${aircraft.aircraftType}` : ''}
                {aircraft?.operator ? ` · ${aircraft.operator}` : ''}
              </p>
            </div>
          </div>

          {aircraft && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onFocusOnMap(aircraft)}
                className="h-9 px-3.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white flex items-center gap-1.5"
              >
                <MapIcon className="w-3.5 h-3.5" />
                <span>Track on Live Map</span>
              </button>
              <button
                type="button"
                onClick={() => handleSave(false)}
                className={`h-9 px-3 rounded-lg border text-xs font-medium flex items-center gap-1.5 ${
                  saved
                    ? 'bg-sky-950/70 border-sky-600 text-sky-300'
                    : 'bg-[#111824] border-slate-800 text-slate-200 hover:bg-slate-800'
                }`}
              >
                <Bookmark className="w-3.5 h-3.5" />
                <span>{saved ? 'Saved' : 'Save Flight'}</span>
              </button>
              <button
                type="button"
                onClick={() => handleSave(true)}
                className={`h-9 px-3 rounded-lg border text-xs font-medium flex items-center gap-1.5 ${
                  saved?.isFavorite
                    ? 'bg-amber-950/70 border-amber-500 text-amber-300'
                    : 'bg-[#111824] border-slate-800 text-slate-200 hover:bg-slate-800'
                }`}
              >
                <Star className="w-3.5 h-3.5" />
                <span>Favorite</span>
              </button>
            </div>
          )}
        </div>

        {loading && !aircraft ? (
          <div className="p-8 rounded-xl bg-[#0B1018] border border-slate-800 text-sm text-slate-400">
            Loading live ADS-B telemetry and observed flight track...
          </div>
        ) : error && !aircraft ? (
          <div className="p-8 rounded-xl bg-[#0B1018] border border-rose-900/60 text-sm text-rose-300">
            {error}
          </div>
        ) : (
          aircraft && (
            <>
              {/* Aircraft Photograph + Verified Route & Flight Times */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <div className="rounded-xl bg-[#0B1018] border border-slate-800 overflow-hidden flex flex-col">
                  {photo ? (
                    <div className="relative h-44 w-full bg-[#070A0F] border-b border-slate-800">
                      <img
                        src={photo.imageUrl}
                        alt={
                          aircraft.aircraftDescription ||
                          aircraft.registration ||
                          aircraft.icao24
                        }
                        className="w-full h-full object-cover"
                      />
                      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/45 to-transparent px-3 py-1.5 flex items-center justify-between gap-2 text-[11px] text-slate-200">
                        <span className="truncate flex items-center gap-1">
                          <Camera className="w-3 h-3 text-[#F4B400]" />
                          <span>
                            {photo.photographer || photo.source}
                          </span>
                        </span>
                        <a
                          href={photo.link}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-[#FACC15] hover:underline shrink-0"
                        >
                          <span>Source</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                    </div>
                  ) : null}

                  <div className="p-5 space-y-4 flex-1">
                    <div className="flex items-center justify-between text-xs text-slate-400">
                      <span className="font-semibold">Observed Route & Times</span>
                      {route && (
                        <span className="font-mono text-sky-400">
                          {route.source}
                        </span>
                      )}
                    </div>
                    {route && (route.origin || route.destination) ? (
                      <div className="space-y-3">
                        <div className="flex items-center justify-between gap-3 pt-1">
                          <button
                            type="button"
                            onClick={() =>
                              route.origin &&
                              onNavigate(
                                `/airport/${
                                  route.origin.icaoCode || route.origin.ident
                                }`
                              )
                            }
                            className="text-left hover:text-sky-400 transition-colors"
                          >
                            <div className="text-2xl font-mono font-bold text-slate-100">
                              {route.origin?.iataCode ||
                                route.origin?.icaoCode ||
                                '—'}
                            </div>
                            <div className="text-xs text-slate-400">
                              {route.origin?.name}
                            </div>
                          </button>
                          <Navigation className="w-5 h-5 text-sky-400 rotate-90 shrink-0" />
                          <button
                            type="button"
                            onClick={() =>
                              route.destination &&
                              onNavigate(
                                `/airport/${
                                  route.destination.icaoCode ||
                                  route.destination.ident
                                }`
                              )
                            }
                            className="text-right hover:text-sky-400 transition-colors"
                          >
                            <div className="text-2xl font-mono font-bold text-slate-100">
                              {route.destination?.iataCode ||
                                route.destination?.icaoCode ||
                                '—'}
                            </div>
                            <div className="text-xs text-slate-400">
                              {route.destination?.name}
                            </div>
                          </button>
                        </div>

                        {progress &&
                          progress.progressPercent !== null &&
                          progress.totalDistanceNm !== null && (
                            <div className="space-y-1.5">
                              <div className="h-1.5 bg-slate-800 rounded-full overflow-hidden">
                                <div
                                  className="h-full bg-[#F4B400] rounded-full"
                                  style={{
                                    width: `${progress.progressPercent}%`,
                                  }}
                                />
                              </div>
                              <div className="flex items-center justify-between text-[11px] font-mono text-slate-400">
                                <span>
                                  {progress.flownDistanceNm?.toLocaleString()} NM
                                </span>
                                <span className="text-[#FACC15]">
                                  {progress.progressPercent}% ·{' '}
                                  {progress.totalDistanceNm.toLocaleString()} NM total
                                </span>
                                <span>
                                  {progress.remainingDistanceNm?.toLocaleString()}{' '}
                                  NM left
                                </span>
                              </div>
                            </div>
                          )}
                      </div>
                    ) : (
                      <p className="text-xs text-slate-400 leading-relaxed">
                        Origin and destination airports are not verified in the
                        open ADS-B routeset for this callsign.
                      </p>
                    )}

                    <div className="border-t border-slate-800 pt-3 grid grid-cols-2 gap-2 text-xs">
                      <div>
                        <div className="text-[11px] text-slate-400 flex items-center gap-1">
                          <Clock className="w-3 h-3 text-[#F4B400]" />
                          <span>Updated</span>
                        </div>
                        <div className="font-mono text-slate-200 mt-0.5">
                          {formatLocalClock(aircraft.lastObservedAt)} (
                          {formatUtcClock(aircraft.lastObservedAt)})
                        </div>
                      </div>
                      {progress?.estimatedArrivalUtc && (
                        <div>
                          <div className="text-[11px] text-slate-400">
                            Est. Arrival (ETE{' '}
                            {formatDurationMinutes(
                              progress.estimatedRemainingMinutes
                            )}
                            )
                          </div>
                          <div className="font-mono text-emerald-400 mt-0.5">
                            {formatLocalClock(progress.estimatedArrivalUtc)} (
                            {formatUtcClock(progress.estimatedArrivalUtc)})
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="border-t border-slate-800 pt-3 flex items-center justify-between text-xs">
                      <span className="text-slate-400">Airframe Dossier</span>
                      <button
                        type="button"
                        onClick={() => onNavigate(`/aircraft/${aircraft.icao24}`)}
                        className="text-sky-400 hover:underline font-medium"
                      >
                        View Airframe Log →
                      </button>
                    </div>
                  </div>
                </div>

                <div className="lg:col-span-2 rounded-xl bg-[#0B1018] border border-slate-800 p-5">
                  <h2 className="text-xs font-semibold text-slate-400 mb-3">
                    Live Transponder Telemetry
                  </h2>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="p-3 rounded-lg bg-[#111824] border border-slate-800/80">
                      <div className="text-[11px] text-slate-400">Altitude</div>
                      <div className="text-base font-mono font-semibold text-slate-100 mt-0.5">
                        {formatAltitude(
                          aircraft.altitudeFt,
                          preferences.altitudeUnit,
                          aircraft.onGround
                        )}
                      </div>
                    </div>
                    <div className="p-3 rounded-lg bg-[#111824] border border-slate-800/80">
                      <div className="text-[11px] text-slate-400">
                        Ground Speed
                      </div>
                      <div className="text-base font-mono font-semibold text-slate-100 mt-0.5">
                        {formatSpeed(
                          aircraft.groundSpeedKts,
                          preferences.speedUnit
                        )}
                      </div>
                    </div>
                    <div className="p-3 rounded-lg bg-[#111824] border border-slate-800/80">
                      <div className="text-[11px] text-slate-400">Heading</div>
                      <div className="text-base font-mono font-semibold text-slate-100 mt-0.5">
                        {formatHeading(aircraft.headingDeg)}
                      </div>
                    </div>
                    <div className="p-3 rounded-lg bg-[#111824] border border-slate-800/80">
                      <div className="text-[11px] text-slate-400">
                        Vertical Speed
                      </div>
                      <div className="text-base font-mono font-semibold text-slate-100 mt-0.5">
                        {formatVerticalRate(aircraft.verticalRateFpm)}
                      </div>
                    </div>
                    <div className="p-3 rounded-lg bg-[#111824] border border-slate-800/80">
                      <div className="text-[11px] text-slate-400">Squawk</div>
                      <div className="text-base font-mono font-semibold text-amber-300 mt-0.5">
                        {aircraft.squawk || '—'}
                      </div>
                    </div>
                    <div className="p-3 rounded-lg bg-[#111824] border border-slate-800/80">
                      <div className="text-[11px] text-slate-400">Category</div>
                      <div className="text-sm font-medium text-slate-100 mt-1">
                        {categoryLabel(aircraft.aircraftClass)}
                      </div>
                    </div>
                    <div className="p-3 rounded-lg bg-[#111824] border border-slate-800/80">
                      <div className="text-[11px] text-slate-400">Position</div>
                      <div className="text-xs font-mono text-slate-200 mt-1">
                        {formatCoord(aircraft.latitude, true)}
                        <br />
                        {formatCoord(aircraft.longitude, false)}
                      </div>
                    </div>
                    <div className="p-3 rounded-lg bg-[#111824] border border-slate-800/80">
                      <div className="text-[11px] text-slate-400">
                        Last Observed
                      </div>
                      <div className="text-sm font-mono text-sky-400 mt-1">
                        {formatRelativeTime(aircraft.lastObservedAt)}
                      </div>
                      <div className="text-[11px] font-mono text-slate-500">
                        {aircraft.provider}
                      </div>
                    </div>
                  </div>

                  {(aircraft.aircraftDescription ||
                    aircraft.registeredOwner ||
                    aircraft.selectedAltitudeFt !== null &&
                      aircraft.selectedAltitudeFt !== undefined ||
                    aircraft.indicatedAirspeedKts !== null &&
                      aircraft.indicatedAirspeedKts !== undefined ||
                    aircraft.mach !== null && aircraft.mach !== undefined) && (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-3 pt-3 border-t border-slate-800/80">
                      {aircraft.aircraftDescription && (
                        <div className="p-3 rounded-lg bg-[#111824] border border-slate-800/80">
                          <div className="text-[11px] text-slate-400">
                            Airframe Model
                          </div>
                          <div className="text-xs font-medium text-slate-100 mt-1">
                            {aircraft.aircraftDescription}
                          </div>
                        </div>
                      )}
                      {aircraft.registeredOwner && (
                        <div className="p-3 rounded-lg bg-[#111824] border border-slate-800/80">
                          <div className="text-[11px] text-slate-400">
                            Registered Owner
                          </div>
                          <div className="text-xs font-medium text-slate-100 mt-1">
                            {aircraft.registeredOwner}
                          </div>
                        </div>
                      )}
                      {aircraft.selectedAltitudeFt !== null &&
                        aircraft.selectedAltitudeFt !== undefined && (
                          <div className="p-3 rounded-lg bg-[#111824] border border-slate-800/80">
                            <div className="text-[11px] text-slate-400">
                              MCP Selected Alt
                            </div>
                            <div className="text-sm font-mono text-slate-100 mt-1">
                              {formatAltitude(
                                aircraft.selectedAltitudeFt,
                                preferences.altitudeUnit
                              )}
                            </div>
                          </div>
                        )}
                      {(aircraft.indicatedAirspeedKts !== null &&
                        aircraft.indicatedAirspeedKts !== undefined) ||
                      (aircraft.mach !== null && aircraft.mach !== undefined) ? (
                        <div className="p-3 rounded-lg bg-[#111824] border border-slate-800/80">
                          <div className="text-[11px] text-slate-400">
                            IAS / Mach
                          </div>
                          <div className="text-sm font-mono text-slate-100 mt-1">
                            {aircraft.indicatedAirspeedKts
                              ? `${aircraft.indicatedAirspeedKts} kt`
                              : '—'}
                            {aircraft.mach ? ` · M ${aircraft.mach.toFixed(2)}` : ''}
                          </div>
                        </div>
                      ) : null}
                    </div>
                  )}
                </div>
              </div>

              {/* Observed Altitude Profile Chart */}
              <div className="rounded-xl bg-[#0B1018] border border-slate-800 p-5">
                <div className="flex items-center justify-between mb-3">
                  <h2 className="text-sm font-display font-semibold text-slate-100">
                    Observed Altitude Track ({track.length} points)
                  </h2>
                  <span className="text-xs font-mono text-slate-400">
                    Peak: {maxAlt.toLocaleString()} ft
                  </span>
                </div>
                {altPoints.length >= 2 ? (
                  <svg
                    viewBox="0 0 600 160"
                    className="w-full h-44 bg-[#070A0F] rounded-lg border border-slate-800/80 p-2"
                    role="img"
                    aria-label="Observed altitude profile chart"
                  >
                    <line
                      x1="0"
                      y1="20"
                      x2="600"
                      y2="20"
                      stroke="#1E293B"
                      strokeDasharray="4 4"
                    />
                    <line
                      x1="0"
                      y1="80"
                      x2="600"
                      y2="80"
                      stroke="#1E293B"
                      strokeDasharray="4 4"
                    />
                    <line
                      x1="0"
                      y1="140"
                      x2="600"
                      y2="140"
                      stroke="#1E293B"
                    />
                    <polyline
                      fill="none"
                      stroke="#38BDF8"
                      strokeWidth="2.5"
                      points={svgPoints}
                    />
                  </svg>
                ) : (
                  <p className="text-xs text-slate-400 py-6 text-center bg-[#070A0F] rounded-lg border border-slate-800/80">
                    Keep tracking this flight to accumulate observed altitude
                    samples.
                  </p>
                )}
              </div>
            </>
          )
        )}
      </div>
    </main>
  );
}
