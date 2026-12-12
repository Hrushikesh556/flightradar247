import React, { useState } from 'react';
import { Activity, AlertTriangle, BookmarkPlus, RotateCcw, SlidersHorizontal, X } from 'lucide-react';
import {
  AircraftCategory,
  AircraftFilters,
  RadarStats,
} from '../types/aviation.ts';
import { formatRelativeTime } from '../utils/formatters.ts';
import { useAuth } from '../context/AuthContext.tsx';

interface FilterSidebarProps {
  open: boolean;
  activeTab: 'filters' | 'stats';
  onChangeTab: (tab: 'filters' | 'stats') => void;
  onClose: () => void;
  filters: AircraftFilters;
  onChange: (next: AircraftFilters) => void;
  onReset: () => void;
  stats: RadarStats | null;
  filteredVisibleCount: number;
  apiError: string | null;
}

const CATEGORY_OPTIONS: Array<{
  id: AircraftCategory;
  label: string;
  swatch: string;
}> = [
  { id: 'commercial', label: 'Commercial', swatch: 'bg-[#FFCC00]' },
  { id: 'cargo', label: 'Cargo', swatch: 'bg-amber-500' },
  { id: 'private', label: 'Private / GA', swatch: 'bg-[#FFE066]' },
  { id: 'helicopter', label: 'Helicopters', swatch: 'bg-emerald-400' },
  { id: 'other', label: 'Other', swatch: 'bg-yellow-200' },
];

