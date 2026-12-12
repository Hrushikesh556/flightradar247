import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Camera,
  ExternalLink,
  Map as MapIcon,
  Star,
} from 'lucide-react';
import {
  AircraftPhoto,
  AircraftState,
  TrackPoint,
} from '../types/aviation.ts';
import {
  categoryLabel,
  formatAltitude,
  formatHeading,
  formatSpeed,
} from '../utils/formatters.ts';
import { useAuth } from '../context/AuthContext.tsx';

interface AircraftPageProps {
  icao24: string;
  onNavigate: (path: string) => void;
  onFocusOnMap: (ac: AircraftState) => void;
}

export function AircraftPage({
  icao24,
  onNavigate,
  onFocusOnMap,
}: AircraftPageProps) {
  const { user, preferences, savedFlights, saveFlight, removeSavedFlight, signInWithGoogle } =
    useAuth();
  const [aircraft, setAircraft] = useState<AircraftState | null>(null);
  const [track, setTrack] = useState<TrackPoint[]>([]);
  const [photo, setPhoto] = useState<AircraftPhoto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetch(`/api/aircraft/${encodeURIComponent(icao24)}`)
      .then(async (res) => {
        if (!res.ok) throw new Error('Airframe not currently observed');
        return res.json();
      })
      .then((data) => {
        if (active) {
          setAircraft(data.aircraft);
          setTrack(data.track || []);
          setPhoto(data.photo || null);
        }
      })
      .catch((err: unknown) => {
        if (active) {
          setError(
            err instanceof Error ? err.message : 'Unable to load airframe'
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [icao24]);

  const saved = savedFlights.find(
    (f) => f.icao24.toLowerCase() === icao24.toLowerCase()
  );

  const toggleFavorite = async () => {
    if (!user) {
      await signInWithGoogle();
      return;
    }
    if (!aircraft) return;
    if (saved?.isFavorite) {
      await removeSavedFlight(saved.id);
    } else {
      await saveFlight({
        icao24: aircraft.icao24,
        callsign: aircraft.callsign,
        registration: aircraft.registration,
        aircraftType: aircraft.aircraftType,
        isFavorite: true,
      });
    }
  };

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
                Airframe {icao24.toUpperCase()}
              </h1>
              <p className="text-xs text-slate-400">
                {aircraft?.registration
                  ? `Registration ${aircraft.registration}`
                  : 'Mode-S Hex Transponder'}
                {aircraft?.aircraftType ? ` · Type ${aircraft.aircraftType}` : ''}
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
                <span>Show on Map</span>
              </button>
              <button
                type="button"
                onClick={toggleFavorite}
                className={`h-9 px-3 rounded-lg border text-xs font-medium flex items-center gap-1.5 ${
                  saved?.isFavorite
                    ? 'bg-amber-950/70 border-amber-500 text-amber-300'
                    : 'bg-[#111824] border-slate-800 text-slate-200 hover:bg-slate-800'
                }`}
              >
                <Star className="w-3.5 h-3.5" />
                <span>
                  {saved?.isFavorite ? 'Favorited Airframe' : 'Favorite Airframe'}
                </span>
              </button>
            </div>
          )}
        </div>

        {loading ? (
          <div className="p-8 rounded-xl bg-[#0B1018] border border-slate-800 text-sm text-slate-400">
            Loading airframe record...
          </div>
        ) : error && !aircraft ? (
          <div className="p-8 rounded-xl bg-[#0B1018] border border-rose-900/60 text-sm text-rose-300">
            {error}
          </div>
        ) : (
          <>
            {photo && (
              <div className="rounded-xl bg-[#0B1018] border border-slate-800 overflow-hidden grid grid-cols-1 md:grid-cols-[340px_1fr]">
                <div className="relative h-52 md:h-auto bg-[#070A0F]">
                  <img
                    src={photo.imageUrl}
                    alt={
                      aircraft?.aircraftDescription ||
                      aircraft?.registration ||
                      icao24
                    }
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="p-5 flex flex-col justify-between gap-3">
                  <div>
                    <div className="text-xs font-semibold text-slate-400">
                      Airframe Identity
                    </div>
                    <div className="text-lg font-display font-bold text-slate-100 mt-1">
                      {aircraft?.aircraftDescription ||
                        aircraft?.aircraftType ||
                        'Observed Airframe'}
                    </div>
                    <div className="text-xs text-slate-300 mt-1">
                      {aircraft?.registeredOwner ||
                        aircraft?.operator ||
                        'Private / Unlisted Operator'}
                    </div>
                  </div>
                  <div className="flex items-center justify-between text-xs text-slate-400 border-t border-slate-800 pt-3">
                    <span className="flex items-center gap-1.5">
                      <Camera className="w-3.5 h-3.5 text-[#F4B400]" />
                      <span>
                        {photo.photographer
                          ? `Photo © ${photo.photographer}`
                          : `Photo via ${photo.source}`}
                      </span>
                    </span>
                    <a
                      href={photo.link}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[#FACC15] hover:underline"
                    >
                      <span>View on {photo.source}</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                </div>
              </div>
            )}

            {aircraft && (
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                <div className="p-3.5 rounded-xl bg-[#0B1018] border border-slate-800">
                  <div className="text-[11px] text-slate-400">ICAO24 Hex</div>
                  <div className="text-sm font-mono font-semibold text-slate-100 mt-1">
                    {aircraft.icao24.toUpperCase()}
                  </div>
                </div>
                <div className="p-3.5 rounded-xl bg-[#0B1018] border border-slate-800">
                  <div className="text-[11px] text-slate-400">Registration</div>
                  <div className="text-sm font-mono font-semibold text-slate-100 mt-1">
                    {aircraft.registration || 'Unknown'}
                  </div>
                </div>
                <div className="p-3.5 rounded-xl bg-[#0B1018] border border-slate-800">
                  <div className="text-[11px] text-slate-400">ICAO Type</div>
                  <div className="text-sm font-mono font-semibold text-slate-100 mt-1">
                    {aircraft.aircraftType || 'Unknown'}
                  </div>
                </div>
                <div className="p-3.5 rounded-xl bg-[#0B1018] border border-slate-800">
                  <div className="text-[11px] text-slate-400">Class</div>
                  <div className="text-sm font-medium text-slate-100 mt-1">
                    {categoryLabel(aircraft.aircraftClass)}
                  </div>
                </div>
                <div className="p-3.5 rounded-xl bg-[#0B1018] border border-slate-800">
                  <div className="text-[11px] text-slate-400">Active Callsign</div>
                  <div className="text-sm font-mono font-semibold text-sky-400 mt-1">
                    {aircraft.callsign || '—'}
                  </div>
                </div>
              </div>
            )}

            <div className="rounded-xl bg-[#0B1018] border border-slate-800 overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
                <h2 className="text-sm font-display font-semibold text-slate-100">
                  Observed Position History
                </h2>
                <span className="text-xs font-mono text-slate-400">
                  {track.length} records
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#111824] text-slate-400 border-b border-slate-800">
                    <tr>
                      <th className="py-2.5 px-4 font-medium">Observed UTC</th>
                      <th className="py-2.5 px-4 font-medium">Latitude</th>
                      <th className="py-2.5 px-4 font-medium">Longitude</th>
                      <th className="py-2.5 px-4 font-medium text-right">
                        Altitude
                      </th>
                      <th className="py-2.5 px-4 font-medium text-right">
                        Speed
                      </th>
                      <th className="py-2.5 px-4 font-medium text-right">
                        Heading
                      </th>
                      <th className="py-2.5 px-4 font-medium">Provider</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70 font-mono">
                    {track.length === 0 ? (
                      <tr>
                        <td
                          colSpan={7}
                          className="py-6 px-4 text-center text-slate-400 font-sans"
                        >
                          No historical positions recorded yet for this
                          airframe.
                        </td>
                      </tr>
                    ) : (
                      [...track].reverse().map((pt, idx) => (
                        <tr
                          key={`${pt.observedAt}-${idx}`}
                          className="hover:bg-slate-900/50"
                        >
                          <td className="py-2.5 px-4 text-slate-300">
                            {new Date(pt.observedAt).toISOString().replace('T', ' ').slice(0, 19)}
                          </td>
                          <td className="py-2.5 px-4 text-slate-200">
                            {pt.latitude.toFixed(4)}
                          </td>
                          <td className="py-2.5 px-4 text-slate-200">
                            {pt.longitude.toFixed(4)}
                          </td>
                          <td className="py-2.5 px-4 text-right text-slate-200">
                            {formatAltitude(
                              pt.altitudeFt,
                              preferences.altitudeUnit
                            )}
                          </td>
                          <td className="py-2.5 px-4 text-right text-slate-200">
                            {formatSpeed(
                              pt.groundSpeedKts,
                              preferences.speedUnit
                            )}
                          </td>
                          <td className="py-2.5 px-4 text-right text-slate-200">
                            {formatHeading(pt.headingDeg)}
                          </td>
                          <td className="py-2.5 px-4 text-sky-400">
                            {pt.provider}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </div>
    </main>
  );
}
