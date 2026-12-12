import React, { useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  LogIn,
  Menu,
  Plane,
  Search,
  User as UserIcon,
  X,
} from 'lucide-react';
import { AircraftState, AirportSummary } from '../types/aviation.ts';
import { useAuth } from '../context/AuthContext.tsx';

interface TopNavProps {
  currentPath: string;
  onNavigate: (path: string) => void;
  onSelectAircraftFromSearch: (ac: AircraftState) => void;
  onSelectAirportFromSearch: (ap: AirportSummary) => void;
  onOpenAccount: () => void;
}

export function TopNav({
  currentPath,
  onNavigate,
  onSelectAircraftFromSearch,
  onSelectAirportFromSearch,
  onOpenAccount,
}: TopNavProps) {
  const { user, signInWithGoogle, savedFlights } = useAuth();
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<{
    aircraft: AircraftState[];
    airports: AirportSummary[];
  } | null>(null);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults(null);
      return;
    }

    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const res = await fetch(
          `/api/search?q=${encodeURIComponent(trimmed)}`
        );
        if (res.ok) {
          const data = await res.json();
          setResults({
            aircraft: (data.aircraft || []).slice(0, 6),
            airports: (data.airports || []).slice(0, 6),
          });
          setDropdownOpen(true);
        }
      } catch {
        // Ignore transient search errors
      } finally {
        setSearching(false);
      }
    }, 260);

    return () => clearTimeout(timer);
  }, [query]);

  const navItems = [
    { label: 'Live Map', path: '/' },
    { label: 'Search', path: '/search' },
    { label: 'Airports', path: '/airport/KJFK' },
    { label: 'About', path: '/about' },
  ];

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setDropdownOpen(false);
    if (query.trim()) {
      onNavigate(`/search?q=${encodeURIComponent(query.trim())}`);
    } else {
      onNavigate('/search');
    }
  };

  return (
    <header className="relative z-40 h-14 bg-[#161B24]/98 backdrop-blur border-b border-slate-800 px-4 lg:px-6 flex items-center justify-between gap-4 lg:gap-8 shrink-0">
      {/* Zone 1: Brand Wordmark */}
      <div className="flex items-center gap-3 shrink-0">
        <button
          type="button"
          onClick={() => setMobileMenuOpen((v) => !v)}
          className="lg:hidden p-2 -ml-2 text-slate-300 hover:text-white rounded-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#F4B400]"
          aria-label="Toggle navigation menu"
        >
          {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
        <a
          href="/"
          onClick={(e) => {
            e.preventDefault();
            onNavigate('/');
          }}
          className="flex items-center gap-2.5 text-base font-display font-bold tracking-tight text-slate-100 whitespace-nowrap shrink-0"
        >
          <svg
            viewBox="0 0 24 24"
            className="w-6 h-6 text-[#F4B400] shrink-0"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.9"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="9.5" opacity="0.4" />
            <circle cx="12" cy="12" r="5" opacity="0.7" />
            <path d="M12 12 L19 5" strokeLinecap="round" />
            <circle cx="12" cy="12" r="1.8" fill="currentColor" />
          </svg>
          <span>flightradar247</span>
        </a>
      </div>

      {/* Zone 2: Navigation Links */}
      <nav
        aria-label="Primary Navigation"
        className="hidden lg:flex items-center gap-6 text-sm font-medium text-slate-300"
      >
        {navItems.map((item) => {
          const active =
            item.path === '/'
              ? currentPath === '/'
              : currentPath.startsWith(item.path.split('/').slice(0, 2).join('/'));
          return (
            <a
              key={item.path}
              href={item.path}
              onClick={(e) => {
                e.preventDefault();
                onNavigate(item.path);
              }}
              className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors duration-150 ${
                active
                  ? 'text-white border-[#F4B400]'
                  : 'border-transparent text-slate-400 hover:text-slate-100 hover:border-slate-600'
              }`}
            >
              {item.label}
            </a>
          );
        })}
      </nav>

      {/* Zone 3: Search & User Account */}
      <div className="flex items-center gap-3 flex-1 lg:flex-initial justify-end min-w-0">
        <div ref={containerRef} className="relative w-full max-w-xs sm:max-w-sm">
          <form onSubmit={handleSubmit} className="relative">
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onFocus={() => {
                if (results) setDropdownOpen(true);
              }}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Find flight, reg, airport..."
              aria-label="Search flights, aircraft, or airports"
              className="w-full h-9 pl-9 pr-3 text-sm bg-[#0F131A] border border-slate-700/90 rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#F4B400] transition-colors"
            />
          </form>

          {dropdownOpen && results && (
            <div className="absolute right-0 left-0 mt-1.5 bg-[#161B24] border border-slate-700 rounded-lg shadow-2xl overflow-hidden z-50 max-h-96 overflow-y-auto">
              {searching && (
                <div className="px-3 py-2 text-xs text-slate-400">
                  Searching live ADS-B feeds...
                </div>
              )}
              {results.aircraft.length === 0 && results.airports.length === 0 && (
                <div className="px-3 py-3 text-xs text-slate-400">
                  No live aircraft or airports matched "{query}".
                </div>
              )}

              {results.aircraft.length > 0 && (
                <div>
                  <div className="px-3 py-1.5 text-[11px] font-semibold text-slate-400 bg-[#0F131A] border-b border-slate-800">
                    Live Flights &amp; Aircraft
                  </div>
                  {results.aircraft.map((ac) => (
                    <button
                      key={ac.icao24}
                      type="button"
                      onClick={() => {
                        setDropdownOpen(false);
                        onSelectAircraftFromSearch(ac);
                      }}
                      className="w-full px-3 py-2 text-left hover:bg-slate-800/80 flex items-center justify-between gap-3 border-b border-slate-800/60 last:border-b-0 transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-sm font-semibold text-[#FACC15]">
                          <Plane className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate font-mono">
                            {ac.callsign || ac.icao24.toUpperCase()}
                          </span>
                          {ac.aircraftType && (
                            <span className="text-xs text-slate-300 font-mono">
                              {ac.aircraftType}
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-400 truncate mt-0.5">
                          <span className="font-mono">{ac.icao24.toUpperCase()}</span>
                          {ac.registration ? ` · ${ac.registration}` : ''}
                          {ac.operator ? ` · ${ac.operator}` : ''}
                        </div>
                      </div>
                      <div className="text-right text-xs font-mono text-slate-200 shrink-0">
                        {ac.onGround
                          ? 'GND'
                          : ac.altitudeFt !== null
                          ? `${ac.altitudeFt.toLocaleString()} ft`
                          : '—'}
                      </div>
                    </button>
                  ))}
                </div>
              )}

              {results.airports.length > 0 && (
                <div>
                  <div className="px-3 py-1.5 text-[11px] font-semibold text-slate-400 bg-[#0F131A] border-y border-slate-800">
                    Airports
                  </div>
                  {results.airports.map((ap) => (
                    <button
                      key={ap.ident}
                      type="button"
                      onClick={() => {
                        setDropdownOpen(false);
                        onSelectAirportFromSearch(ap);
                      }}
                      className="w-full px-3 py-2 text-left hover:bg-slate-800/80 flex items-center justify-between gap-3 border-b border-slate-800/60 last:border-b-0 transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-slate-100 truncate">
                          {ap.name}
                        </div>
                        <div className="text-xs text-slate-400 truncate">
                          {ap.municipality ? `${ap.municipality}, ` : ''}
                          {ap.isoCountry || ''}
                        </div>
                      </div>
                      <div className="text-xs font-mono font-semibold text-sky-400 shrink-0">
                        {ap.iataCode || ap.icaoCode || ap.ident}
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {user ? (
          <button
            type="button"
            onClick={onOpenAccount}
            className="h-9 px-3 rounded-lg bg-[#0F131A] hover:bg-slate-800 border border-slate-700 text-xs font-medium text-slate-100 flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors"
          >
            <Bookmark className="w-3.5 h-3.5 text-[#F4B400]" />
            <span className="hidden sm:inline">
              Account ({savedFlights.length})
            </span>
            <UserIcon className="w-3.5 h-3.5 sm:hidden" />
          </button>
        ) : (
          <button
            type="button"
            onClick={signInWithGoogle}
            className="h-9 px-3.5 rounded-lg bg-[#F4B400] hover:bg-[#FACC15] text-xs font-bold text-slate-950 flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors"
          >
            <LogIn className="w-3.5 h-3.5" />
            <span>Sign In</span>
          </button>
        )}
      </div>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="lg:hidden absolute top-14 left-0 right-0 bg-[#161B24] border-b border-slate-800 px-4 py-3 flex flex-col gap-1 z-50 shadow-xl">
          {navItems.map((item) => (
            <button
              key={item.path}
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                onNavigate(item.path);
              }}
              className="text-left px-3 py-2.5 rounded-md text-sm font-medium text-slate-200 hover:bg-slate-800/80"
            >
              {item.label}
            </button>
          ))}
          <div className="border-t border-slate-800 mt-1 pt-2 flex gap-4 px-3 text-xs text-slate-400">
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                onNavigate('/privacy');
              }}
              className="hover:text-slate-200"
            >
              Privacy Policy
            </button>
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                onNavigate('/terms');
              }}
              className="hover:text-slate-200"
            >
              Terms of Service
            </button>
          </div>
        </div>
      )}
    </header>
  );
}
