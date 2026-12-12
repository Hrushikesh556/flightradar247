export interface RouteSeoMetadata {
  title: string;
  description: string;
  path: string;
  jsonLd?: Record<string, unknown>;
}

const DEFAULT_TITLE = 'flightradar247 — Live Flightradar & Skytracker Map';
const DEFAULT_DESCRIPTION =
  'Track live flights worldwide with flightradar247—real-time flightradar, skytracker ADS-B telemetry, aircraft photos, and Skyscanner route status.';

function upsertMeta(attr: 'name' | 'property', key: string, content: string) {
  if (typeof document === 'undefined') return;
  let el = document.head.querySelector<HTMLMetaElement>(
    `meta[${attr}="${key}"]`
  );
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function upsertCanonical(url: string) {
  if (typeof document === 'undefined') return;
  let link = document.head.querySelector<HTMLLinkElement>(
    'link[rel="canonical"]'
  );
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', 'canonical');
    document.head.appendChild(link);
  }
  link.setAttribute('href', url);
}

function upsertDynamicJsonLd(payload?: Record<string, unknown>) {
  if (typeof document === 'undefined') return;
  const id = 'flightradar247-dynamic-ld';
  let script = document.getElementById(id) as HTMLScriptElement | null;
  if (!payload) {
    if (script) script.remove();
    return;
  }
  if (!script) {
    script = document.createElement('script');
    script.id = id;
    script.type = 'application/ld+json';
    document.head.appendChild(script);
  }
  script.textContent = JSON.stringify(payload);
}

export function applyRouteSeo(meta: RouteSeoMetadata) {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  const origin = window.location.origin;
  const cleanPath = meta.path.startsWith('/') ? meta.path : `/${meta.path}`;
  const canonicalUrl = `${origin}${cleanPath}`;
  const ogImageUrl = `${origin}/og-cover.jpg`;

  document.title = meta.title;
  upsertCanonical(canonicalUrl);
  upsertMeta('name', 'description', meta.description);
  upsertMeta('property', 'og:site_name', 'flightradar247');
  upsertMeta('property', 'og:title', meta.title);
  upsertMeta('property', 'og:description', meta.description);
  upsertMeta('property', 'og:url', canonicalUrl);
  upsertMeta('property', 'og:image', ogImageUrl);
  upsertMeta('name', 'twitter:title', meta.title);
  upsertMeta('name', 'twitter:description', meta.description);
  upsertMeta('name', 'twitter:image', ogImageUrl);
  upsertDynamicJsonLd(meta.jsonLd);
}

export function getRouteSeoForPath(
  pathname: string,
  searchQuery?: string
): RouteSeoMetadata {
  if (pathname.startsWith('/flight/')) {
    const id = pathname.replace('/flight/', '').toUpperCase();
    return {
      title: `Flight ${id} Live Flightradar & Status | flightradar247`,
      description: `Follow live skytracker ADS-B telemetry, altitude profile, route progress, ETA, and airframe photos for flight ${id} on flightradar247.`,
      path: pathname,
      jsonLd: {
        '@context': 'https://schema.org',
        '@type': 'WebPage',
        name: `Flight ${id} Live Telemetry & Route`,
        description: `Real-time flightradar and skytracker progress for ${id}.`,
      },
    };
  }

  if (pathname.startsWith('/aircraft/')) {
    const hex = pathname.replace('/aircraft/', '').toUpperCase();
    return {
      title: `Aircraft ${hex} Airframe Log | flightradar247`,
      description: `Inspect airframe registration, aircraft model, owner details, photos, and recent skytracker ADS-B position history for ${hex}.`,
      path: pathname,
    };
  }

  if (pathname.startsWith('/airport/')) {
    const code = (pathname.replace('/airport/', '') || 'KJFK').toUpperCase();
    return {
      title: `${code} Airport Live Arrivals & Radar | flightradar247`,
      description: `View live approaching and departing ADS-B air traffic within 65 NM of ${code} airport on flightradar247.`,
      path: pathname,
    };
  }

  if (pathname === '/search') {
    const q = searchQuery?.trim();
    return {
      title: q
        ? `Search "${q}" — Live Flightradar | flightradar247`
        : 'Search Live Flights & Airports | flightradar247',
      description:
        'Search live flights by callsign, tail registration, ICAO24 hex, airline, or airport code with flightradar247 skytracker and Skyscanner flight status lookup.',
      path: pathname,
    };
  }

  if (pathname === '/about') {
    return {
      title: 'About flightradar247 — Flightradar & Skytracker',
      description:
        'Learn how flightradar247 delivers free global flightradar, skytracker ADS-B telemetry, satellite radar maps, and Skyscanner route tracking.',
      path: pathname,
    };
  }

  if (pathname === '/data-sources') {
    return {
      title: 'Open Aviation Data Sources | flightradar247',
      description:
        'Explore the open ADS-B, Mode-S, photography, and airport directory datasets powering flightradar247.',
      path: pathname,
    };
  }

  if (pathname === '/privacy') {
    return {
      title: 'Privacy Policy | flightradar247',
      description:
        'Read how flightradar247 handles Google sign-in, Firestore saved flights, and anonymized public radar queries.',
      path: pathname,
    };
  }

  if (pathname === '/terms') {
    return {
      title: 'Terms of Service | flightradar247',
      description:
        'Review flightradar247 informational usage terms and open ADS-B data licensing attributions.',
      path: pathname,
    };
  }

  return {
    title: DEFAULT_TITLE,
    description: DEFAULT_DESCRIPTION,
    path: '/',
  };
}
