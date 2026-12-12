import React from 'react';

export function SiteFooter({ onNavigate }: { onNavigate: (path: string) => void }) {
  return (
    <footer className="border-t border-slate-800/80 bg-[#070A0F] px-6 py-6 text-xs text-slate-400">
      <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-4">
        <span>flightradar247 · Live Flightradar &amp; Skytracker</span>
        <div className="flex flex-wrap items-center gap-5">
          <button
            type="button"
            onClick={() => onNavigate('/data-sources')}
            className="hover:text-slate-200"
          >
            Data Sources
          </button>
          <button
            type="button"
            onClick={() => onNavigate('/about')}
            className="hover:text-slate-200"
          >
            About
          </button>
          <button
            type="button"
            onClick={() => onNavigate('/privacy')}
            className="hover:text-slate-200"
          >
            Privacy Policy
          </button>
          <button
            type="button"
            onClick={() => onNavigate('/terms')}
            className="hover:text-slate-200"
          >
            Terms of Service
          </button>
        </div>
      </div>
    </footer>
  );
}


export function AboutPage({ onNavigate }: { onNavigate: (path: string) => void }) {
  return (
    <div className="min-h-[calc(100vh-3.5rem)] flex flex-col justify-between bg-[#070A0F]">
      <main className="max-w-4xl mx-auto px-4 py-10 space-y-8">
        <header className="space-y-2">
          <h1 className="text-3xl font-display font-bold text-slate-100">
            About flightradar247 — Live Flightradar &amp; Skytracker
          </h1>
          <p className="text-slate-300 leading-relaxed">
            flightradar247 is an open-data live flightradar and skytracker
            monitoring platform built for transparent global air traffic
            awareness. Every aircraft marker, altitude, speed, squawk code,
            airframe photo, and observed track reflects real-time ADS-B and
            Mode-S transponder telemetry with zero synthetic traffic.
          </p>
        </header>

        <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <article className="p-5 rounded-xl bg-[#0B1018] border border-slate-800 space-y-2">
            <h2 className="text-base font-display font-semibold text-slate-100">
              Global Flightradar &amp; Skytracker Coverage
            </h2>
            <p className="text-sm text-slate-400 leading-relaxed">
              Multi-provider sweeps across ADSB.lol, ADSB.fi, and OpenSky
              deliver live global aircraft positions, Mode-S avionics (IAS,
              TAS, Mach, selected altitude, QNH, aloft winds), and Planespotters
              photography across Radar, Standard, Satellite, and Terrain map
              layers without paywalled telemetry.
            </p>
          </article>
          <article className="p-5 rounded-xl bg-[#0B1018] border border-slate-800 space-y-2">
            <h2 className="text-base font-display font-semibold text-slate-100">
              Live Companion to Skyscanner Route Planning
            </h2>
            <p className="text-sm text-slate-400 leading-relaxed">
              After comparing fares or itineraries on booking engines like
              Skyscanner, look up any flight callsign, tail registration, or
              airport board in flightradar247 to inspect real-time route
              progress, ETE/ETA arrivals, and approaching traffic from
              OurAirports.
            </p>
          </article>
        </section>

        <section className="p-6 rounded-xl bg-[#0B1018] border border-slate-800 space-y-4">
          <h2 className="text-lg font-display font-semibold text-slate-100">
            Frequently Asked Questions
          </h2>
          <div className="space-y-4 text-sm">
            <div>
              <h3 className="font-semibold text-slate-200">
                How does flightradar247 compare to a traditional flightradar or skytracker?
              </h3>
              <p className="text-slate-400 mt-1 leading-relaxed">
                flightradar247 aggregates open-license ADS-B networks,
                great-circle ETA calculations, and public airport boards in one
                lightweight web radar with free Google account syncing via Cloud
                Firestore.
              </p>
            </div>
            <div>
              <h3 className="font-semibold text-slate-200">
                Can I check live flight status after searching routes on Skyscanner?
              </h3>
              <p className="text-slate-400 mt-1 leading-relaxed">
                Yes. Enter a flight callsign, registration, ICAO24 hex code, or
                airport IATA/ICAO identifier in the top search bar to inspect
                live position, observed altitude track, and estimated arrival.
              </p>
            </div>
          </div>
        </section>
      </main>
      <SiteFooter onNavigate={onNavigate} />
    </div>
  );
}

