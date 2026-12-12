import React, { useState } from 'react';
import {
  ArrowUpRight,
  Bookmark,
  Camera,
  Clock,
  Crosshair,
  ExternalLink,
  Gauge,
  MapPin,
  Navigation,
  Plane,
  PlaneLanding,
  PlaneTakeoff,
  Star,
  Wind,
  X,
} from 'lucide-react';
import {
  AircraftPhoto,
  AircraftState,
  AirportSummary,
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

interface DetailsSidebarProps {
  selectedAircraft: AircraftState | null;
  selectedTrack: TrackPoint[];
  selectedRoute: VerifiedRoute | null;
  selectedPhoto: AircraftPhoto | null;
  selectedProgress: FlightProgressInfo | null;
  loadingAircraftDetails: boolean;
  followAircraft: boolean;
  onToggleFollow: () => void;
  selectedAirport: AirportSummary | null;
  airportTraffic: Array<
    AircraftState & {
      distanceNm: number;
      movement: 'approaching' | 'departing' | 'ground' | 'overflying';
    }
  >;
  loadingAirportTraffic: boolean;
  onClose: () => void;
  onSelectAircraft: (ac: AircraftState) => void;
  onSelectAirport: (ap: AirportSummary) => void;
  onNavigate: (path: string) => void;
}

export function DetailsSidebar({
  selectedAircraft,
  selectedTrack,
  selectedRoute,
  selectedPhoto,
  selectedProgress,
  loadingAircraftDetails,
  followAircraft,
  onToggleFollow,
  selectedAirport,
  airportTraffic,
  loadingAirportTraffic,
  onClose,
  onSelectAircraft,
  onSelectAirport,
  onNavigate,
}: DetailsSidebarProps) {
  const {
    user,
    preferences,
    savedFlights,
    saveFlight,
    removeSavedFlight,
    signInWithGoogle,
  } = useAuth();
  const [saving, setSaving] = useState(false);

  if (!selectedAircraft && !selectedAirport) {
    return null;
  }

  const savedRecord = selectedAircraft
    ? savedFlights.find(
        (f) => f.icao24.toLowerCase() === selectedAircraft.icao24.toLowerCase()
      )
    : undefined;

  const handleToggleSave = async (asFavorite: boolean) => {
    if (!selectedAircraft) return;
    if (!user) {
      await signInWithGoogle();
      return;
    }
    setSaving(true);
    try {
      if (savedRecord && !asFavorite) {
        await removeSavedFlight(savedRecord.id);
      } else {
        await saveFlight({
          icao24: selectedAircraft.icao24,
          callsign: selectedAircraft.callsign,
          registration: selectedAircraft.registration,
          aircraftType: selectedAircraft.aircraftType,
          originIcao:
            selectedRoute?.origin?.icaoCode || selectedRoute?.origin?.ident || null,
          destinationIcao:
            selectedRoute?.destination?.icaoCode ||
            selectedRoute?.destination?.ident ||
            null,
          isFavorite: asFavorite
            ? !(savedRecord?.isFavorite ?? false)
            : savedRecord?.isFavorite ?? false,
        });
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <aside
      aria-label="Selected Target Details"
      className="fixed left-3 top-[68px] bottom-20 z-30 w-[356px] max-w-[calc(100vw-24px)] bg-[#141922]/98 backdrop-blur border border-slate-700/90 rounded-xl shadow-2xl flex flex-col overflow-hidden"
    >
      {selectedAircraft && (
        <>
          {/* Iconic FR24 Gold Flight Header */}
          <div className="bg-[#F4B400] text-slate-950 px-4 py-3 flex items-start justify-between gap-3 shrink-0">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Plane className="w-4 h-4 shrink-0" />
                <h2 className="text-lg font-display font-bold font-mono tracking-tight truncate">
                  {selectedAircraft.callsign ||
                    selectedAircraft.icao24.toUpperCase()}
                </h2>
                {selectedAircraft.aircraftType && (
                  <span className="text-xs font-mono font-bold bg-black/15 px-1.5 py-0.5 rounded">
                    {selectedAircraft.aircraftType}
                  </span>
                )}
              </div>
              <div className="text-xs font-medium text-slate-900/90 mt-0.5 truncate">
                {selectedAircraft.operator || categoryLabel(selectedAircraft.aircraftClass)}
                {selectedAircraft.registration
                  ? ` · ${selectedAircraft.registration}`
                  : ''}
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-900 hover:bg-black/15 rounded-md transition-colors shrink-0"
              aria-label="Close aircraft details"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Real Aircraft Photograph Banner */}
          {selectedPhoto ? (
            <div className="relative h-36 w-full bg-[#0D1117] border-b border-slate-800 shrink-0 overflow-hidden group">
              <img
                src={selectedPhoto.imageUrl}
                alt={
                  selectedAircraft.aircraftDescription ||
                  selectedAircraft.registration ||
                  selectedAircraft.callsign ||
                  selectedAircraft.icao24
                }
                className="w-full h-full object-cover"
                loading="lazy"
              />
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/45 to-transparent px-3 py-1.5 flex items-center justify-between gap-2 text-[10px] text-slate-200">
                <span className="flex items-center gap-1 truncate">
                  <Camera className="w-3 h-3 text-[#F4B400] shrink-0" />
                  <span className="truncate">
                    {selectedPhoto.photographer
                      ? `Photo © ${selectedPhoto.photographer}`
                      : `Photo via ${selectedPhoto.source}`}
                  </span>
                </span>
                <a
                  href={selectedPhoto.link}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-0.5 text-[#FACC15] hover:underline shrink-0"
                >
                  <span>{selectedPhoto.source}</span>
                  <ExternalLink className="w-2.5 h-2.5" />
                </a>
              </div>
            </div>
          ) : loadingAircraftDetails ? (
            <div className="h-24 w-full bg-[#111620] border-b border-slate-800 shrink-0 flex items-center justify-center gap-2 text-xs text-slate-400">
              <Camera className="w-3.5 h-3.5 text-slate-500" />
              <span>Loading airframe photo & telemetry...</span>
            </div>
          ) : null}

          {/* Route Origin -> Destination & Progress Strip */}
          <div className="px-4 py-3 bg-[#1B2230] border-b border-slate-700/80 shrink-0">
            {loadingAircraftDetails && !selectedRoute ? (
              <div className="text-xs text-slate-400">
                Checking verified ADS-B route records...
              </div>
            ) : selectedRoute &&
              (selectedRoute.origin || selectedRoute.destination) ? (
              <div className="space-y-2">
                <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      selectedRoute.origin && onSelectAirport(selectedRoute.origin)
                    }
                    className="text-left hover:bg-slate-800/70 p-1 rounded transition-colors min-w-0"
                  >
                    <div className="text-xl font-mono font-bold text-slate-100">
                      {selectedRoute.origin?.iataCode ||
                        selectedRoute.origin?.icaoCode ||
                        selectedRoute.origin?.ident ||
                        '—'}
                    </div>
                    <div className="text-[11px] text-slate-400 truncate">
                      {selectedRoute.origin?.municipality ||
                        selectedRoute.origin?.name ||
                        'Origin'}
                    </div>
                  </button>

                  <div className="flex flex-col items-center px-2">
                    <Navigation className="w-4 h-4 text-[#F4B400] rotate-90" />
                    <span className="text-[10px] font-mono text-slate-400 mt-0.5">
                      {selectedRoute.source}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      selectedRoute.destination &&
                      onSelectAirport(selectedRoute.destination)
                    }
                    className="text-right hover:bg-slate-800/70 p-1 rounded transition-colors min-w-0"
                  >
                    <div className="text-xl font-mono font-bold text-slate-100">
                      {selectedRoute.destination?.iataCode ||
                        selectedRoute.destination?.icaoCode ||
                        selectedRoute.destination?.ident ||
                        '—'}
                    </div>
                    <div className="text-[11px] text-slate-400 truncate">
                      {selectedRoute.destination?.municipality ||
                        selectedRoute.destination?.name ||
                        'Destination'}
                    </div>
                  </button>
                </div>

                {selectedProgress &&
                  selectedProgress.progressPercent !== null &&
                  selectedProgress.totalDistanceNm !== null && (
                    <div className="space-y-1 pt-0.5">
                      <div className="relative h-1.5 bg-slate-800 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-[#F4B400] rounded-full transition-all duration-300"
                          style={{
                            width: `${selectedProgress.progressPercent}%`,
                          }}
                        />
                      </div>
                      <div className="flex items-center justify-between text-[11px] font-mono text-slate-400">
                        <span>
                          {selectedProgress.flownDistanceNm?.toLocaleString()} NM
                          flown
                        </span>
                        <span className="text-[#FACC15] font-semibold">
                          {selectedProgress.progressPercent}%
                        </span>
                        <span>
                          {selectedProgress.remainingDistanceNm?.toLocaleString()}{' '}
                          NM left
                        </span>
                      </div>
                    </div>
                  )}
              </div>
            ) : (
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>Origin/destination not broadcast via ADS-B</span>
                <span className="font-mono text-slate-300">
                  {selectedAircraft.onGround ? 'GND' : 'AIR'}
                </span>
              </div>
            )}
          </div>

          {/* FR24 Action Toolbar */}
          <div className="px-4 py-2.5 border-b border-slate-800 flex items-center gap-2 shrink-0 bg-[#141922]">
            <button
              type="button"
              onClick={onToggleFollow}
              className={`flex-1 h-8 px-2.5 rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 border transition-colors ${
                followAircraft
                  ? 'bg-[#F4B400] border-[#F4B400] text-slate-950'
                  : 'bg-[#1B2230] border-slate-700 text-slate-200 hover:bg-slate-800'
              }`}
            >
              <Crosshair className="w-3.5 h-3.5" />
              <span>{followAircraft ? 'Following' : 'Follow'}</span>
            </button>

            <button
              type="button"
              disabled={saving}
              onClick={() => handleToggleSave(false)}
              className={`h-8 px-2.5 rounded-md text-xs font-medium flex items-center gap-1.5 border transition-colors ${
                savedRecord
                  ? 'bg-sky-950/70 border-sky-500/70 text-sky-300'
                  : 'bg-[#1B2230] border-slate-700 text-slate-200 hover:bg-slate-800'
              }`}
              title="Save flight"
            >
              <Bookmark className="w-3.5 h-3.5" />
              <span>{savedRecord ? 'Saved' : 'Save'}</span>
            </button>

            <button
              type="button"
              disabled={saving}
              onClick={() => handleToggleSave(true)}
              className={`h-8 px-2.5 rounded-md text-xs font-medium flex items-center gap-1 border transition-colors ${
                savedRecord?.isFavorite
                  ? 'bg-amber-950/80 border-[#F4B400] text-[#FACC15]'
                  : 'bg-[#1B2230] border-slate-700 text-slate-200 hover:bg-slate-800'
              }`}
              aria-label="Favorite aircraft"
            >
              <Star className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {/* Altitude Trail Gradient Legend */}
            {selectedTrack.length >= 2 && (
              <div className="flex items-center justify-between text-[11px] text-slate-400">
                <span>Observed Track ({selectedTrack.length} pts)</span>
                <div className="flex items-center gap-1.5 font-mono">
                  <span className="text-[#FACC15]">0k</span>
                  <span className="w-16 h-1.5 rounded-full bg-gradient-to-r from-[#FACC15] via-[#4ADE80] via-[#38BDF8] to-[#A855F7]" />
                  <span className="text-[#C084FC]">40k ft</span>
                </div>
              </div>
            )}

            {/* Flight Times & ETA */}
            {(selectedProgress?.estimatedArrivalUtc ||
              selectedRoute?.scheduledDeparture ||
              selectedRoute?.scheduledArrival ||
              selectedProgress?.observedStartUtc) && (
              <section className="rounded-lg bg-[#1B2230] border border-slate-800 p-3 space-y-2 text-xs">
                <div className="flex items-center justify-between text-[11px] font-semibold text-slate-300">
                  <span className="flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-[#F4B400]" />
                    <span>Flight Times & ETA</span>
                  </span>
                  {selectedProgress?.estimatedRemainingMinutes !== null &&
                    selectedProgress?.estimatedRemainingMinutes !== undefined && (
                      <span className="font-mono text-[#FACC15]">
                        ETE{' '}
                        {formatDurationMinutes(
                          selectedProgress.estimatedRemainingMinutes
                        )}
                      </span>
                    )}
                </div>

                <div className="grid grid-cols-2 gap-2 pt-0.5">
                  {selectedRoute?.scheduledDeparture && (
                    <div>
                      <div className="text-[10px] text-slate-400">
                        {selectedRoute.actualDeparture
                          ? 'Actual Departure'
                          : 'Sched. Departure'}
                      </div>
                      <div className="font-mono text-slate-100">
                        {formatLocalClock(
                          selectedRoute.actualDeparture ||
                            selectedRoute.scheduledDeparture
                        )}{' '}
                        <span className="text-slate-400 text-[10px]">
                          (
                          {formatUtcClock(
                            selectedRoute.actualDeparture ||
                              selectedRoute.scheduledDeparture
                          )}
                          )
                        </span>
                      </div>
                    </div>
                  )}

                  {(selectedRoute?.estimatedArrival ||
                    selectedRoute?.scheduledArrival ||
                    selectedProgress?.estimatedArrivalUtc) && (
                    <div>
                      <div className="text-[10px] text-slate-400">
                        {selectedRoute?.estimatedArrival
                          ? 'Est. Arrival'
                          : selectedRoute?.scheduledArrival
                          ? 'Sched. Arrival'
                          : 'Est. Arrival (GS)'}
                      </div>
                      <div className="font-mono text-emerald-400 font-semibold">
                        {formatLocalClock(
                          selectedRoute?.estimatedArrival ||
                            selectedRoute?.scheduledArrival ||
                            selectedProgress?.estimatedArrivalUtc
                        )}{' '}
                        <span className="text-slate-400 font-normal text-[10px]">
                          (
                          {formatUtcClock(
                            selectedRoute?.estimatedArrival ||
                              selectedRoute?.scheduledArrival ||
                              selectedProgress?.estimatedArrivalUtc
                          )}
                          )
                        </span>
                      </div>
                    </div>
                  )}

                  {selectedProgress?.observedStartUtc && (
                    <div>
                      <div className="text-[10px] text-slate-400">
                        Track Observed Since
                      </div>
                      <div className="font-mono text-slate-200">
                        {formatLocalClock(selectedProgress.observedStartUtc)}{' '}
                        <span className="text-slate-400 text-[10px]">
                          (
                          {formatDurationMinutes(
                            selectedProgress.observedDurationMinutes
                          )}
                          )
                        </span>
                      </div>
                    </div>
                  )}

                  <div>
                    <div className="text-[10px] text-slate-400">
                      Last Telemetry Update
                    </div>
                    <div className="font-mono text-slate-200">
                      {formatLocalClock(selectedAircraft.lastObservedAt)}{' '}
                      <span className="text-slate-400 text-[10px]">
                        ({formatUtcClock(selectedAircraft.lastObservedAt)})
                      </span>
                    </div>
                  </div>
                </div>
              </section>
            )}

            {/* Primary Telemetry Readout */}
            <section>
              <div className="grid grid-cols-2 gap-2">
                <div className="p-2.5 rounded-lg bg-[#1B2230] border border-slate-800">
                  <div className="text-[11px] text-slate-400">Altitude</div>
                  <div className="text-sm font-mono font-semibold text-slate-100 mt-0.5">
                    {formatAltitude(
                      selectedAircraft.altitudeFt,
                      preferences.altitudeUnit,
                      selectedAircraft.onGround
                    )}
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-[#1B2230] border border-slate-800">
                  <div className="text-[11px] text-slate-400">Ground Speed</div>
                  <div className="text-sm font-mono font-semibold text-slate-100 mt-0.5">
                    {formatSpeed(
                      selectedAircraft.groundSpeedKts,
                      preferences.speedUnit
                    )}
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-[#1B2230] border border-slate-800">
                  <div className="text-[11px] text-slate-400">Track / Heading</div>
                  <div className="text-sm font-mono font-semibold text-slate-100 mt-0.5">
                    {formatHeading(selectedAircraft.headingDeg)}
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-[#1B2230] border border-slate-800">
                  <div className="text-[11px] text-slate-400">
                    Vertical Speed
                  </div>
                  <div className="text-sm font-mono font-semibold text-slate-100 mt-0.5">
                    {formatVerticalRate(selectedAircraft.verticalRateFpm)}
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-[#1B2230] border border-slate-800">
                  <div className="text-[11px] text-slate-400">Squawk</div>
                  <div className="text-sm font-mono font-semibold text-[#FACC15] mt-0.5">
                    {selectedAircraft.squawk || '—'}
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-[#1B2230] border border-slate-800">
                  <div className="text-[11px] text-slate-400">Status</div>
                  <div className="text-sm font-medium text-slate-100 mt-0.5">
                    {selectedAircraft.onGround ? 'On Ground' : 'Airborne'}
                  </div>
                </div>
              </div>
            </section>

            {/* Avionics, Airspeed & Weather Readouts (when broadcast via Mode-S / ADS-B) */}
            {(selectedAircraft.indicatedAirspeedKts !== null &&
              selectedAircraft.indicatedAirspeedKts !== undefined) ||
            (selectedAircraft.mach !== null &&
              selectedAircraft.mach !== undefined) ||
            (selectedAircraft.selectedAltitudeFt !== null &&
              selectedAircraft.selectedAltitudeFt !== undefined) ||
            (selectedAircraft.windSpeedKts !== null &&
              selectedAircraft.windSpeedKts !== undefined) ||
            (selectedAircraft.outsideAirTempC !== null &&
              selectedAircraft.outsideAirTempC !== undefined) ? (
              <section className="rounded-lg bg-[#1B2230] border border-slate-800 p-3 space-y-2 text-xs">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-300">
                  <Gauge className="w-3.5 h-3.5 text-sky-400" />
                  <span>Avionics & Atmospheric</span>
                </div>
                <div className="grid grid-cols-2 gap-y-2 gap-x-3">
                  {selectedAircraft.selectedAltitudeFt !== null &&
                    selectedAircraft.selectedAltitudeFt !== undefined && (
                      <div>
                        <div className="text-[10px] text-slate-400">
                          MCP / Selected Alt
                        </div>
                        <div className="font-mono text-slate-100">
                          {formatAltitude(
                            selectedAircraft.selectedAltitudeFt,
                            preferences.altitudeUnit
                          )}
                        </div>
                      </div>
                    )}
                  {selectedAircraft.geometricAltitudeFt !== null &&
                    selectedAircraft.geometricAltitudeFt !== undefined && (
                      <div>
                        <div className="text-[10px] text-slate-400">
                          GPS Alt (Geom)
                        </div>
                        <div className="font-mono text-slate-100">
                          {formatAltitude(
                            selectedAircraft.geometricAltitudeFt,
                            preferences.altitudeUnit
                          )}
                        </div>
                      </div>
                    )}
                  {selectedAircraft.indicatedAirspeedKts !== null &&
                    selectedAircraft.indicatedAirspeedKts !== undefined && (
                      <div>
                        <div className="text-[10px] text-slate-400">
                          IAS / TAS
                        </div>
                        <div className="font-mono text-slate-100">
                          {selectedAircraft.indicatedAirspeedKts} kt
                          {selectedAircraft.trueAirspeedKts
                            ? ` / ${selectedAircraft.trueAirspeedKts} kt`
                            : ''}
                        </div>
                      </div>
                    )}
                  {selectedAircraft.mach !== null &&
                    selectedAircraft.mach !== undefined && (
                      <div>
                        <div className="text-[10px] text-slate-400">Mach</div>
                        <div className="font-mono text-slate-100">
                          M {selectedAircraft.mach.toFixed(2)}
                        </div>
                      </div>
                    )}
                  {selectedAircraft.windSpeedKts !== null &&
                    selectedAircraft.windSpeedKts !== undefined && (
                      <div>
                        <div className="text-[10px] text-slate-400 flex items-center gap-1">
                          <Wind className="w-2.5 h-2.5" />
                          <span>Aloft Wind</span>
                        </div>
                        <div className="font-mono text-slate-100">
                          {formatHeading(selectedAircraft.windDirectionDeg ?? null)}{' '}
                          / {selectedAircraft.windSpeedKts} kt
                        </div>
                      </div>
                    )}
                  {(selectedAircraft.outsideAirTempC !== null &&
                    selectedAircraft.outsideAirTempC !== undefined) ||
                  (selectedAircraft.barometricQnhHpa !== null &&
                    selectedAircraft.barometricQnhHpa !== undefined) ? (
                    <div>
                      <div className="text-[10px] text-slate-400">OAT / QNH</div>
                      <div className="font-mono text-slate-100">
                        {selectedAircraft.outsideAirTempC !== null &&
                        selectedAircraft.outsideAirTempC !== undefined
                          ? `${selectedAircraft.outsideAirTempC}°C`
                          : '—'}{' '}
                        ·{' '}
                        {selectedAircraft.barometricQnhHpa !== null &&
                        selectedAircraft.barometricQnhHpa !== undefined
                          ? `${selectedAircraft.barometricQnhHpa} hPa`
                          : '—'}
                      </div>
                    </div>
                  ) : null}
                </div>
              </section>
            ) : null}

            {/* Airframe, Coordinates & Source Metadata */}
            <section className="border-t border-slate-800 pt-3 space-y-2 text-xs">
              {selectedAircraft.aircraftDescription && (
                <div className="flex justify-between gap-2">
                  <span className="text-slate-400 shrink-0">Aircraft Model</span>
                  <span className="text-slate-100 font-medium text-right truncate">
                    {selectedAircraft.aircraftDescription}
                  </span>
                </div>
              )}
              {(selectedAircraft.registeredOwner || selectedAircraft.operator) && (
                <div className="flex justify-between gap-2">
                  <span className="text-slate-400 shrink-0">Owner / Airline</span>
                  <span className="text-slate-200 text-right truncate">
                    {selectedAircraft.registeredOwner || selectedAircraft.operator}
                  </span>
                </div>
              )}
              {selectedAircraft.registration && (
                <div className="flex justify-between">
                  <span className="text-slate-400">Registration</span>
                  <span className="font-mono text-slate-200">
                    {selectedAircraft.registration}
                  </span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-slate-400">ICAO 24-bit Hex</span>
                <span className="font-mono text-slate-200">
                  {selectedAircraft.icao24.toUpperCase()}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Latitude / Longitude</span>
                <span className="font-mono text-slate-200">
                  {formatCoord(selectedAircraft.latitude, true)} ·{' '}
                  {formatCoord(selectedAircraft.longitude, false)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Last Observed</span>
                <span className="font-mono text-slate-200">
                  {formatRelativeTime(selectedAircraft.lastObservedAt)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Data Feed</span>
                <span className="font-mono text-[#F4B400]">
                  {selectedAircraft.provider}
                </span>
              </div>
            </section>

            {/* Dedicated Dossier Links */}
            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => onNavigate(`/flight/${selectedAircraft.icao24}`)}
                className="h-9 px-3 rounded-lg bg-[#1B2230] hover:bg-slate-800 border border-slate-700 text-xs font-medium text-slate-100 flex items-center justify-center gap-1.5 transition-colors"
              >
                <span>Flight Details</span>
                <ArrowUpRight className="w-3.5 h-3.5 text-[#F4B400]" />
              </button>
              <button
                type="button"
                onClick={() =>
                  onNavigate(`/aircraft/${selectedAircraft.icao24}`)
                }
                className="h-9 px-3 rounded-lg bg-[#1B2230] hover:bg-slate-800 border border-slate-700 text-xs font-medium text-slate-100 flex items-center justify-center gap-1.5 transition-colors"
              >
                <span>Airframe Log</span>
                <ArrowUpRight className="w-3.5 h-3.5 text-[#F4B400]" />
              </button>
            </div>
          </div>
        </>
      )}

      {!selectedAircraft && selectedAirport && (
        <>
          {/* Iconic FR24 Blue Airport Header */}
          <div className="bg-[#1D4ED8] text-white px-4 py-3.5 flex items-start justify-between gap-3 shrink-0">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs font-mono text-blue-100">
                <MapPin className="w-3.5 h-3.5" />
                <span>
                  {selectedAirport.iataCode || selectedAirport.ident}
                  {selectedAirport.icaoCode &&
                  selectedAirport.icaoCode !== selectedAirport.iataCode
                    ? ` / ${selectedAirport.icaoCode}`
                    : ''}
                </span>
              </div>
              <h2 className="text-base font-display font-bold mt-1 leading-snug">
                {selectedAirport.name}
              </h2>
              <div className="text-xs text-blue-100/90 mt-0.5">
                {selectedAirport.municipality
                  ? `${selectedAirport.municipality}, `
                  : ''}
                {selectedAirport.isoCountry || 'Global'}
                {selectedAirport.elevationFt !== null
                  ? ` · ${selectedAirport.elevationFt.toLocaleString()} ft elev`
                  : ''}
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-white/90 hover:bg-black/20 rounded-md transition-colors shrink-0"
              aria-label="Close airport details"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="px-4 py-2.5 border-b border-slate-800 flex items-center justify-between bg-[#1B2230] shrink-0">
            <span className="text-xs font-mono text-slate-300">
              {formatCoord(selectedAirport.latitude, true)} ·{' '}
              {formatCoord(selectedAirport.longitude, false)}
            </span>
            <button
              type="button"
              onClick={() =>
                onNavigate(
                  `/airport/${
                    selectedAirport.icaoCode || selectedAirport.ident
                  }`
                )
              }
              className="text-xs font-semibold text-[#FACC15] hover:underline flex items-center gap-1"
            >
              <span>Airport Board</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            <div className="grid grid-cols-2 gap-2.5">
              <div className="p-2.5 rounded-lg bg-[#1B2230] border border-slate-800">
                <div className="text-[11px] text-slate-400 flex items-center gap-1">
                  <PlaneLanding className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Approaching</span>
                </div>
                <div className="text-base font-mono font-semibold text-slate-100 mt-0.5">
                  {
                    airportTraffic.filter((t) => t.movement === 'approaching')
                      .length
                  }
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-[#1B2230] border border-slate-800">
                <div className="text-[11px] text-slate-400 flex items-center gap-1">
                  <PlaneTakeoff className="w-3.5 h-3.5 text-[#FACC15]" />
                  <span>Departing</span>
                </div>
                <div className="text-base font-mono font-semibold text-slate-100 mt-0.5">
                  {
                    airportTraffic.filter((t) => t.movement === 'departing')
                      .length
                  }
                </div>
              </div>
            </div>

            <div>
              <h3 className="text-xs font-semibold text-slate-400 mb-2">
                Nearby Airspace (65 NM radius)
              </h3>
              {loadingAirportTraffic ? (
                <div className="text-xs text-slate-400 py-4">
                  Scanning live ADS-B traffic near airport...
                </div>
              ) : airportTraffic.length === 0 ? (
                <div className="text-xs text-slate-400 py-4">
                  No live ADS-B targets currently reported within 65 NM.
                </div>
              ) : (
                <div className="divide-y divide-slate-800 border border-slate-800 rounded-lg bg-[#1B2230]">
                  {airportTraffic.slice(0, 30).map((ac) => (
                    <button
                      key={ac.icao24}
                      type="button"
                      onClick={() => onSelectAircraft(ac)}
                      className="w-full px-3 py-2.5 text-left hover:bg-slate-800/80 flex items-center justify-between gap-2 transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-mono font-semibold text-[#FACC15] truncate">
                          {ac.callsign || ac.icao24.toUpperCase()}
                          {ac.aircraftType ? ` · ${ac.aircraftType}` : ''}
                        </div>
                        <div className="text-[11px] text-slate-400 capitalize mt-0.5">
                          {ac.movement} ·{' '}
                          <span className="font-mono">{ac.distanceNm} NM</span>
                        </div>
                      </div>
                      <div className="text-right font-mono text-[11px] text-slate-200 shrink-0">
                        <div>
                          {formatAltitude(
                            ac.altitudeFt,
                            preferences.altitudeUnit,
                            ac.onGround
                          )}
                        </div>
                        <div className="text-slate-400">
                          {formatSpeed(ac.groundSpeedKts, preferences.speedUnit)}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </aside>
  );
}
