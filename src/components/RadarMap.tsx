import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import type { GeoJSONSource } from 'maplibre-gl';
import type * as GeoJSON from 'geojson';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';

maplibregl.setWorkerUrl(maplibreWorkerUrl);

import {
  Activity,
  ChevronDown,
  Compass,
  Globe,
  Layers,
  Map as MapIcon,
  Maximize2,
  Minimize2,
  Minus,
  Mountain,
  Plus,
  Radar,
  RefreshCw,
  Route,
  SlidersHorizontal,
  Tag,
  TowerControl,
} from 'lucide-react';
import {
  AircraftState,
  AirportSummary,
  RadarStats,
  TrackPoint,
  VerifiedRoute,
} from '../types/aviation.ts';
import { registerRadarIcons } from '../utils/mapIcons.ts';

export type RadarMapStyleMode = 'dark' | 'standard' | 'satellite' | 'terrain';

interface RadarMapProps {
  aircraft: AircraftState[];
  airports: AirportSummary[];
  stats: RadarStats | null;
  selectedAircraft: AircraftState | null;
  selectedTrack: TrackPoint[];
  selectedRoute: VerifiedRoute | null;
  followAircraft: boolean;
  showAirports: boolean;
  showTracks: boolean;
  loadingRadar: boolean;
  focusTarget: { lat: number; lon: number; zoom: number; ts: number } | null;
  rightDrawerOpen: boolean;
  rightDrawerTab: 'filters' | 'stats';
  filtersActive: boolean;
  onToggleRightDrawer: (tab: 'filters' | 'stats') => void;
  onViewportChange: (bounds: {
    lamin: number;
    lomin: number;
    lamax: number;
    lomax: number;
    zoom: number;
  }) => void;
  onSelectAircraft: (ac: AircraftState) => void;
  onSelectAirport: (ap: AirportSummary) => void;
  onToggleAirports: () => void;
  onToggleTracks: () => void;
  onManualRefresh: () => void;
}

const CARTO_GLYPHS =
  'https://tiles.basemaps.cartocdn.com/v/20261118-01/fonts/{fontstack}/{range}.pbf';

const CARTO_RASTER_FALLBACK_STYLE: maplibregl.StyleSpecification = {
  version: 8,
  glyphs: CARTO_GLYPHS,
  sources: {
    'carto-dark': {
      type: 'raster',
      tiles: [
        'https://a.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}@2x.png',
        'https://b.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}@2x.png',
        'https://c.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}@2x.png',
      ],
      tileSize: 256,
      attribution: '&copy; OpenStreetMap contributors &copy; CARTO',
    },
  },
  layers: [
    {
      id: 'carto-dark-layer',
      type: 'raster',
      source: 'carto-dark',
      minzoom: 0,
      maxzoom: 20,
    },
  ],
};

const SATELLITE_STYLE: maplibregl.StyleSpecification = {
  version: 8,
  glyphs: CARTO_GLYPHS,
  sources: {
    'esri-imagery': {
      type: 'raster',
      tiles: [
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      ],
      tileSize: 256,
      attribution: '&copy; Esri, Maxar, Earthstar Geographics',
    },
    'carto-dark-labels': {
      type: 'raster',
      tiles: [
        'https://a.basemaps.cartocdn.com/dark_only_labels/{z}/{x}/{y}@2x.png',
        'https://b.basemaps.cartocdn.com/dark_only_labels/{z}/{x}/{y}@2x.png',
      ],
      tileSize: 256,
    },
  },
  layers: [
    {
      id: 'esri-imagery-layer',
      type: 'raster',
      source: 'esri-imagery',
      minzoom: 0,
      maxzoom: 19,
    },
    {
      id: 'carto-labels-overlay',
      type: 'raster',
      source: 'carto-dark-labels',
      minzoom: 0,
      maxzoom: 19,
    },
  ],
};

const TERRAIN_STYLE: maplibregl.StyleSpecification = {
  version: 8,
  glyphs: CARTO_GLYPHS,
  sources: {
    'esri-topo-terrain': {
      type: 'raster',
      tiles: [
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}',
      ],
      tileSize: 256,
      attribution: '&copy; Esri, USGS, NOAA',
    },
  },
  layers: [
    {
      id: 'esri-topo-terrain-layer',
      type: 'raster',
      source: 'esri-topo-terrain',
      minzoom: 0,
      maxzoom: 19,
    },
  ],
};

