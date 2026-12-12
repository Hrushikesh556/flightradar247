import React, { useEffect, useState } from 'react';
import { BookmarkPlus, MapPin, Plane, Search } from 'lucide-react';
import { AircraftState, AirportSummary } from '../types/aviation.ts';
import { formatAltitude, formatSpeed } from '../utils/formatters.ts';
import { useAuth } from '../context/AuthContext.tsx';

interface SearchPageProps {
  initialQuery: string;
  onNavigate: (path: string) => void;
  onFocusAircraftOnMap: (ac: AircraftState) => void;
  onFocusAirportOnMap: (ap: AirportSummary) => void;
}

export function SearchPage({
  initialQuery,
  onNavigate,
  onFocusAircraftOnMap,
  onFocusAirportOnMap,
}: SearchPageProps) {
  const { user, preferences, savedSearches, saveSearch, signInWithGoogle } =
    useAuth();
  const [query, setQuery] = useState(initialQuery);
  const [aircraft, setAircraft] = useState<AircraftState[]>([]);
  const [airports, setAirports] = useState<AirportSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [savedFeedback, setSavedFeedback] = useState<string | null>(null);

  const executeSearch = async (q: string) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`);
      if (res.ok) {
        const data = await res.json();
        setAircraft(data.aircraft || []);
        setAirports(data.airports || []);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setQuery(initialQuery);
    executeSearch(initialQuery);
  }, [initialQuery]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    executeSearch(query);
  };

  const handleSaveSearch = async () => {
    if (!query.trim()) return;
    if (!user) {
      await signInWithGoogle();
      return;
    }
    await saveSearch({ label: query.trim(), query: query.trim() });
    setSavedFeedback('Search saved to your account');
    setTimeout(() => setSavedFeedback(null), 2500);
  };

  return (
    <main className="min-h-[calc(100vh-3.5rem)] bg-[#070A0F] px-4 py-8 lg:px-8">
      <div className="max-w-5xl mx-auto space-y-6">
        <div>
          <h1 className="text-2xl font-display font-bold text-slate-100">
            Search Live Traffic &amp; Global Airports
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Query by flight callsign, ICAO24 hex address, aircraft registration,
            ICAO aircraft type, airport name, or IATA/ICAO code.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-wrap gap-3">
          <div className="relative flex-1 min-w-[240px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="e.g. UAL123, a835af, N12345, B738, KJFK, Heathrow..."
              className="w-full h-11 pl-10 pr-4 rounded-lg bg-[#0B1018] border border-slate-700 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
            />
          </div>
          <button
            type="submit"
            className="h-11 px-5 rounded-lg bg-sky-600 hover:bg-sky-500 text-sm font-semibold text-white transition-colors"
          >
            Search
          </button>
          <button
            type="button"
            onClick={handleSaveSearch}
            className="h-11 px-4 rounded-lg bg-[#111824] hover:bg-slate-800 border border-slate-700 text-sm font-medium text-slate-200 flex items-center gap-2 transition-colors"
          >
            <BookmarkPlus className="w-4 h-4 text-sky-400" />
            <span>Save Search</span>
          </button>
        </form>

        {savedFeedback && (
          <p className="text-xs text-sky-400">{savedFeedback}</p>
        )}

        {savedSearches.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-slate-400">Saved:</span>
            {savedSearches.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => {
                  setQuery(s.query);
                  executeSearch(s.query);
                }}
                className="px-2.5 py-1 rounded-md bg-[#111824] hover:bg-slate-800 border border-slate-800 text-slate-200 font-mono"
              >
                {s.label}
              </button>
            ))}
          </div>
        )}

        {loading ? (
          <div className="p-8 rounded-xl bg-[#0B1018] border border-slate-800 text-sm text-slate-400">
            Querying live ADS-B receivers and airport directory...
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="rounded-xl bg-[#0B1018] border border-slate-800 overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
                <h2 className="text-sm font-display font-semibold text-slate-100 flex items-center gap-2">
                  <Plane className="w-4 h-4 text-amber-400" />
                  <span>Live Aircraft ({aircraft.length})</span>
                </h2>
              </div>
              <div className="divide-y divide-slate-800/70">
                {aircraft.length === 0 ? (
                  <p className="p-6 text-xs text-slate-400 text-center">
                    No matching live aircraft found.
                  </p>
                ) : (
                  aircraft.map((ac) => (
                    <div
                      key={ac.icao24}
                      className="p-3.5 hover:bg-slate-900/50 flex items-center justify-between gap-3"
                    >
                      <button
                        type="button"
                        onClick={() => onNavigate(`/flight/${ac.icao24}`)}
                        className="text-left min-w-0 flex-1"
                      >
                        <div className="text-sm font-mono font-semibold text-slate-100">
                          {ac.callsign || ac.icao24.toUpperCase()}
                          {ac.aircraftType ? ` · ${ac.aircraftType}` : ''}
                        </div>
                        <div className="text-xs text-slate-400 font-mono mt-0.5">
                          {ac.icao24.toUpperCase()}
                          {ac.registration ? ` · ${ac.registration}` : ''}
                          {ac.operator ? ` · ${ac.operator}` : ''}
                        </div>
                      </button>
                      <div className="text-right shrink-0 space-y-1">
                        <div className="text-xs font-mono text-slate-200">
                          {formatAltitude(
                            ac.altitudeFt,
                            preferences.altitudeUnit,
                            ac.onGround
                          )}{' '}
                          ·{' '}
                          {formatSpeed(
                            ac.groundSpeedKts,
                            preferences.speedUnit
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => onFocusAircraftOnMap(ac)}
                          className="text-xs text-sky-400 hover:underline"
                        >
                          Locate on map
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </section>

            <section className="rounded-xl bg-[#0B1018] border border-slate-800 overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
                <h2 className="text-sm font-display font-semibold text-slate-100 flex items-center gap-2">
                  <MapPin className="w-4 h-4 text-sky-400" />
                  <span>Airports ({airports.length})</span>
                </h2>
              </div>
              <div className="divide-y divide-slate-800/70">
                {airports.length === 0 ? (
                  <p className="p-6 text-xs text-slate-400 text-center">
                    No matching airports found.
                  </p>
                ) : (
                  airports.map((ap) => (
                    <div
                      key={ap.ident}
                      className="p-3.5 hover:bg-slate-900/50 flex items-center justify-between gap-3"
                    >
                      <button
                        type="button"
                        onClick={() =>
                          onNavigate(`/airport/${ap.icaoCode || ap.ident}`)
                        }
                        className="text-left min-w-0 flex-1"
                      >
                        <div className="text-sm font-medium text-slate-100 truncate">
                          {ap.name}
                        </div>
                        <div className="text-xs text-slate-400 mt-0.5">
                          <span className="font-mono text-sky-400">
                            {ap.iataCode || ap.ident}
                            {ap.icaoCode ? ` / ${ap.icaoCode}` : ''}
                          </span>
                          {ap.municipality ? ` · ${ap.municipality}` : ''}
                          {ap.isoCountry ? `, ${ap.isoCountry}` : ''}
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => onFocusAirportOnMap(ap)}
                        className="text-xs text-sky-400 hover:underline shrink-0"
                      >
                        Show on map
                      </button>
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>
        )}
      </div>
    </main>
  );
}
