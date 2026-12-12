import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Map as MapIcon,
  PlaneLanding,
  PlaneTakeoff,
  Search,
} from 'lucide-react';
import { AircraftState, AirportSummary } from '../types/aviation.ts';
import {
  formatAltitude,
  formatCoord,
  formatHeading,
  formatSpeed,
} from '../utils/formatters.ts';
import { useAuth } from '../context/AuthContext.tsx';

interface AirportPageProps {
  ident: string;
  onNavigate: (path: string) => void;
  onFocusAirportOnMap: (ap: AirportSummary) => void;
}

type NearbyTrafficRow = AircraftState & {
  distanceNm: number;
  movement: 'approaching' | 'departing' | 'ground' | 'overflying';
};

export function AirportPage({
  ident,
  onNavigate,
  onFocusAirportOnMap,
}: AirportPageProps) {
  const { preferences } = useAuth();
  const [airport, setAirport] = useState<AirportSummary | null>(null);
  const [nearby, setNearby] = useState<NearbyTrafficRow[]>([]);
  const [filterMode, setFilterMode] = useState<
    'all' | 'approaching' | 'departing' | 'ground'
  >('all');
  const [airportQuery, setAirportQuery] = useState('');
  const [quickAirports, setQuickAirports] = useState<AirportSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(
          `/api/airports/${encodeURIComponent(ident)}`
        );
        if (!res.ok) throw new Error('Airport not found');
        const data = await res.json();
        if (active) {
          setAirport(data.airport);
          setNearby(data.nearby || []);
        }
      } catch (err: unknown) {
        if (active) {
          setError(
            err instanceof Error ? err.message : 'Unable to load airport'
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    const timer = setInterval(load, 15000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [ident]);

  useEffect(() => {
    const q = airportQuery.trim();
    if (q.length < 2) {
      setQuickAirports([]);
      return;
    }
    const timer = setTimeout(async () => {
      const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`);
      if (res.ok) {
        const data = await res.json();
        setQuickAirports((data.airports || []).slice(0, 6));
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [airportQuery]);

  const filtered = nearby.filter((row) =>
    filterMode === 'all' ? true : row.movement === filterMode
  );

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
              <span>Live Map</span>
            </button>

            <div className="relative w-64">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={airportQuery}
                onChange={(e) => setAirportQuery(e.target.value)}
                placeholder="Switch airport (JFK, EGLL, HND...)"
                className="w-full h-9 pl-8 pr-3 rounded-lg bg-[#111824] border border-slate-800 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
              />
              {quickAirports.length > 0 && (
                <div className="absolute left-0 right-0 mt-1 bg-[#0F1724] border border-slate-700 rounded-lg shadow-xl z-30 overflow-hidden">
                  {quickAirports.map((ap) => (
                    <button
                      key={ap.ident}
                      type="button"
                      onClick={() => {
                        setAirportQuery('');
                        setQuickAirports([]);
                        onNavigate(`/airport/${ap.icaoCode || ap.ident}`);
                      }}
                      className="w-full px-3 py-2 text-left text-xs hover:bg-slate-800 flex items-center justify-between"
                    >
                      <span className="truncate text-slate-200">{ap.name}</span>
                      <span className="font-mono text-sky-400 ml-2">
                        {ap.iataCode || ap.icaoCode || ap.ident}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {airport && (
            <button
              type="button"
              onClick={() => onFocusAirportOnMap(airport)}
              className="h-9 px-3.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white flex items-center gap-1.5"
            >
              <MapIcon className="w-3.5 h-3.5" />
              <span>Center on Radar</span>
            </button>
          )}
        </div>

        {loading && !airport ? (
          <div className="p-8 rounded-xl bg-[#0B1018] border border-slate-800 text-sm text-slate-400">
            Loading airport directory and nearby ADS-B radar...
          </div>
        ) : error && !airport ? (
          <div className="p-8 rounded-xl bg-[#0B1018] border border-rose-900/60 text-sm text-rose-300">
            {error}
          </div>
        ) : (
          airport && (
            <>
              <div className="rounded-xl bg-[#0B1018] border border-slate-800 p-6">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <div className="text-xs font-mono text-sky-400">
                      {airport.iataCode || airport.ident}
                      {airport.icaoCode ? ` / ${airport.icaoCode}` : ''} ·{' '}
                      {airport.type.replace('_', ' ')}
                    </div>
                    <h1 className="text-2xl font-display font-bold text-slate-100 mt-1">
                      {airport.name}
                    </h1>
                    <p className="text-sm text-slate-400 mt-0.5">
                      {airport.municipality ? `${airport.municipality}, ` : ''}
                      {airport.isoCountry || ''}
                    </p>
                  </div>
                  <div className="text-right text-xs font-mono text-slate-300 space-y-1">
                    <div>
                      {formatCoord(airport.latitude, true)} ·{' '}
                      {formatCoord(airport.longitude, false)}
                    </div>
                    <div>
                      Elevation:{' '}
                      {airport.elevationFt !== null
                        ? `${airport.elevationFt.toLocaleString()} ft`
                        : '—'}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-5 pt-5 border-t border-slate-800/80">
                  <div className="p-3 rounded-lg bg-[#111824] border border-slate-800/80">
                    <div className="text-[11px] text-slate-400">
                      Nearby (65 NM)
                    </div>
                    <div className="text-xl font-mono font-semibold text-slate-100 mt-0.5">
                      {nearby.length}
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-[#111824] border border-slate-800/80">
                    <div className="text-[11px] text-slate-400 flex items-center gap-1">
                      <PlaneLanding className="w-3.5 h-3.5 text-emerald-400" />
                      <span>Approaching</span>
                    </div>
                    <div className="text-xl font-mono font-semibold text-slate-100 mt-0.5">
                      {nearby.filter((n) => n.movement === 'approaching').length}
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-[#111824] border border-slate-800/80">
                    <div className="text-[11px] text-slate-400 flex items-center gap-1">
                      <PlaneTakeoff className="w-3.5 h-3.5 text-amber-400" />
                      <span>Departing</span>
                    </div>
                    <div className="text-xl font-mono font-semibold text-slate-100 mt-0.5">
                      {nearby.filter((n) => n.movement === 'departing').length}
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-[#111824] border border-slate-800/80">
                    <div className="text-[11px] text-slate-400">On Ground</div>
                    <div className="text-xl font-mono font-semibold text-slate-100 mt-0.5">
                      {nearby.filter((n) => n.movement === 'ground').length}
                    </div>
                  </div>
                </div>
              </div>

              {/* Nearby Traffic Table */}
              <div className="rounded-xl bg-[#0B1018] border border-slate-800 overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-sm font-display font-semibold text-slate-100">
                    Live Airspace Traffic
                  </h2>
                  <div className="flex items-center gap-1 p-1 bg-[#111824] rounded-lg border border-slate-800 text-xs">
                    {(['all', 'approaching', 'departing', 'ground'] as const).map(
                      (m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setFilterMode(m)}
                          className={`px-3 py-1 rounded-md capitalize transition-colors ${
                            filterMode === m
                              ? 'bg-sky-600 text-white'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {m}
                        </button>
                      )
                    )}
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#111824] text-slate-400 border-b border-slate-800">
                      <tr>
                        <th className="py-2.5 px-4 font-medium">Callsign</th>
                        <th className="py-2.5 px-4 font-medium">Type</th>
                        <th className="py-2.5 px-4 font-medium">Phase</th>
                        <th className="py-2.5 px-4 font-medium text-right">
                          Distance
                        </th>
                        <th className="py-2.5 px-4 font-medium text-right">
                          Altitude
                        </th>
                        <th className="py-2.5 px-4 font-medium text-right">
                          Speed
                        </th>
                        <th className="py-2.5 px-4 font-medium text-right">
                          Heading
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70">
                      {filtered.length === 0 ? (
                        <tr>
                          <td
                            colSpan={7}
                            className="py-8 px-4 text-center text-slate-400"
                          >
                            No live aircraft matching this phase within 65 NM.
                          </td>
                        </tr>
                      ) : (
                        filtered.map((ac) => (
                          <tr
                            key={ac.icao24}
                            onClick={() => onNavigate(`/flight/${ac.icao24}`)}
                            className="hover:bg-slate-900/70 cursor-pointer transition-colors"
                          >
                            <td className="py-2.5 px-4 font-mono font-semibold text-sky-400">
                              {ac.callsign || ac.icao24.toUpperCase()}
                            </td>
                            <td className="py-2.5 px-4 font-mono text-slate-300">
                              {ac.aircraftType || '—'}
                            </td>
                            <td className="py-2.5 px-4 capitalize text-slate-200">
                              {ac.movement}
                            </td>
                            <td className="py-2.5 px-4 font-mono text-right text-slate-200">
                              {ac.distanceNm} NM
                            </td>
                            <td className="py-2.5 px-4 font-mono text-right text-slate-200">
                              {formatAltitude(
                                ac.altitudeFt,
                                preferences.altitudeUnit,
                                ac.onGround
                              )}
                            </td>
                            <td className="py-2.5 px-4 font-mono text-right text-slate-200">
                              {formatSpeed(
                                ac.groundSpeedKts,
                                preferences.speedUnit
                              )}
                            </td>
                            <td className="py-2.5 px-4 font-mono text-right text-slate-200">
                              {formatHeading(ac.headingDeg)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )
        )}
      </div>
    </main>
  );
}