export function FilterSidebar({
  open,
  activeTab,
  onChangeTab,
  onClose,
  filters,
  onChange,
  onReset,
  stats,
  filteredVisibleCount,
  apiError,
}: FilterSidebarProps) {
  const { user, saveSearch, signInWithGoogle } = useAuth();
  const [savingSearch, setSavingSearch] = useState(false);
  const [saveConfirm, setSaveConfirm] = useState<string | null>(null);

  if (!open) return null;

  const toggleCategory = (cat: AircraftCategory) => {
    const exists = filters.categories.includes(cat);
    const next = exists
      ? filters.categories.filter((c) => c !== cat)
      : [...filters.categories, cat];
    onChange({ ...filters, categories: next });
  };

  const handleSaveCurrentFilter = async () => {
    if (!user) {
      await signInWithGoogle();
      return;
    }
    setSavingSearch(true);
    setSaveConfirm(null);
    try {
      const label = filters.operatorQuery
        ? `Operator: ${filters.operatorQuery}`
        : `${filters.status === 'all' ? 'All' : filters.status} · ${
            filters.categories.length
          } classes`;
      await saveSearch({
        label,
        query: filters.operatorQuery || 'Viewport Filter',
        filtersJson: JSON.stringify(filters),
      });
      setSaveConfirm('Filter preset saved');
      setTimeout(() => setSaveConfirm(null), 2500);
    } catch {
      setSaveConfirm('Unable to save preset');
    } finally {
      setSavingSearch(false);
    }
  };

  return (
    <aside
      aria-label="Radar Filters and Live Statistics"
      className="fixed right-3 top-[68px] bottom-20 z-30 w-80 max-w-[calc(100vw-24px)] bg-[#141922]/98 backdrop-blur border border-slate-700/90 rounded-xl shadow-2xl flex flex-col overflow-hidden"
    >
      <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between bg-[#1A202B] shrink-0">
        <div className="flex items-center gap-1 p-0.5 bg-[#0F131A] rounded-lg border border-slate-800">
          <button
            type="button"
            onClick={() => onChangeTab('filters')}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 transition-colors ${
              activeTab === 'filters'
                ? 'bg-[#F4B400] text-slate-950'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Filters</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeTab('stats')}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 transition-colors ${
              activeTab === 'stats'
                ? 'bg-[#F4B400] text-slate-950'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            <Activity className="w-3.5 h-3.5" />
            <span>Live Stats</span>
          </button>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="p-1.5 text-slate-400 hover:text-slate-100 rounded-md hover:bg-slate-800 transition-colors"
          aria-label="Close panel"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-5">
        {apiError && (
          <div className="p-3 rounded-lg bg-rose-950/50 border border-rose-800/70 text-xs text-rose-200 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <span>{apiError}</span>
          </div>
        )}

        {activeTab === 'stats' ? (
          <section aria-label="Live Telemetry Statistics" className="space-y-4">
            <div className="grid grid-cols-2 gap-2.5">
              <div className="p-3 rounded-lg bg-[#1B2230] border border-slate-800">
                <div className="text-[11px] text-slate-400">Visible</div>
                <div className="text-lg font-mono font-semibold text-[#FACC15] mt-0.5">
                  {stats ? filteredVisibleCount.toLocaleString() : '—'}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-[#1B2230] border border-slate-800">
                <div className="text-[11px] text-slate-400">Tracked Global</div>
                <div className="text-lg font-mono font-semibold text-slate-100 mt-0.5">
                  {stats ? stats.trackedGlobalCount.toLocaleString() : '—'}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-[#1B2230] border border-slate-800">
                <div className="text-[11px] text-slate-400">Airports</div>
                <div className="text-lg font-mono font-semibold text-slate-100 mt-0.5">
                  {stats ? stats.airportsCount.toLocaleString() : '—'}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-[#1B2230] border border-slate-800">
                <div className="text-[11px] text-slate-400">Data Freshness</div>
                <div className="text-sm font-mono font-semibold text-sky-400 mt-1.5">
                  {stats ? formatRelativeTime(stats.snapshotTimestamp) : 'Loading'}
                </div>
              </div>
            </div>
          </section>
        ) : (
          <>
            {/* Aircraft Classification Filters */}
            <section>
              <div className="flex items-center justify-between mb-2.5">
                <h2 className="text-xs font-semibold text-slate-400">
                  Aircraft Category
                </h2>
                <button
                  type="button"
                  onClick={onReset}
                  className="text-xs text-[#FACC15] hover:underline flex items-center gap-1"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Reset</span>
                </button>
              </div>
              <div className="grid grid-cols-1 gap-1.5">
                {CATEGORY_OPTIONS.map((cat) => {
                  const active = filters.categories.includes(cat.id);
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => toggleCategory(cat.id)}
                      className={`px-3 py-2 rounded-lg text-xs font-medium flex items-center justify-between border transition-colors ${
                        active
                          ? 'bg-[#1E2634] border-[#F4B400]/60 text-slate-100'
                          : 'bg-[#121720] border-slate-800 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <span className="flex items-center gap-2">
                        <span className={`w-2.5 h-2.5 rounded-sm ${cat.swatch}`} />
                        <span>{cat.label}</span>
                      </span>
                      <span className="font-mono text-[11px]">
                        {active ? 'ON' : 'OFF'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Flight Phase Filter */}
            <section className="border-t border-slate-800 pt-4">
              <h2 className="text-xs font-semibold text-slate-400 mb-2">
                Flight Status
              </h2>
              <div className="grid grid-cols-3 gap-1 p-1 bg-[#1B2230] border border-slate-800 rounded-lg">
                {(['all', 'airborne', 'ground'] as const).map((status) => (
                  <button
                    key={status}
                    type="button"
                    onClick={() => onChange({ ...filters, status })}
                    className={`py-1.5 text-xs font-semibold rounded-md capitalize transition-colors ${
                      filters.status === status
                        ? 'bg-[#F4B400] text-slate-950'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {status === 'ground' ? 'Ground' : status}
                  </button>
                ))}
              </div>
            </section>

            {/* Altitude Range */}
            <section className="border-t border-slate-800 pt-4 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-400">Altitude (ft)</span>
                <span className="font-mono text-slate-300">
                  {filters.minAltitudeFt.toLocaleString()} –{' '}
                  {filters.maxAltitudeFt.toLocaleString()}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="number"
                  min={0}
                  max={60000}
                  step={1000}
                  value={filters.minAltitudeFt}
                  onChange={(e) =>
                    onChange({
                      ...filters,
                      minAltitudeFt: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                  aria-label="Minimum altitude in feet"
                  className="h-8 px-2.5 bg-[#1B2230] border border-slate-700 rounded-md text-xs font-mono text-slate-100"
                />
                <input
                  type="number"
                  min={0}
                  max={60000}
                  step={1000}
                  value={filters.maxAltitudeFt}
                  onChange={(e) =>
                    onChange({
                      ...filters,
                      maxAltitudeFt: Math.min(
                        60000,
                        Number(e.target.value) || 60000
                      ),
                    })
                  }
                  aria-label="Maximum altitude in feet"
                  className="h-8 px-2.5 bg-[#1B2230] border border-slate-700 rounded-md text-xs font-mono text-slate-100"
                />
              </div>
            </section>

            {/* Speed Range */}
            <section className="border-t border-slate-800 pt-4 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-400">Speed (kts)</span>
                <span className="font-mono text-slate-300">
                  {filters.minSpeedKts} – {filters.maxSpeedKts}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="number"
                  min={0}
                  max={800}
                  step={25}
                  value={filters.minSpeedKts}
                  onChange={(e) =>
                    onChange({
                      ...filters,
                      minSpeedKts: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                  aria-label="Minimum ground speed in knots"
                  className="h-8 px-2.5 bg-[#1B2230] border border-slate-700 rounded-md text-xs font-mono text-slate-100"
                />
                <input
                  type="number"
                  min={0}
                  max={800}
                  step={25}
                  value={filters.maxSpeedKts}
                  onChange={(e) =>
                    onChange({
                      ...filters,
                      maxSpeedKts: Math.min(800, Number(e.target.value) || 800),
                    })
                  }
                  aria-label="Maximum ground speed in knots"
                  className="h-8 px-2.5 bg-[#1B2230] border border-slate-700 rounded-md text-xs font-mono text-slate-100"
                />
              </div>
            </section>

            {/* Operator / Airline Filter */}
            <section className="border-t border-slate-800 pt-4 space-y-2">
              <label
                htmlFor="operator-filter"
                className="block text-xs font-semibold text-slate-400"
              >
                Airline / Operator / Type
              </label>
              <input
                id="operator-filter"
                type="text"
                value={filters.operatorQuery}
                onChange={(e) =>
                  onChange({ ...filters, operatorQuery: e.target.value })
                }
                placeholder="e.g. UAL, Delta, B738, FedEx..."
                className="w-full h-9 px-3 bg-[#1B2230] border border-slate-700 rounded-lg text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#F4B400]"
              />
            </section>

            <div className="pt-2">
              <button
                type="button"
                onClick={handleSaveCurrentFilter}
                disabled={savingSearch}
                className="w-full h-9 px-3 rounded-lg bg-[#1B2230] hover:bg-slate-800 border border-slate-700 text-xs font-medium text-slate-200 flex items-center justify-center gap-2 transition-colors"
              >
                <BookmarkPlus className="w-3.5 h-3.5 text-[#F4B400]" />
                <span>
                  {user ? 'Save Filter Preset' : 'Sign In to Save Filter'}
                </span>
              </button>
              {saveConfirm && (
                <p className="text-[11px] text-[#FACC15] text-center mt-1.5">
                  {saveConfirm}
                </p>
              )}
            </div>
          </>
        )}
      </div>
    </aside>
  );
}
