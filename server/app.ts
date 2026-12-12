import 'dotenv/config';
import express from 'express';
import { z } from 'zod';
import { createRateLimiter } from './rateLimit.ts';
import { airportService } from './services/airports.ts';
import { collectorService } from './services/collector.ts';

export const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '256kb' }));

const publicRateLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 120,
  keyPrefix: 'public',
});

const viewportQuerySchema = z.object({
  lamin: z.coerce.number().min(-90).max(90).default(-60),
  lomin: z.coerce.number().min(-180).max(180).default(-180),
  lamax: z.coerce.number().min(-90).max(90).default(75),
  lomax: z.coerce.number().min(-180).max(180).default(180),
  zoom: z.coerce.number().min(0).max(22).default(3),
});

const airportBoundsSchema = z.object({
  lamin: z.coerce.number().min(-90).max(90).default(-60),
  lomin: z.coerce.number().min(-180).max(180).default(-180),
  lamax: z.coerce.number().min(-90).max(90).default(75),
  lomax: z.coerce.number().min(-180).max(180).default(180),
  zoom: z.coerce.number().min(0).max(22).default(3),
});

// Health & provider telemetry endpoint (supports ?probe=1 for live heartbeat check)
app.get('/api/health', publicRateLimiter, async (req, res) => {
  try {
    const shouldProbe = req.query.probe === '1' || req.query.probe === 'true';
    const stats = shouldProbe
      ? await collectorService.runHeartbeatCheck()
      : collectorService.getSystemStatus();
    res.json({
      ok: true,
      checkedAt: new Date().toISOString(),
      stats,
    });
  } catch (err) {
    console.error('Error in GET /api/health:', err);
    res.status(500).json({ ok: false, error: 'Failed to inspect provider health' });
  }
});

// Live aircraft within visible viewport bounds
app.get('/api/aircraft', publicRateLimiter, async (req, res) => {
  const parsed = viewportQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid viewport bounds' });
  }
  try {
    const result = await collectorService.getAircraftForViewport(parsed.data);
    res.json(result);
  } catch (err) {
    console.error('Error in GET /api/aircraft:', err);
    res.status(502).json({
      error: 'Unable to fetch live aircraft telemetry from upstream providers.',
    });
  }
});

// Single aircraft details, observed track, and verified route
app.get('/api/aircraft/:icao24', publicRateLimiter, async (req, res) => {
  const icao24 = String(req.params.icao24 || '').trim().toLowerCase();
  if (!/^[a-f0-9]{4,8}$/.test(icao24)) {
    return res.status(400).json({ error: 'Invalid ICAO24 identifier' });
  }
  try {
    const details = await collectorService.getAircraftDetails(icao24);
    if (!details.aircraft && details.track.length === 0) {
      return res
        .status(404)
        .json({ error: 'Aircraft not currently observed on ADS-B feeds' });
    }
    res.json(details);
  } catch (err) {
    console.error('Error in GET /api/aircraft/:icao24:', err);
    res.status(502).json({ error: 'Failed to retrieve aircraft telemetry.' });
  }
});

// Unified live aircraft & global airport search
app.get('/api/search', publicRateLimiter, async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.slice(0, 80) : '';
  try {
    const results = await collectorService.searchAll(q);
    res.json(results);
  } catch (err) {
    console.error('Error in GET /api/search:', err);
    res.status(500).json({ error: 'Search failed. Please try again.' });
  }
});

// Airports in visible map bounds
app.get('/api/airports', publicRateLimiter, async (req, res) => {
  const parsed = airportBoundsSchema.safeParse(req.query);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid airport viewport bounds' });
  }
  try {
    const { lamin, lomin, lamax, lomax, zoom } = parsed.data;
    const majorOnly = zoom < 6.2;
    const limit = zoom < 5 ? 120 : 250;
    const airports = await airportService.getAirportsInBounds(
      lamin,
      lomin,
      lamax,
      lomax,
      limit,
      majorOnly
    );
    res.json({
      airports,
      totalAvailable: airportService.getCount(),
    });
  } catch (err) {
    console.error('Error in GET /api/airports:', err);
    res.status(500).json({ error: 'Failed to load airport directory.' });
  }
});

// Airport detail + nearby/approaching/departing traffic
app.get('/api/airports/:ident', publicRateLimiter, async (req, res) => {
  const ident = String(req.params.ident || '').trim().toUpperCase();
  if (!/^[A-Z0-9-]{2,10}$/.test(ident)) {
    return res.status(400).json({ error: 'Invalid airport code' });
  }
  try {
    const data = await collectorService.getAirportTraffic(ident);
    if (!data.airport) {
      return res.status(404).json({ error: 'Airport not found in directory' });
    }
    res.json(data);
  } catch (err) {
    console.error('Error in GET /api/airports/:ident:', err);
    res.status(500).json({ error: 'Failed to load airport traffic.' });
  }
});

const MAJOR_SITEMAP_AIRPORTS = [
  'KJFK',
  'KLAX',
  'KORD',
  'KATL',
  'EGLL',
  'LFPG',
  'EHAM',
  'EDDF',
  'OMDB',
  'WSSS',
  'VHHH',
  'RJTT',
  'VIDP',
  'VABB',
  'YSSY',
  'SBGR',
];

export function resolvePublicBaseUrl(req: express.Request): string {
  const configured = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (configured && configured.startsWith('http')) {
    return configured;
  }
  const host = req.get('x-forwarded-host') || req.get('host');
  if (host) {
    const protoHeader = req.headers['x-forwarded-proto'];
    const proto = Array.isArray(protoHeader)
      ? protoHeader[0]
      : protoHeader?.split(',')[0]?.trim() || req.protocol || 'https';
    return `${proto}://${host}`;
  }
  if (process.env.VERCEL_URL) {
    return `https://${process.env.VERCEL_URL}`;
  }
  return 'https://flightradar247.vercel.app';
}

app.get('/robots.txt', (req, res) => {
  const baseUrl = resolvePublicBaseUrl(req);
  res
    .type('text/plain')
    .send(
      `User-agent: *\nAllow: /\nDisallow: /api/\n\nSitemap: ${baseUrl}/sitemap.xml\n`
    );
});

app.get('/sitemap.xml', (req, res) => {
  const baseUrl = resolvePublicBaseUrl(req);
  const today = new Date().toISOString().slice(0, 10);
  const staticPaths = [
    { path: '/', changefreq: 'always', priority: '1.0' },
    { path: '/search', changefreq: 'hourly', priority: '0.8' },
    { path: '/about', changefreq: 'weekly', priority: '0.8' },
    { path: '/data-sources', changefreq: 'weekly', priority: '0.6' },
    { path: '/privacy', changefreq: 'monthly', priority: '0.4' },
    { path: '/terms', changefreq: 'monthly', priority: '0.4' },
    ...MAJOR_SITEMAP_AIRPORTS.map((code) => ({
      path: `/airport/${code}`,
      changefreq: 'hourly',
      priority: '0.7',
    })),
  ];

  const urlsXml = staticPaths
    .map(
      (entry) =>
        `  <url>\n    <loc>${baseUrl}${entry.path}</loc>\n    <lastmod>${today}</lastmod>\n    <changefreq>${entry.changefreq}</changefreq>\n    <priority>${entry.priority}</priority>\n  </url>`
    )
    .join('\n');

  res
    .type('application/xml')
    .send(
      `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urlsXml}\n</urlset>\n`
    );
});
