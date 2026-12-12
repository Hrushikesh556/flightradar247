import React, { useState } from 'react';
import {
  Bookmark,
  LogOut,
  Search,
  Settings,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';

interface AccountModalProps {
  open: boolean;
  onClose: () => void;
  onNavigate: (path: string) => void;
}

export function AccountModal({ open, onClose, onNavigate }: AccountModalProps) {
  const {
    user,
    logout,
    savedFlights,
    favoriteAircraft,
    savedSearches,
    preferences,
    saveFlight,
    removeSavedFlight,
    removeSavedSearch,
    updatePreferences,
  } = useAuth();

  const [tab, setTab] = useState<'flights' | 'favorites' | 'searches' | 'prefs'>('flights');

  if (!open || !user) return null;

  const displayedFlights = tab === 'favorites' ? favoriteAircraft : savedFlights;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="User Account and Preferences"
    >
      <div className="w-full max-w-2xl bg-[#0B1018] border border-slate-800 rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
          <div>
            <h2 className="text-base font-display font-bold text-slate-100">
              {user.displayName || 'Flight Tracker Account'}
            </h2>
            <p className="text-xs text-slate-400">{user.email}</p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={async () => {
                await logout();
                onClose();
              }}
              className="h-8 px-3 rounded-md bg-[#111824] hover:bg-slate-800 border border-slate-700 text-xs text-slate-200 flex items-center gap-1.5"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-400 hover:text-slate-100 rounded-md hover:bg-slate-800"
              aria-label="Close account modal"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="px-5 pt-3 border-b border-slate-800 flex gap-6 text-xs font-medium overflow-x-auto whitespace-nowrap">
          <button
            type="button"
            onClick={() => setTab('flights')}
            className={`pb-2.5 border-b-2 flex items-center gap-1.5 transition-colors ${
              tab === 'flights'
                ? 'border-sky-400 text-slate-100'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Bookmark className="w-3.5 h-3.5" />
            <span>Saved Flights ({savedFlights.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('favorites')}
            className={`pb-2.5 border-b-2 flex items-center gap-1.5 transition-colors ${
              tab === 'favorites'
                ? 'border-amber-400 text-slate-100'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Star className="w-3.5 h-3.5" />
            <span>Favorite Aircraft ({favoriteAircraft.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('searches')}
            className={`pb-2.5 border-b-2 flex items-center gap-1.5 transition-colors ${
              tab === 'searches'
                ? 'border-sky-400 text-slate-100'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Search className="w-3.5 h-3.5" />
            <span>Saved Searches ({savedSearches.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('prefs')}
            className={`pb-2.5 border-b-2 flex items-center gap-1.5 transition-colors ${
              tab === 'prefs'
                ? 'border-sky-400 text-slate-100'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Settings className="w-3.5 h-3.5" />
            <span>Preferences</span>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          {(tab === 'flights' || tab === 'favorites') && (
            <div className="space-y-2.5">
              {displayedFlights.length === 0 ? (
                <p className="text-sm text-slate-400 py-8 text-center">
                  {tab === 'favorites'
                    ? 'No favorite aircraft yet. Star any aircraft on the map or airframe dossier to add it here.'
                    : 'No saved flights yet. Select any aircraft on the map to save or favorite it.'}
                </p>
              ) : (
                displayedFlights.map((f) => (
                  <div
                    key={f.id}
                    className="p-3 rounded-lg bg-[#111824] border border-slate-800 flex items-center justify-between gap-3"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onNavigate(`/flight/${f.icao24}`);
                      }}
                      className="text-left min-w-0 flex-1"
                    >
                      <div className="flex items-center gap-2 text-sm font-mono font-semibold text-slate-100">
                        {f.isFavorite && (
                          <Star className="w-3.5 h-3.5 text-amber-400 fill-amber-400" />
                        )}
                        <span>{f.callsign || f.icao24.toUpperCase()}</span>
                        {f.aircraftType && (
                          <span className="text-xs text-slate-400">
                            {f.aircraftType}
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-400 font-mono mt-0.5">
                        ICAO24: {f.icao24.toUpperCase()}
                        {f.registration ? ` · ${f.registration}` : ''}
                        {f.originIcao || f.destinationIcao
                          ? ` · ${f.originIcao || '?'} → ${
                              f.destinationIcao || '?'
                            }`
                          : ''}
                      </div>
                    </button>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          saveFlight({
                            icao24: f.icao24,
                            callsign: f.callsign,
                            registration: f.registration,
                            aircraftType: f.aircraftType,
                            originIcao: f.originIcao,
                            destinationIcao: f.destinationIcao,
                            notes: f.notes,
                            isFavorite: !f.isFavorite,
                          })
                        }
                        className={`p-2 rounded-md hover:bg-slate-800/70 ${
                          f.isFavorite
                            ? 'text-amber-400'
                            : 'text-slate-400 hover:text-amber-300'
                        }`}
                        aria-label={
                          f.isFavorite ? 'Remove favorite' : 'Mark as favorite'
                        }
                      >
                        <Star
                          className={`w-4 h-4 ${
                            f.isFavorite ? 'fill-amber-400' : ''
                          }`}
                        />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeSavedFlight(f.id)}
                        className="p-2 text-slate-400 hover:text-rose-400 rounded-md hover:bg-slate-800/70"
                        aria-label="Remove saved flight"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {tab === 'searches' && (
            <div className="space-y-2.5">
              {savedSearches.length === 0 ? (
                <p className="text-sm text-slate-400 py-8 text-center">
                  No saved searches yet. Save a search from the Search page or
                  filter sidebar.
                </p>
              ) : (
                savedSearches.map((s) => (
                  <div
                    key={s.id}
                    className="p-3 rounded-lg bg-[#111824] border border-slate-800 flex items-center justify-between gap-3"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onNavigate(`/search?q=${encodeURIComponent(s.query)}`);
                      }}
                      className="text-left min-w-0 flex-1"
                    >
                      <div className="text-sm font-medium text-slate-100">
                        {s.label}
                      </div>
                      <div className="text-xs font-mono text-slate-400 mt-0.5">
                        Query: {s.query}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => removeSavedSearch(s.id)}
                      className="p-2 text-slate-400 hover:text-rose-400 rounded-md hover:bg-slate-800/70"
                      aria-label="Delete saved search"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))
              )}
            </div>
          )}

          {tab === 'prefs' && (
            <div className="space-y-4 text-sm">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-400 mb-1.5">
                    Altitude Units
                  </label>
                  <select
                    value={preferences.altitudeUnit}
                    onChange={(e) =>
                      updatePreferences({
                        altitudeUnit: e.target.value as 'ft' | 'm',
                      })
                    }
                    className="w-full h-9 px-3 bg-[#111824] border border-slate-700 rounded-lg text-slate-100 text-xs"
                  >
                    <option value="ft">Feet (ft)</option>
                    <option value="m">Meters (m)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-400 mb-1.5">
                    Speed Units
                  </label>
                  <select
                    value={preferences.speedUnit}
                    onChange={(e) =>
                      updatePreferences({
                        speedUnit: e.target.value as 'kts' | 'kmh' | 'mph',
                      })
                    }
                    className="w-full h-9 px-3 bg-[#111824] border border-slate-700 rounded-lg text-slate-100 text-xs"
                  >
                    <option value="kts">Knots (kt)</option>
                    <option value="kmh">Kilometers / Hour (km/h)</option>
                    <option value="mph">Miles / Hour (mph)</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1.5">
                  Radar Auto-Refresh Interval (seconds)
                </label>
                <select
                  value={preferences.refreshIntervalSec}
                  onChange={(e) =>
                    updatePreferences({
                      refreshIntervalSec: Number(e.target.value),
                    })
                  }
                  className="w-full h-9 px-3 bg-[#111824] border border-slate-700 rounded-lg text-slate-100 text-xs"
                >
                  <option value={5}>5 seconds</option>
                  <option value={8}>8 seconds (Recommended)</option>
                  <option value={15}>15 seconds</option>
                  <option value={30}>30 seconds</option>
                </select>
              </div>

              <div className="space-y-2.5 pt-2 border-t border-slate-800">
                <label className="flex items-center justify-between cursor-pointer">
                  <span className="text-xs text-slate-200">
                    Show Airport Markers on Map
                  </span>
                  <input
                    type="checkbox"
                    checked={preferences.showAirportMarkers}
                    onChange={(e) =>
                      updatePreferences({
                        showAirportMarkers: e.target.checked,
                      })
                    }
                    className="w-4 h-4 accent-sky-500"
                  />
                </label>
                <label className="flex items-center justify-between cursor-pointer">
                  <span className="text-xs text-slate-200">
                    Show Observed Track Lines
                  </span>
                  <input
                    type="checkbox"
                    checked={preferences.showTrackLines}
                    onChange={(e) =>
                      updatePreferences({ showTrackLines: e.target.checked })
                    }
                    className="w-4 h-4 accent-sky-500"
                  />
                </label>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