export function DataSourcesPage({
  onNavigate,
}: {
  onNavigate: (path: string) => void;
}) {
  const sources = [
    {
      name: 'ADSB.lol & ADSB.fi Open Data',
      license: 'Open Database License (ODbL v1.0)',
      summary:
        'Community-operated ADS-B & Mode-S aircraft transponder positions, altitudes, velocities, and avionics telemetry.',
    },
    {
      name: 'OpenSky Network',
      license: 'Non-Commercial Research & Personal Use License',
      summary:
        'Global crowd-sourced air traffic state vectors supplementing open ADS-B receiver coverage.',
    },
    {
      name: 'OurAirports Global Directory',
      license: 'Public Domain (CC0)',
      summary:
        'Worldwide airport coordinates, IATA/ICAO identifiers, field elevations, and regional classifications.',
    },
    {
      name: 'Planespotters.net & HexDB.io',
      license: 'Photographer / Community Attribution',
      summary:
        'Airframe photography and Mode-S hex registration & route metadata for individual aircraft.',
    },
  ];

  return (
    <div className="min-h-[calc(100vh-3.5rem)] flex flex-col justify-between bg-[#070A0F]">
      <main className="max-w-5xl mx-auto w-full px-4 py-10 space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-3xl font-display font-bold text-slate-100">
              Data Sources &amp; Provider Licensing
            </h1>
            <p className="text-sm text-slate-400 mt-1">
              Open aviation datasets and licensing attributions powering flightradar247.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="h-9 px-3.5 rounded-lg bg-[#141922] hover:bg-slate-800 border border-slate-700 text-xs font-medium text-slate-200 transition-colors"
          >
            Back to Live Radar
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {sources.map((src) => (
            <div
              key={src.name}
              className="p-5 rounded-xl bg-[#0B1018] border border-slate-800 space-y-2"
            >
              <h2 className="text-base font-display font-semibold text-slate-100">
                {src.name}
              </h2>
              <p className="text-xs font-mono text-sky-400">{src.license}</p>
              <p className="text-sm text-slate-400 leading-relaxed">
                {src.summary}
              </p>
            </div>
          ))}
        </div>
      </main>
      <SiteFooter onNavigate={onNavigate} />
    </div>
  );
}

export function PrivacyPage({
  onNavigate,
}: {
  onNavigate: (path: string) => void;
}) {
  return (
    <div className="min-h-[calc(100vh-3.5rem)] flex flex-col justify-between bg-[#070A0F]">
      <main className="max-w-3xl mx-auto px-4 py-10 space-y-4">
        <h1 className="text-3xl font-display font-bold text-slate-100">
          Privacy Policy
        </h1>
        <p className="text-sm text-slate-300 leading-relaxed">
          flightradar247 only collects account identifiers (Firebase UID and
          email address) when you choose to sign in with Google to persist saved
          flights, saved searches, and display preferences.
        </p>
        <p className="text-sm text-slate-300 leading-relaxed">
          Account authentication is handled via Firebase Authentication and
          scoped to your authenticated user document through Cloud Firestore
          security rules. Public radar viewport queries are anonymized and
          cached without storing individual viewer location histories.
        </p>
      </main>
      <SiteFooter onNavigate={onNavigate} />
    </div>
  );
}

export function TermsPage({ onNavigate }: { onNavigate: (path: string) => void }) {
  return (
    <div className="min-h-[calc(100vh-3.5rem)] flex flex-col justify-between bg-[#070A0F]">
      <main className="max-w-3xl mx-auto px-4 py-10 space-y-4">
        <h1 className="text-3xl font-display font-bold text-slate-100">
          Terms of Service
        </h1>
        <p className="text-sm text-slate-300 leading-relaxed">
          flightradar247 is provided strictly for informational, educational, and
          aviation enthusiast purposes. It must not be used for air navigation,
          flight planning, collision avoidance, or safety-of-life operations.
        </p>
        <p className="text-sm text-slate-300 leading-relaxed">
          Live ADS-B feeds from ADSB.lol (ODbL v1.0) and OpenSky Network
          (non-commercial research and personal use terms) remain subject to
          their respective upstream licenses and rate limits.
        </p>
      </main>
      <SiteFooter onNavigate={onNavigate} />
    </div>
  );
}
