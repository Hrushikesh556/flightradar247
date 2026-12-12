import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { SpeedInsights } from '@vercel/speed-insights/react';
import { AccountModal } from './components/AccountModal.tsx';
import { DetailsSidebar } from './components/DetailsSidebar.tsx';
import { FilterSidebar } from './components/FilterSidebar.tsx';
import { RadarMap } from './components/RadarMap.tsx';
import { TopNav } from './components/TopNav.tsx';
import { AuthProvider, useAuth } from './context/AuthContext.tsx';
import { applyRouteSeo, getRouteSeoForPath } from './lib/seo.ts';
import { AircraftPage } from './pages/AircraftPage.tsx';
import { AirportPage } from './pages/AirportPage.tsx';
import { FlightPage } from './pages/FlightPage.tsx';
import {
  AboutPage,
  DataSourcesPage,
  PrivacyPage,
  TermsPage,
} from './pages/InfoPages.tsx';
import { SearchPage } from './pages/SearchPage.tsx';
import {
  AircraftFilters,
  AircraftPhoto,
  AircraftState,
  AirportSummary,
  FlightProgressInfo,
  RadarStats,
  TrackPoint,
  VerifiedRoute,
} from './types/aviation.ts';

function safeDecodeSegment(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

const DEFAULT_FILTERS: AircraftFilters = {
  categories: ['commercial', 'cargo', 'private', 'helicopter', 'other'],
  status: 'all',
  minAltitudeFt: 0,
  maxAltitudeFt: 60000,
  minSpeedKts: 0,
  maxSpeedKts: 800,
  operatorQuery: '',
};

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error.message };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#070A0F] text-slate-100 flex items-center justify-center p-6">
          <div className="max-w-md w-full p-6 rounded-xl bg-[#0B1018] border border-slate-800 space-y-3">
            <h1 className="text-lg font-display font-bold">
              Display Recovery Needed
            </h1>
            <p className="text-sm text-slate-400">
              {this.state.message || 'An unexpected rendering issue occurred.'}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="h-9 px-4 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white"
            >
              Reload Radar
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function SkyTrackShell() {
  const {
    preferences,
    updatePreferences,
    authError,
    authPopupBlocked,
    clearAuthError,
    signInWithGoogle,
  } = useAuth();
  const [locationPath, setLocationPath] = useState(
    () => window.location.pathname + window.location.search
  );

  const [rightDrawerOpen, setRightDrawerOpen] = useState(false);
  const [rightDrawerTab, setRightDrawerTab] = useState<'filters' | 'stats'>(
    'filters'
  );
  const [accountOpen, setAccountOpen] = useState(false);

  const [filters, setFilters] = useState<AircraftFilters>(DEFAULT_FILTERS);
  const [viewportBounds, setViewportBounds] = useState({
    lamin: -60,
    lomin: -180,
    lamax: 75,
    lomax: 180,
    zoom: 2.4,
  });
  const viewportBoundsRef = useRef(viewportBounds);
  viewportBoundsRef.current = viewportBounds;
  const showAirportsRef = useRef(preferences.showAirportMarkers);
  showAirportsRef.current = preferences.showAirportMarkers;
  const fetchSeqRef = useRef(0);

  const [rawAircraft, setRawAircraft] = useState<AircraftState[]>([]);
  const [airports, setAirports] = useState<AirportSummary[]>([]);
  const [stats, setStats] = useState<RadarStats | null>(null);
  const [loadingRadar, setLoadingRadar] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);

  const [selectedAircraft, setSelectedAircraft] =
    useState<AircraftState | null>(null);
  const [selectedTrack, setSelectedTrack] = useState<TrackPoint[]>([]);
  const [selectedRoute, setSelectedRoute] = useState<VerifiedRoute | null>(
    null
  );
  const [selectedPhoto, setSelectedPhoto] = useState<AircraftPhoto | null>(
    null
  );
  const [selectedProgress, setSelectedProgress] =
    useState<FlightProgressInfo | null>(null);
  const [loadingAircraftDetails, setLoadingAircraftDetails] = useState(false);
  const [followAircraft, setFollowAircraft] = useState(false);

  const [selectedAirport, setSelectedAirport] = useState<AirportSummary | null>(
    null
  );
  const [airportTraffic, setAirportTraffic] = useState<
    Array<
      AircraftState & {
        distanceNm: number;
        movement: 'approaching' | 'departing' | 'ground' | 'overflying';
      }
    >
  >([]);
  const [loadingAirportTraffic, setLoadingAirportTraffic] = useState(false);

  const [focusTarget, setFocusTarget] = useState<{
    lat: number;
    lon: number;
    zoom: number;
    ts: number;
  } | null>(null);

  const navigate = useCallback((nextPath: string) => {
    if (window.location.pathname + window.location.search !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
    setLocationPath(nextPath);
  }, []);

  useEffect(() => {
    const onPop = () => {
      setLocationPath(window.location.pathname + window.location.search);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const rawPath = locationPath.split('?')[0] || '/';
  const pathname = rawPath.length > 1 ? rawPath.replace(/\/+$/, '') : rawPath;
  const searchParams = new URLSearchParams(locationPath.split('?')[1] || '');
  const isMapView = pathname === '/';
  const searchQueryParam = searchParams.get('q') || '';

  useEffect(() => {
    applyRouteSeo(getRouteSeoForPath(pathname, searchQueryParam));
  }, [pathname, searchQueryParam]);

  // Fetch viewport aircraft & airports using latest bounds ref
  const fetchViewportData = useCallback(
    async (bounds = viewportBoundsRef.current) => {
      const reqSeq = ++fetchSeqRef.current;
      setLoadingRadar(true);
      try {
        const qs = new URLSearchParams({
          lamin: String(bounds.lamin),
          lomin: String(bounds.lomin),
          lamax: String(bounds.lamax),
          lomax: String(bounds.lomax),
          zoom: String(bounds.zoom),
        }).toString();

        const [acRes, apRes] = await Promise.all([
          fetch(`/api/aircraft?${qs}`),
          showAirportsRef.current
            ? fetch(`/api/airports?${qs}`)
            : Promise.resolve(null),
        ]);

        if (!acRes.ok) {
          const err = await acRes.json().catch(() => ({}));
          throw new Error(err.error || 'Radar feed temporarily unavailable');
        }
        const acJson = await acRes.json();
        if (reqSeq !== fetchSeqRef.current) return;

        setRawAircraft(acJson.aircraft || []);
        setStats(acJson.stats || null);
        setApiError(null);

        if (apRes && apRes.ok) {
          const apJson = await apRes.json();
          if (reqSeq === fetchSeqRef.current) {
            setAirports(apJson.airports || []);
          }
        }
      } catch (err: unknown) {
        if (reqSeq === fetchSeqRef.current) {
          setApiError(
            err instanceof Error
              ? err.message
              : 'Unable to reach live ADS-B collector'
          );
        }
      } finally {
        if (reqSeq === fetchSeqRef.current) {
          setLoadingRadar(false);
        }
      }
    },
    []
  );

  // Debounce viewport changes slightly to avoid redundant requests while panning
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handleViewportChange = useCallback(
    (nextBounds: typeof viewportBounds) => {
      viewportBoundsRef.current = nextBounds;
      setViewportBounds(nextBounds);
      if (debounceRef.current) clearTimeout(debounceRef.current);
      debounceRef.current = setTimeout(() => {
        fetchViewportData(nextBounds);
      }, 220);
    },
    [fetchViewportData]
  );

  // Initial fetch immediately on mount when on Live Map, plus periodic auto-refresh
  useEffect(() => {
    if (!isMapView) return;
    fetchViewportData(viewportBoundsRef.current);
    const intervalMs = Math.max(5000, preferences.refreshIntervalSec * 1000);
    const timer = setInterval(() => {
      fetchViewportData(viewportBoundsRef.current);
    }, intervalMs);
    return () => {
      clearInterval(timer);
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [isMapView, preferences.refreshIntervalSec, fetchViewportData]);

  // Re-fetch airports immediately when toggled back on
  useEffect(() => {
    if (isMapView && preferences.showAirportMarkers) {
      fetchViewportData(viewportBoundsRef.current);
    }
  }, [isMapView, preferences.showAirportMarkers, fetchViewportData]);

  // Apply client-side advanced filters
  const filteredAircraft = useMemo(() => {
    const opQuery = filters.operatorQuery.trim().toLowerCase();
    return rawAircraft.filter((ac) => {
      if (!filters.categories.includes(ac.aircraftClass)) return false;
      if (filters.status === 'airborne' && ac.onGround) return false;
      if (filters.status === 'ground' && !ac.onGround) return false;

      if (ac.altitudeFt !== null) {
        if (
          ac.altitudeFt < filters.minAltitudeFt ||
          ac.altitudeFt > filters.maxAltitudeFt
        ) {
          return false;
        }
      }

      if (ac.groundSpeedKts !== null) {
        if (
          ac.groundSpeedKts < filters.minSpeedKts ||
          ac.groundSpeedKts > filters.maxSpeedKts
        ) {
          return false;
        }
      }

      if (opQuery) {
        const hay = [
          ac.callsign,
          ac.operator,
          ac.aircraftType,
          ac.registration,
          ac.icao24,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(opQuery)) return false;
      }
      return true;
    });
  }, [rawAircraft, filters]);

  // Fetch detailed track, verified route, photo, & flight progress for selected aircraft
  const loadAircraftDetails = useCallback(async (icao24: string) => {
    setLoadingAircraftDetails(true);
    try {
      const res = await fetch(`/api/aircraft/${encodeURIComponent(icao24)}`);
      if (res.ok) {
        const data = await res.json();
        if (data.aircraft) setSelectedAircraft(data.aircraft);
        setSelectedTrack(data.track || []);
        setSelectedRoute(data.route || null);
        setSelectedPhoto(data.photo || null);
        setSelectedProgress(data.progress || null);
      }
    } finally {
      setLoadingAircraftDetails(false);
    }
  }, []);

  const handleSelectAircraft = useCallback(
    (ac: AircraftState) => {
      if (typeof window !== 'undefined' && window.innerWidth < 1024) {
        setRightDrawerOpen(false);
      }
      setSelectedAirport(null);
      setSelectedAircraft(ac);
      setSelectedTrack([]);
      setSelectedRoute(null);
      setSelectedPhoto(null);
      setSelectedProgress(null);
      loadAircraftDetails(ac.icao24);
    },
    [loadAircraftDetails]
  );

  // Refresh selected aircraft track periodically
  useEffect(() => {
    if (!selectedAircraft || !isMapView) return;
    const timer = setInterval(() => {
      loadAircraftDetails(selectedAircraft.icao24);
    }, 8000);
    return () => clearInterval(timer);
  }, [selectedAircraft?.icao24, isMapView, loadAircraftDetails]);

  const handleSelectAirport = useCallback(async (ap: AirportSummary) => {
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setRightDrawerOpen(false);
    }
    setSelectedAircraft(null);
    setFollowAircraft(false);
    setSelectedTrack([]);
    setSelectedRoute(null);
    setSelectedPhoto(null);
    setSelectedProgress(null);
    setSelectedAirport(ap);
    setLoadingAirportTraffic(true);
    try {
      const code = ap.icaoCode || ap.ident;
      const res = await fetch(`/api/airports/${encodeURIComponent(code)}`);
      if (res.ok) {
        const data = await res.json();
        if (data.airport) setSelectedAirport(data.airport);
        setAirportTraffic(data.nearby || []);
      }
    } finally {
      setLoadingAirportTraffic(false);
    }
  }, []);

  const focusAircraftOnMap = useCallback(
    (ac: AircraftState) => {
      navigate('/');
      handleSelectAircraft(ac);
      setFocusTarget({
        lat: ac.latitude,
        lon: ac.longitude,
        zoom: 8,
        ts: Date.now(),
      });
    },
    [navigate, handleSelectAircraft]
  );

  const focusAirportOnMap = useCallback(
    (ap: AirportSummary) => {
      navigate('/');
      handleSelectAirport(ap);
      setFocusTarget({
        lat: ap.latitude,
        lon: ap.longitude,
        zoom: 10,
        ts: Date.now(),
      });
    },
    [navigate, handleSelectAirport]
  );

  return (
    <div
      className={`${
        isMapView ? 'h-dvh overflow-hidden' : 'min-h-dvh'
      } bg-[#070A0F] text-slate-100 flex flex-col`}
    >
      <TopNav
        currentPath={pathname}
        onNavigate={navigate}
        onSelectAircraftFromSearch={focusAircraftOnMap}
        onSelectAirportFromSearch={focusAirportOnMap}
        onOpenAccount={() => setAccountOpen(true)}
      />

      {authError && (
        <div className="bg-rose-950/90 border-b border-rose-800 px-4 py-2 text-xs text-rose-100 flex flex-wrap items-center justify-center gap-3 shrink-0">
          <span>Sign-in issue: {authError}</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void signInWithGoogle()}
              className="px-2.5 py-1 rounded bg-rose-800/80 hover:bg-rose-700 text-rose-50 font-semibold transition-colors"
            >
              Retry Sign In
            </button>
            {authPopupBlocked && typeof window !== 'undefined' && (
              <a
                href={window.location.href}
                target="_blank"
                rel="noopener noreferrer"
                className="px-2.5 py-1 rounded bg-[#F4B400] hover:bg-[#FACC15] text-slate-950 font-bold transition-colors"
              >
                Open in New Tab
              </a>
            )}
            <button
              type="button"
              onClick={clearAuthError}
              aria-label="Dismiss sign-in notice"
              className="px-2 py-1 rounded hover:bg-rose-900/80 text-rose-200 transition-colors"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {isMapView ? (
        <div className="relative flex-1 min-h-0 w-full overflow-hidden">
          <RadarMap
            aircraft={filteredAircraft}
            airports={airports}
            stats={stats}
            selectedAircraft={selectedAircraft}
            selectedTrack={selectedTrack}
            selectedRoute={selectedRoute}
            followAircraft={followAircraft}
            showAirports={preferences.showAirportMarkers}
            showTracks={preferences.showTrackLines}
            loadingRadar={loadingRadar}
            focusTarget={focusTarget}
            rightDrawerOpen={rightDrawerOpen}
            rightDrawerTab={rightDrawerTab}
            filtersActive={
              filters.categories.length !== DEFAULT_FILTERS.categories.length ||
              filters.status !== 'all' ||
              filters.minAltitudeFt > 0 ||
              filters.maxAltitudeFt < 60000 ||
              filters.minSpeedKts > 0 ||
              filters.maxSpeedKts < 800 ||
              Boolean(filters.operatorQuery.trim())
            }
            onToggleRightDrawer={(tab) => {
              if (
                typeof window !== 'undefined' &&
                window.innerWidth < 640
              ) {
                setSelectedAircraft(null);
                setSelectedAirport(null);
                setFollowAircraft(false);
              }
              setRightDrawerOpen((prevOpen) => {
                if (prevOpen && rightDrawerTab === tab) return false;
                return true;
              });
              setRightDrawerTab(tab);
            }}
            onViewportChange={handleViewportChange}
            onSelectAircraft={handleSelectAircraft}
            onSelectAirport={handleSelectAirport}
            onToggleAirports={() =>
              updatePreferences({
                showAirportMarkers: !preferences.showAirportMarkers,
              })
            }
            onToggleTracks={() =>
              updatePreferences({
                showTrackLines: !preferences.showTrackLines,
              })
            }
            onManualRefresh={() => fetchViewportData(viewportBoundsRef.current)}
          />

          <FilterSidebar
            open={rightDrawerOpen}
            activeTab={rightDrawerTab}
            onChangeTab={setRightDrawerTab}
            onClose={() => setRightDrawerOpen(false)}
            filters={filters}
            onChange={setFilters}
            onReset={() => setFilters(DEFAULT_FILTERS)}
            stats={stats}
            filteredVisibleCount={filteredAircraft.length}
            apiError={apiError}
          />

          <DetailsSidebar
            selectedAircraft={selectedAircraft}
            selectedTrack={selectedTrack}
            selectedRoute={selectedRoute}
            selectedPhoto={selectedPhoto}
            selectedProgress={selectedProgress}
            loadingAircraftDetails={loadingAircraftDetails}
            followAircraft={followAircraft}
            onToggleFollow={() => setFollowAircraft((v) => !v)}
            selectedAirport={selectedAirport}
            airportTraffic={airportTraffic}
            loadingAirportTraffic={loadingAirportTraffic}
            onClose={() => {
              setSelectedAircraft(null);
              setSelectedAirport(null);
              setFollowAircraft(false);
              setSelectedTrack([]);
              setSelectedRoute(null);
              setSelectedPhoto(null);
              setSelectedProgress(null);
            }}
            onSelectAircraft={focusAircraftOnMap}
            onSelectAirport={focusAirportOnMap}
            onNavigate={navigate}
          />
        </div>
      ) : pathname.startsWith('/flight/') ? (
        <FlightPage
          icao24={safeDecodeSegment(pathname.replace('/flight/', ''))}
          onNavigate={navigate}
          onFocusOnMap={focusAircraftOnMap}
        />
      ) : pathname.startsWith('/aircraft/') ? (
        <AircraftPage
          icao24={safeDecodeSegment(pathname.replace('/aircraft/', ''))}
          onNavigate={navigate}
          onFocusOnMap={focusAircraftOnMap}
        />
      ) : pathname.startsWith('/airport/') ? (
        <AirportPage
          ident={
            safeDecodeSegment(pathname.replace('/airport/', '')) || 'KJFK'
          }
          onNavigate={navigate}
          onFocusAirportOnMap={focusAirportOnMap}
        />
      ) : pathname === '/search' ? (
        <SearchPage
          initialQuery={searchParams.get('q') || ''}
          onNavigate={navigate}
          onFocusAircraftOnMap={focusAircraftOnMap}
          onFocusAirportOnMap={focusAirportOnMap}
        />
      ) : pathname === '/about' ? (
        <AboutPage onNavigate={navigate} />
      ) : pathname === '/data-sources' ? (
        <DataSourcesPage onNavigate={navigate} />
      ) : pathname === '/privacy' ? (
        <PrivacyPage onNavigate={navigate} />
      ) : pathname === '/terms' ? (
        <TermsPage onNavigate={navigate} />
      ) : (
        <AboutPage onNavigate={navigate} />
      )}

      <AccountModal
        open={accountOpen}
        onClose={() => setAccountOpen(false)}
        onNavigate={navigate}
      />
    </div>
  );
}

export default function App() {
  return (
    <AppErrorBoundary>
      <AuthProvider>
        <SkyTrackShell />
      </AuthProvider>
      <SpeedInsights />
    </AppErrorBoundary>
  );
}