const BASE_MAP_OPTIONS: ReadonlyArray<{
  id: RadarMapStyleMode;
  label: string;
  shortLabel: string;
  description: string;
}> = [
  {
    id: 'dark',
    label: 'Radar Dark',
    shortLabel: 'Radar',
    description: 'High-contrast dark vector radar',
  },
  {
    id: 'standard',
    label: 'Standard',
    shortLabel: 'Standard',
    description: 'Clean daytime streets & airspace',
  },
  {
    id: 'satellite',
    label: 'Satellite',
    shortLabel: 'Satellite',
    description: 'Aerial imagery with place labels',
  },
  {
    id: 'terrain',
    label: 'Terrain',
    shortLabel: 'Terrain',
    description: 'Shaded relief & topographic contours',
  },
];

function getStyleForMode(
  mode: RadarMapStyleMode
): string | maplibregl.StyleSpecification {
  if (mode === 'standard') {
    return 'https://basemaps.cartocdn.com/gl/voyager-gl-style/style.json';
  }
  if (mode === 'satellite') {
    return SATELLITE_STYLE;
  }
  if (mode === 'terrain') {
    return TERRAIN_STYLE;
  }
  return 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json';
}

function colorForAltitude(altitudeFt: number | null): string {
  if (altitudeFt === null || altitudeFt < 5000) return '#FACC15';
  if (altitudeFt < 15000) return '#4ADE80';
  if (altitudeFt < 28000) return '#38BDF8';
  return '#A855F7';
}

function iconForAircraft(ac: AircraftState, isSelected: boolean): string {
  if (isSelected) return 'plane-selected';
  if (ac.onGround) return 'plane-ground';
  switch (ac.aircraftClass) {
    case 'commercial':
      return 'plane-commercial';
    case 'cargo':
      return 'plane-cargo';
    case 'private':
      return 'plane-private';
    case 'helicopter':
      return 'plane-helicopter';
    default:
      return 'plane-other';
  }
}

