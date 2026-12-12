# flightradar247 — Deployment & Architecture Guide

## Architecture Overview
- **Frontend**: React 19, TypeScript, Tailwind CSS v4, MapLibre GL JS with custom SVG aircraft markers, multi-layer map switcher (`Radar`, `Standard`, `Satellite`, `Terrain`), viewport-scoped fetching, and dynamic route SEO.
- **Backend Collector & API (`server/app.ts` + `api/index.ts` + `server.ts`)**: Express server with rate limiting, Zod payload validation, Upstash Redis snapshot caching (with automatic in-memory fallback), multi-provider ADS-B aggregation (`ADSB.fi` + `ADSB.lol` + `OpenSky Network` + optional `Aviationstack`), aircraft photo & airframe enrichment (`Planespotters.net`, `Airport-Data.com`, `HexDB.io`), and `OurAirports` directory lookup.
- **Database & Auth**: Firebase Authentication (Google Sign-In) + Cloud Firestore (`users/{uid}`, `preferences`, `savedFlights`, `savedSearches`) configured via `firebase-applet-config.json` and secured by `firestore.rules`.

## Deploying to Vercel
1. **Import Repository**: Connect this repository in Vercel (`Framework Preset: Vite`). `vercel.json` is already configured with:
   - `buildCommand`: `npm run build` (`dist/` static SPA + `server.js`)
   - `outputDirectory`: `dist`
   - Serverless API entrypoint: `api/index.ts` (`maxDuration: 30s`) handling `/api/*`, `/robots.txt`, and `/sitemap.xml`, with SPA fallback to `/index.html`.
2. **Environment Variables in Vercel**:
   - **Recommended**: `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` (shares ADS-B snapshots across cold-started Vercel serverless functions).
   - **Recommended**: `APP_URL` set to `https://flightradar247.vercel.app` for canonical URLs and sitemaps.
   - **Optional**: `OPENSKY_CLIENT_ID`, `OPENSKY_CLIENT_SECRET`, and `AVIATIONSTACK_API_KEY`.
3. **Firebase Auth Authorized Domains**:
   - In the Firebase Console (**Authentication → Settings → Authorized domains**), add `flightradar247.vercel.app` (and any custom domains) so Google Sign-In works in production.

## Local & Node Server Build
```bash
npm install
npm run build
npm start
```
