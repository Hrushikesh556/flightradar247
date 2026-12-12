import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { app, resolvePublicBaseUrl } from './server/app.ts';
import { airportService } from './server/services/airports.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  const publicDir = path.resolve(__dirname, 'public');
  if (fs.existsSync(publicDir)) {
    app.use(express.static(publicDir));
  }

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    const distIndexPath = path.join(distDir, 'index.html');
    const baseHtml = fs.existsSync(distIndexPath)
      ? fs.readFileSync(distIndexPath, 'utf-8')
      : '';
    app.use(express.static(distDir, { index: false }));
    app.get('*', (req, res) => {
      if (!baseHtml) {
        return res.sendFile(distIndexPath);
      }
      const baseUrl = resolvePublicBaseUrl(req);
      const cleanPath = req.path === '/' ? '/' : req.path.replace(/\/+$/, '');
      const canonical = `${baseUrl}${cleanPath}`;
      const ogImage = `${baseUrl}/og-cover.jpg`;
      const html = baseHtml
        .replace(
          /<link rel="canonical" href="[^"]*" \/>/,
          `<link rel="canonical" href="${canonical}" />`
        )
        .replace(
          /<meta property="og:url" content="[^"]*" \/>/,
          `<meta property="og:url" content="${canonical}" />`
        )
        .replace(
          /<meta property="og:image" content="[^"]*" \/>/,
          `<meta property="og:image" content="${ogImage}" />`
        )
        .replace(
          /<meta name="twitter:image" content="[^"]*" \/>/,
          `<meta name="twitter:image" content="${ogImage}" />`
        );
      res.type('text/html').send(html);
    });
  }

  const port = Number(process.env.PORT || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`flightradar247 server listening on http://0.0.0.0:${port}`);
    // Load OurAirports global directory asynchronously without blocking startup
    airportService.ensureLoaded().catch((err) => {
      console.warn('Initial airport directory load deferred:', err);
    });
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