export function RadarMap({
  aircraft,
  airports,
  stats,
  selectedAircraft,
  selectedTrack,
  selectedRoute,
  followAircraft,
  showAirports,
  showTracks,
  loadingRadar,
  focusTarget,
  rightDrawerOpen,
  rightDrawerTab,
  filtersActive,
  onToggleRightDrawer,
  onViewportChange,
  onSelectAircraft,
  onSelectAirport,
  onToggleAirports,
  onToggleTracks,
  onManualRefresh,
}: RadarMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const mapReadyRef = useRef(false);
  const layersMenuRef = useRef<HTMLDivElement>(null);
  const switcherRef = useRef<HTMLDivElement>(null);

  const [isFullscreen, setIsFullscreen] = useState(false);
  const [mapStyleMode, setMapStyleMode] = useState<RadarMapStyleMode>('dark');
  const [showLabels, setShowLabels] = useState(false);
  const [layersMenuOpen, setLayersMenuOpen] = useState(false);
  const [mobileSwitcherOpen, setMobileSwitcherOpen] = useState(false);

  // Keep latest callbacks & data in refs for MapLibre lifecycle and event handlers
  const aircraftByIcaoRef = useRef<Map<string, AircraftState>>(new Map());
  const airportByIdentRef = useRef<Map<string, AirportSummary>>(new Map());
  const airportsRef = useRef<AirportSummary[]>([]);
  const showAirportsRef = useRef(showAirports);
  const showTracksRef = useRef(showTracks);
  const showLabelsRef = useRef(showLabels);
  const mapStyleModeRef = useRef<RadarMapStyleMode>(mapStyleMode);
  const selectedAircraftRef = useRef<AircraftState | null>(selectedAircraft);
  const selectedTrackRef = useRef<TrackPoint[]>(selectedTrack);
  const selectedRouteRef = useRef<VerifiedRoute | null>(selectedRoute);
  const onSelectAircraftRef = useRef(onSelectAircraft);
  const onSelectAirportRef = useRef(onSelectAirport);
  const onViewportChangeRef = useRef(onViewportChange);
  const selectedIcaoRef = useRef<string | null>(null);

  airportsRef.current = airports;
  showAirportsRef.current = showAirports;
  showTracksRef.current = showTracks;
  showLabelsRef.current = showLabels;
  mapStyleModeRef.current = mapStyleMode;
  selectedAircraftRef.current = selectedAircraft;
  selectedTrackRef.current = selectedTrack;
  selectedRouteRef.current = selectedRoute;
  onSelectAircraftRef.current = onSelectAircraft;
  onSelectAirportRef.current = onSelectAirport;
  onViewportChangeRef.current = onViewportChange;
  selectedIcaoRef.current = selectedAircraft?.icao24 ?? null;

  const snapshotMetaRef = useRef<{
    receivedAtMs: number;
    list: AircraftState[];
  }>({ receivedAtMs: Date.now(), list: [] });

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (
        layersMenuRef.current &&
        !layersMenuRef.current.contains(e.target as Node)
      ) {
        setLayersMenuOpen(false);
      }
      if (
        switcherRef.current &&
        !switcherRef.current.contains(e.target as Node)
      ) {
        setMobileSwitcherOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  useEffect(() => {
    const map = new Map<string, AircraftState>();
    for (const ac of aircraft) {
      map.set(ac.icao24, ac);
    }
    aircraftByIcaoRef.current = map;
    snapshotMetaRef.current = { receivedAtMs: Date.now(), list: aircraft };
  }, [aircraft]);

  useEffect(() => {
    const map = new Map<string, AirportSummary>();
    for (const ap of airports) {
      map.set(ap.ident, ap);
    }
    airportByIdentRef.current = map;
  }, [airports]);

  const buildAircraftGeoJson = useMemo(() => {
    return (list: AircraftState[], elapsedSec: number) => {
      const clampedSec = Math.min(12, Math.max(0, elapsedSec));
      const features: GeoJSON.Feature<GeoJSON.Point>[] = list.map((ac) => {
        let lat = ac.latitude;
        let lon = ac.longitude;

        if (
          clampedSec > 0.05 &&
          !ac.onGround &&
          ac.groundSpeedKts !== null &&
          ac.groundSpeedKts > 20 &&
          ac.headingDeg !== null
        ) {
          const distNm = (ac.groundSpeedKts * clampedSec) / 3600;
          const radHdg = (ac.headingDeg * Math.PI) / 180;
          const dLat = (distNm / 60) * Math.cos(radHdg);
          const cosLat = Math.max(0.15, Math.cos((lat * Math.PI) / 180));
          const dLon = ((distNm / 60) * Math.sin(radHdg)) / cosLat;
          lat = Math.max(-85, Math.min(85, lat + dLat));
          lon = ((lon + dLon + 540) % 360) - 180;
        }

        const isSel = selectedIcaoRef.current === ac.icao24;
        const call = ac.callsign || ac.icao24.toUpperCase();
        const fl =
          !ac.onGround && ac.altitudeFt !== null && ac.altitudeFt >= 1000
            ? ` FL${Math.round(ac.altitudeFt / 100)
                .toString()
                .padStart(3, '0')}`
            : '';

        return {
          type: 'Feature',
          geometry: {
            type: 'Point',
            coordinates: [lon, lat],
          },
          properties: {
            icao24: ac.icao24,
            callsign: call,
            labelText: `${call}${fl}`,
            heading: ac.headingDeg ?? 0,
            iconName: iconForAircraft(ac, isSel),
            isSelected: isSel ? 1 : 0,
          },
        };
      });

      return {
        type: 'FeatureCollection' as const,
        features,
      };
    };
  }, []);

  const buildTrackGeoJson = useMemo(() => {
    return (points: TrackPoint[]): GeoJSON.FeatureCollection<GeoJSON.LineString> => {
      if (points.length < 2) {
        return { type: 'FeatureCollection', features: [] };
      }
      const features: GeoJSON.Feature<GeoJSON.LineString>[] = [];
      for (let i = 0; i < points.length - 1; i++) {
        const a = points[i];
        const b = points[i + 1];
        features.push({
          type: 'Feature',
          geometry: {
            type: 'LineString',
            coordinates: [
              [a.longitude, a.latitude],
              [b.longitude, b.latitude],
            ],
          },
          properties: {
            color: colorForAltitude(b.altitudeFt ?? a.altitudeFt),
          },
        });
      }
      return { type: 'FeatureCollection', features };
    };
  }, []);

  const buildRouteGeoJson = useMemo(() => {
    return (
      route: VerifiedRoute | null
    ): GeoJSON.FeatureCollection<GeoJSON.LineString> => {
      if (!route?.origin || !route?.destination) {
        return { type: 'FeatureCollection', features: [] };
      }
      return {
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            geometry: {
              type: 'LineString',
              coordinates: [
                [route.origin.longitude, route.origin.latitude],
                [route.destination.longitude, route.destination.latitude],
              ],
            },
            properties: {},
          },
        ],
      };
    };
  }, []);

  // Initialize MapLibre GL JS instance
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    let disposed = false;
    let interactionsBound = false;
    let styleFallbackApplied = false;

    const initialCenter: [number, number] = focusTarget
      ? [focusTarget.lon, focusTarget.lat]
      : [-20, 34];
    const initialZoom = focusTarget ? focusTarget.zoom : 2.3;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: getStyleForMode(mapStyleModeRef.current),
      center: initialCenter,
      zoom: initialZoom,
      minZoom: 1.5,
      maxZoom: 17,
      attributionControl: { compact: true },
    });

    mapRef.current = map;

    const emitBounds = () => {
      if (disposed) return;
      const b = map.getBounds();
      onViewportChangeRef.current({
        lamin: Math.max(-85, b.getSouth()),
        lomin: Math.max(-180, b.getWest()),
        lamax: Math.min(85, b.getNorth()),
        lomax: Math.min(180, b.getEast()),
        zoom: map.getZoom(),
      });
    };

    const applyStyleFallback = () => {
      if (!disposed && !styleFallbackApplied && !mapReadyRef.current) {
        styleFallbackApplied = true;
        map.setStyle(CARTO_RASTER_FALLBACK_STYLE);
      }
    };

    const styleFallbackTimer = setTimeout(applyStyleFallback, 7000);
    map.on('error', (e: maplibregl.ErrorEvent & { sourceId?: string }) => {
      if (!mapReadyRef.current && !e.sourceId && e.error) {
        applyStyleFallback();
      }
    });

    const setupRadarLayers = async () => {
      if (disposed) return;
      await registerRadarIcons(map);
      if (disposed || map.getSource('aircraft-source')) return;

      const isLightBase =
        mapStyleModeRef.current === 'standard' ||
        mapStyleModeRef.current === 'terrain';
      const labelHalo = isLightBase ? '#FFFFFF' : '#0B0F17';
      const labelColor = isLightBase ? '#0F172A' : '#F8FAFC';
      const airportTextColor = isLightBase ? '#1D4ED8' : '#7DD3FC';

      map.addSource('airports-source', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });

      map.addLayer({
        id: 'airports-layer',
        type: 'symbol',
        source: 'airports-source',
        layout: {
          'icon-image': ['get', 'iconName'],
          'icon-size': [
            'case',
            ['==', ['get', 'type'], 'large_airport'],
            0.78,
            0.55,
          ],
          'icon-allow-overlap': true,
          'text-field': [
            'step',
            ['zoom'],
            '',
            5.0,
            ['get', 'code'],
          ],
          'text-font': ['Open Sans Bold', 'Noto Sans Regular'],
          'text-size': 10,
          'text-offset': [0, 1.3],
          'text-anchor': 'top',
          'text-optional': true,
        },
        paint: {
          'text-color': airportTextColor,
          'text-halo-color': labelHalo,
          'text-halo-width': 1.5,
        },
      });

      map.addSource('route-source', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });

      map.addLayer({
        id: 'route-line-layer',
        type: 'line',
        source: 'route-source',
        layout: {
          'line-join': 'round',
          'line-cap': 'round',
        },
        paint: {
          'line-color': '#F4B400',
          'line-width': 1.8,
          'line-dasharray': [3, 3],
          'line-opacity': 0.78,
        },
      });

      map.addSource('track-source', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });

      map.addLayer({
        id: 'track-line-layer',
        type: 'line',
        source: 'track-source',
        layout: {
          'line-join': 'round',
          'line-cap': 'round',
        },
        paint: {
          'line-color': ['coalesce', ['get', 'color'], '#FACC15'],
          'line-width': 3,
          'line-opacity': 0.95,
        },
      });

      map.addSource('aircraft-source', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
        cluster: false,
      });

      map.addLayer({
        id: 'aircraft-unclustered',
        type: 'symbol',
        source: 'aircraft-source',
        layout: {
          'icon-image': ['get', 'iconName'],
          'icon-size': [
            'interpolate',
            ['linear'],
            ['zoom'],
            1.5,
            0.3,
            3.5,
            0.42,
            6,
            0.58,
            10,
            0.78,
          ],
          'icon-rotate': ['get', 'heading'],
          'icon-rotation-alignment': 'map',
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
          'text-field': showLabelsRef.current
            ? ['get', 'labelText']
            : [
                'step',
                ['zoom'],
                '',
                7.2,
                ['get', 'labelText'],
              ],
          'text-font': ['Open Sans Regular', 'Noto Sans Regular'],
          'text-size': 10,
          'text-offset': [0, 1.4],
          'text-anchor': 'top',
          'text-optional': true,
        },
        paint: {
          'text-color': labelColor,
          'text-halo-color': labelHalo,
          'text-halo-width': 1.5,
        },
      });

      map.addSource('selected-aircraft-source', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });

      map.addLayer({
        id: 'selected-aircraft-layer',
        type: 'symbol',
        source: 'selected-aircraft-source',
        layout: {
          'icon-image': 'plane-selected',
          'icon-size': 0.9,
          'icon-rotate': ['get', 'heading'],
          'icon-rotation-alignment': 'map',
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
          'text-field': ['get', 'labelText'],
          'text-font': ['Open Sans Bold', 'Noto Sans Regular'],
          'text-size': 11,
          'text-offset': [0, 1.65],
          'text-anchor': 'top',
          'text-optional': true,
        },
        paint: {
          'text-color': '#EF4444',
          'text-halo-color': labelHalo,
          'text-halo-width': 1.8,
        },
      });

      clearTimeout(styleFallbackTimer);
      mapReadyRef.current = true;

      // Immediately push current aircraft, airports, track, and route data
      if (snapshotMetaRef.current.list.length > 0) {
        const acSrc = map.getSource('aircraft-source') as GeoJSONSource | undefined;
        acSrc?.setData(buildAircraftGeoJson(snapshotMetaRef.current.list, 0));
      }
      if (showAirportsRef.current && airportsRef.current.length > 0) {
        const apSrc = map.getSource('airports-source') as GeoJSONSource | undefined;
        apSrc?.setData({
          type: 'FeatureCollection',
          features: airportsRef.current.map((ap) => ({
            type: 'Feature',
            geometry: {
              type: 'Point',
              coordinates: [ap.longitude, ap.latitude],
            },
            properties: {
              ident: ap.ident,
              code: ap.iataCode || ap.icaoCode || ap.ident,
              type: ap.type,
              iconName:
                ap.type === 'large_airport' ? 'airport-large' : 'airport-medium',
            },
          })),
        });
      }
      if (selectedAircraftRef.current) {
        const selSrc = map.getSource('selected-aircraft-source') as
          | GeoJSONSource
          | undefined;
        selSrc?.setData(
          buildAircraftGeoJson([selectedAircraftRef.current], 0)
        );
      }
      if (showTracksRef.current) {
        const trkSrc = map.getSource('track-source') as GeoJSONSource | undefined;
        trkSrc?.setData(buildTrackGeoJson(selectedTrackRef.current));
        const rteSrc = map.getSource('route-source') as GeoJSONSource | undefined;
        rteSrc?.setData(buildRouteGeoJson(selectedRouteRef.current));
      }

      emitBounds();

      if (interactionsBound) return;
      interactionsBound = true;

      const handleAircraftClick = (e: maplibregl.MapLayerMouseEvent) => {
        const feat = e.features?.[0];
        const icao24 = feat?.properties?.icao24 as string | undefined;
        if (!icao24) return;
        const ac = aircraftByIcaoRef.current.get(icao24);
        if (ac) {
          onSelectAircraftRef.current(ac);
        }
      };

      map.on('click', 'aircraft-unclustered', handleAircraftClick);
      map.on('click', 'selected-aircraft-layer', handleAircraftClick);

      map.on('click', 'airports-layer', (e: maplibregl.MapLayerMouseEvent) => {
        const feat = e.features?.[0];
        const ident = feat?.properties?.ident as string | undefined;
        if (!ident) return;
        const ap = airportByIdentRef.current.get(ident);
        if (ap) {
          onSelectAirportRef.current(ap);
        }
      });

      for (const layer of [
        'aircraft-unclustered',
        'selected-aircraft-layer',
        'airports-layer',
      ]) {
        map.on('mouseenter', layer, () => {
          map.getCanvas().style.cursor = 'pointer';
        });
        map.on('mouseleave', layer, () => {
          map.getCanvas().style.cursor = '';
        });
      }
    };

    map.on('style.load', () => {
      void setupRadarLayers();
    });
    map.on('load', () => {
      void setupRadarLayers();
    });

    map.on('moveend', () => {
      if (mapReadyRef.current) emitBounds();
    });

    const resizeObserver =
      typeof ResizeObserver !== 'undefined' && containerRef.current
        ? new ResizeObserver(() => {
            if (!disposed) map.resize();
          })
        : null;
    if (resizeObserver && containerRef.current) {
      resizeObserver.observe(containerRef.current);
    }

    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);

    return () => {
      disposed = true;
      clearTimeout(styleFallbackTimer);
      resizeObserver?.disconnect();
      document.removeEventListener('fullscreenchange', onFsChange);
      mapReadyRef.current = false;
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Switch base map dynamically via MapLibre setStyle without losing radar layers
  const selectBaseMap = (mode: RadarMapStyleMode) => {
    if (mode === mapStyleModeRef.current) {
      setMobileSwitcherOpen(false);
      return;
    }
    mapStyleModeRef.current = mode;
    setMapStyleMode(mode);
    setMobileSwitcherOpen(false);
    const map = mapRef.current;
    if (!map) return;
    mapReadyRef.current = false;
    map.setStyle(getStyleForMode(mode));
  };

  // Update aircraft callsign label visibility dynamically
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReadyRef.current || !map.getLayer('aircraft-unclustered')) {
      return;
    }
    map.setLayoutProperty(
      'aircraft-unclustered',
      'text-field',
      showLabels
        ? ['get', 'labelText']
        : ['step', ['zoom'], '', 7.2, ['get', 'labelText']]
    );
  }, [showLabels]);

  // Push live aircraft & smooth dead-reckoning interpolation
  useEffect(() => {
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const pushPositions = (elapsedSec: number) => {
      const map = mapRef.current;
      if (!map || !mapReadyRef.current) return;

      const acSrc = map.getSource('aircraft-source') as
        | GeoJSONSource
        | undefined;
      if (acSrc) {
        acSrc.setData(
          buildAircraftGeoJson(snapshotMetaRef.current.list, elapsedSec)
        );
      }

      const selSrc = map.getSource('selected-aircraft-source') as
        | GeoJSONSource
        | undefined;
      if (selSrc) {
        const selAc = selectedIcaoRef.current
          ? aircraftByIcaoRef.current.get(selectedIcaoRef.current) ||
            selectedAircraft
          : null;
        selSrc.setData(
          selAc
            ? buildAircraftGeoJson([selAc], elapsedSec)
            : { type: 'FeatureCollection', features: [] }
        );
      }
    };

    pushPositions(0);
    if (prefersReducedMotion || aircraft.length === 0) return;

    let rafId = 0;
    let lastTick = 0;
    const step = (ts: number) => {
      const intervalMs = snapshotMetaRef.current.list.length > 3000 ? 450 : 220;
      if (ts - lastTick >= intervalMs) {
        lastTick = ts;
        const elapsedSec =
          (Date.now() - snapshotMetaRef.current.receivedAtMs) / 1000;
        pushPositions(elapsedSec);
      }
      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [aircraft, selectedAircraft, buildAircraftGeoJson]);

  // Update airport markers layer
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReadyRef.current) return;
    const src = map.getSource('airports-source') as GeoJSONSource | undefined;
    if (!src) return;

    if (!showAirports) {
      src.setData({ type: 'FeatureCollection', features: [] });
      return;
    }

    const features: GeoJSON.Feature<GeoJSON.Point>[] = airports.map((ap) => ({
      type: 'Feature',
      geometry: {
        type: 'Point',
        coordinates: [ap.longitude, ap.latitude],
      },
      properties: {
        ident: ap.ident,
        code: ap.iataCode || ap.icaoCode || ap.ident,
        type: ap.type,
        iconName:
          ap.type === 'large_airport' ? 'airport-large' : 'airport-medium',
      },
    }));

    src.setData({ type: 'FeatureCollection', features });
  }, [airports, showAirports]);

  // Update altitude-colored observed track & verified route line
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReadyRef.current) return;

    const trackSrc = map.getSource('track-source') as GeoJSONSource | undefined;
    if (trackSrc) {
      trackSrc.setData(
        showTracks
          ? buildTrackGeoJson(selectedTrack)
          : { type: 'FeatureCollection', features: [] }
      );
    }

    const routeSrc = map.getSource('route-source') as GeoJSONSource | undefined;
    if (routeSrc) {
      routeSrc.setData(
        showTracks
          ? buildRouteGeoJson(selectedRoute)
          : { type: 'FeatureCollection', features: [] }
      );
    }
  }, [
    selectedTrack,
    selectedRoute,
    showTracks,
    buildTrackGeoJson,
    buildRouteGeoJson,
  ]);

  // Follow selected aircraft when tracking mode is enabled
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReadyRef.current || !followAircraft || !selectedAircraft) {
      return;
    }
    map.easeTo({
      center: [selectedAircraft.longitude, selectedAircraft.latitude],
      duration: 600,
    });
  }, [followAircraft, selectedAircraft]);

  // Fly to external search / focus target
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focusTarget) return;
    map.flyTo({
      center: [focusTarget.lon, focusTarget.lat],
      zoom: focusTarget.zoom,
      duration: 900,
    });
  }, [focusTarget]);

  const toggleFullscreen = async () => {
    const wrapper = containerRef.current?.parentElement;
    if (!wrapper) return;
    if (!document.fullscreenElement) {
      await wrapper.requestFullscreen().catch(() => {});
    } else {
      await document.exitFullscreen().catch(() => {});
    }
  };

  const renderModeIcon = (mode: RadarMapStyleMode, className = 'w-3.5 h-3.5') => {
    switch (mode) {
      case 'standard':
        return <MapIcon className={className} />;
      case 'satellite':
        return <Globe className={className} />;
      case 'terrain':
        return <Mountain className={className} />;
      case 'dark':
      default:
        return <Radar className={className} />;
    }
  };

  const activeBaseMapOption =
    BASE_MAP_OPTIONS.find((opt) => opt.id === mapStyleMode) ??
    BASE_MAP_OPTIONS[0];

  return (
    <div className="absolute inset-0 bg-[#070A0F]">
      <div
        ref={containerRef}
        className="w-full h-full"
        aria-label="Live Air Traffic Radar Map"
      />

      {/* Top-Right Dedicated Base Map Layer Switcher Control */}
      <div
        ref={switcherRef}
        className={`fixed top-[68px] z-20 transition-all duration-200 ${
          rightDrawerOpen ? 'right-3 sm:right-[344px]' : 'right-3 sm:right-4'
        }`}
      >
        {/* Desktop Segmented Layer Switcher */}
        <div
          role="group"
          aria-label="Map base layer switcher"
          className="hidden sm:flex items-center gap-1 p-1 bg-[#161B24]/95 backdrop-blur border border-slate-700/90 rounded-xl shadow-2xl"
        >
          {BASE_MAP_OPTIONS.map((mode) => {
            const active = mapStyleMode === mode.id;
            return (
              <button
                key={mode.id}
                type="button"
                onClick={() => selectBaseMap(mode.id)}
                title={mode.description}
                aria-pressed={active}
                className={`h-8 px-2.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[#F4B400] text-slate-950 font-semibold shadow-sm'
                    : 'text-slate-300 hover:text-white hover:bg-slate-800/80'
                }`}
              >
                {renderModeIcon(mode.id)}
                <span>{mode.shortLabel}</span>
              </button>
            );
          })}
        </div>

        {/* Mobile Compact Layer Switcher Dropdown */}
        <div className="sm:hidden relative flex flex-col items-end">
          <button
            type="button"
            onClick={() => setMobileSwitcherOpen((v) => !v)}
            aria-expanded={mobileSwitcherOpen}
            aria-label="Switch base map layer"
            className="h-9 px-3 rounded-xl bg-[#161B24]/95 backdrop-blur border border-slate-700/90 shadow-xl text-xs font-semibold text-slate-100 flex items-center gap-1.5 whitespace-nowrap"
          >
            <span className="text-[#F4B400]">
              {renderModeIcon(mapStyleMode)}
            </span>
            <span>{activeBaseMapOption.shortLabel}</span>
            <ChevronDown
              className={`w-3.5 h-3.5 text-slate-400 transition-transform ${
                mobileSwitcherOpen ? 'rotate-180' : ''
              }`}
            />
          </button>

          {mobileSwitcherOpen && (
            <div className="mt-1.5 w-48 bg-[#161B24]/98 backdrop-blur border border-slate-700/90 rounded-xl shadow-2xl p-1.5 space-y-1">
              {BASE_MAP_OPTIONS.map((mode) => {
                const active = mapStyleMode === mode.id;
                return (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => selectBaseMap(mode.id)}
                    aria-pressed={active}
                    className={`w-full px-2.5 py-2 rounded-lg text-xs font-medium flex items-center justify-between transition-colors ${
                      active
                        ? 'bg-[#F4B400] text-slate-950 font-semibold'
                        : 'text-slate-200 hover:bg-slate-800'
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      {renderModeIcon(mode.id)}
                      <span>{mode.label}</span>
                    </span>
                    {active && <span className="text-[10px]">ACTIVE</span>}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* FR24-Style Bottom-Center Floating Control Dock */}
      <div
        ref={layersMenuRef}
        className="fixed bottom-4 left-1/2 -translate-x-1/2 z-20 flex flex-col items-center gap-2 max-w-[calc(100vw-24px)]"
      >
        {layersMenuOpen && (
          <div className="w-72 bg-[#161B24]/98 backdrop-blur border border-slate-700/90 rounded-xl shadow-2xl p-3.5 space-y-3">
            <div>
              <div className="text-[11px] font-semibold text-slate-400 mb-1.5">
                Base Map Layer
              </div>
              <div className="grid grid-cols-2 gap-1 p-1 bg-[#0F131A] border border-slate-800 rounded-lg">
                {BASE_MAP_OPTIONS.map((mode) => {
                  const active = mapStyleMode === mode.id;
                  return (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => selectBaseMap(mode.id)}
                      aria-pressed={active}
                      className={`py-1.5 px-2 text-xs font-semibold rounded-md flex items-center justify-center gap-1.5 transition-colors ${
                        active
                          ? 'bg-[#F4B400] text-slate-950'
                          : 'text-slate-300 hover:text-white hover:bg-slate-800/60'
                      }`}
                    >
                      {renderModeIcon(mode.id, 'w-3 h-3')}
                      <span>{mode.shortLabel}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="border-t border-slate-800 pt-2.5 space-y-1.5 text-xs">
              <button
                type="button"
                onClick={onToggleAirports}
                className="w-full px-2.5 py-1.5 rounded-md hover:bg-slate-800/70 flex items-center justify-between text-slate-200"
              >
                <span className="flex items-center gap-2">
                  <TowerControl className="w-3.5 h-3.5 text-sky-400" />
                  <span>Airport Pins</span>
                </span>
                <span className="font-mono text-[11px] text-[#FACC15]">
                  {showAirports ? 'ON' : 'OFF'}
                </span>
              </button>

              <button
                type="button"
                onClick={onToggleTracks}
                className="w-full px-2.5 py-1.5 rounded-md hover:bg-slate-800/70 flex items-center justify-between text-slate-200"
              >
                <span className="flex items-center gap-2">
                  <Route className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Flight Paths</span>
                </span>
                <span className="font-mono text-[11px] text-[#FACC15]">
                  {showTracks ? 'ON' : 'OFF'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setShowLabels((v) => !v)}
                className="w-full px-2.5 py-1.5 rounded-md hover:bg-slate-800/70 flex items-center justify-between text-slate-200"
              >
                <span className="flex items-center gap-2">
                  <Tag className="w-3.5 h-3.5 text-[#FACC15]" />
                  <span>Aircraft Labels</span>
                </span>
                <span className="font-mono text-[11px] text-[#FACC15]">
                  {showLabels ? 'ON' : 'AUTO'}
                </span>
              </button>
            </div>
          </div>
        )}

        <div className="bg-[#161B24]/95 backdrop-blur border border-slate-700/90 rounded-xl shadow-2xl px-1.5 py-1 flex items-center gap-1 whitespace-nowrap">
          <button
            type="button"
            onClick={() => onToggleRightDrawer('stats')}
            className={`h-9 px-3 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
              rightDrawerOpen && rightDrawerTab === 'stats'
                ? 'bg-[#F4B400] text-slate-950 font-semibold'
                : 'text-slate-200 hover:bg-slate-800'
            }`}
          >
            <Activity
              className={`w-3.5 h-3.5 ${
                rightDrawerOpen && rightDrawerTab === 'stats'
                  ? 'text-slate-950'
                  : 'text-[#F4B400]'
              }`}
            />
            <span className="font-mono">
              {stats ? `${aircraft.length.toLocaleString()} live` : 'Radar'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => onToggleRightDrawer('filters')}
            className={`h-9 px-3 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
              rightDrawerOpen && rightDrawerTab === 'filters'
                ? 'bg-[#F4B400] text-slate-950 font-semibold'
                : filtersActive
                ? 'bg-[#1F2633] text-[#FACC15] border border-[#F4B400]/50'
                : 'text-slate-200 hover:bg-slate-800'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Filters</span>
          </button>

          <button
            type="button"
            onClick={() => setLayersMenuOpen((v) => !v)}
            className={`h-9 px-3 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
              layersMenuOpen
                ? 'bg-[#F4B400] text-slate-950 font-semibold'
                : 'text-slate-200 hover:bg-slate-800'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Map Style</span>
          </button>

          <button
            type="button"
            onClick={onManualRefresh}
            className="h-9 w-9 rounded-lg flex items-center justify-center text-slate-200 hover:bg-slate-800 transition-colors shrink-0"
            aria-label="Refresh radar snapshot"
            title="Refresh radar snapshot"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${
                loadingRadar ? 'animate-spin text-[#F4B400]' : ''
              }`}
            />
          </button>
        </div>
      </div>

      {/* Bottom-Right Map Zoom & Viewport Controls */}
      <div
        className={`fixed bottom-4 z-20 hidden sm:flex flex-col gap-2 transition-all duration-200 ${
          rightDrawerOpen ? 'right-[344px]' : 'right-4'
        }`}
      >
        <div className="bg-[#161B24]/95 backdrop-blur border border-slate-700/90 rounded-xl overflow-hidden shadow-xl flex flex-col divide-y divide-slate-800">
          <button
            type="button"
            onClick={() => mapRef.current?.zoomIn({ duration: 250 })}
            className="w-10 h-10 flex items-center justify-center text-slate-200 hover:bg-slate-800 transition-colors"
            aria-label="Zoom in"
            title="Zoom in"
          >
            <Plus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => mapRef.current?.zoomOut({ duration: 250 })}
            className="w-10 h-10 flex items-center justify-center text-slate-200 hover:bg-slate-800 transition-colors"
            aria-label="Zoom out"
            title="Zoom out"
          >
            <Minus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() =>
              mapRef.current?.flyTo({
                center: [-20, 34],
                zoom: 2.3,
                duration: 700,
              })
            }
            className="w-10 h-10 flex items-center justify-center text-slate-200 hover:bg-slate-800 transition-colors"
            aria-label="Reset world view"
            title="Reset world view"
          >
            <Compass className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={toggleFullscreen}
            className="w-10 h-10 flex items-center justify-center text-slate-200 hover:bg-slate-800 transition-colors"
            aria-label="Toggle fullscreen"
            title="Toggle fullscreen"
          >
            {isFullscreen ? (
              <Minimize2 className="w-4 h-4" />
            ) : (
              <Maximize2 className="w-4 h-4" />
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
