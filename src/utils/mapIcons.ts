import type { Map as MapLibreMap } from 'maplibre-gl';

function makeSvgImage(svg: string, size = 48): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image(size, size);
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err);
    };
    img.src = url;
  });
}

// Commercial twinjet silhouette (FR24 iconic gold-yellow with dark crisp outline)
function airlinerSvg(fill: string, stroke: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="48" height="48">
    <path d="M24 3.5 C25.4 3.5 26.3 6.2 26.5 11.2 L26.7 16.5 L42.5 26 L42.5 29.4 L26.7 25 L26.3 36.2 L32.5 40.5 L32.5 43.2 L24 40.8 L15.5 43.2 L15.5 40.5 L21.7 36.2 L21.3 25 L5.5 29.4 L5.5 26 L21.3 16.5 L21.5 11.2 C21.7 6.2 22.6 3.5 24 3.5 Z"
      fill="${fill}" stroke="${stroke}" stroke-width="1.6" stroke-linejoin="round"/>
  </svg>`;
}

// Heavy / Cargo widebody 4-engine silhouette
function heavyJetSvg(fill: string, stroke: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="48" height="48">
    <path d="M24 3 C25.8 3 26.8 6 27 11.5 L27.2 16 L44 26.5 L44 30 L27.2 25.5 L26.8 36.5 L33.8 41 L33.8 44 L24 41.2 L14.2 44 L14.2 41 L21.2 36.5 L20.8 25.5 L4 30 L4 26.5 L20.8 16 L21 11.5 C21.2 6 22.2 3 24 3 Z"
      fill="${fill}" stroke="${stroke}" stroke-width="1.6" stroke-linejoin="round"/>
    <circle cx="15.5" cy="24.2" r="1.5" fill="${stroke}"/>
    <circle cx="32.5" cy="24.2" r="1.5" fill="${stroke}"/>
  </svg>`;
}

// Light aircraft / business jet straighter-wing silhouette
function lightPlaneSvg(fill: string, stroke: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="48" height="48">
    <path d="M24 6.5 L25.8 16.5 L40.5 21.2 L40.5 24.4 L25.8 23 L25.3 35.5 L30.8 39.2 L30.8 41.8 L24 40 L17.2 41.8 L17.2 39.2 L22.7 35.5 L22.2 23 L7.5 24.4 L7.5 21.2 L22.2 16.5 Z"
      fill="${fill}" stroke="${stroke}" stroke-width="1.5" stroke-linejoin="round"/>
  </svg>`;
}

// Helicopter rotorcraft silhouette
function helicopterSvg(fill: string, stroke: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="48" height="48">
    <ellipse cx="24" cy="21" rx="5.2" ry="9" fill="${fill}" stroke="${stroke}" stroke-width="1.6"/>
    <rect x="22.6" y="29" width="2.8" height="12" rx="1" fill="${fill}" stroke="${stroke}" stroke-width="1.2"/>
    <line x1="10" y1="11" x2="38" y2="31" stroke="${fill}" stroke-width="2.5" stroke-linecap="round"/>
    <line x1="38" y1="11" x2="10" y2="31" stroke="${fill}" stroke-width="2.5" stroke-linecap="round"/>
    <line x1="19" y1="40" x2="29" y2="40" stroke="${fill}" stroke-width="2.2" stroke-linecap="round"/>
  </svg>`;
}

// FR24-inspired blue airport radar pin
function airportPinSvg(fill: string, ring: string, core: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="32" height="32">
    <circle cx="16" cy="16" r="10.5" fill="${ring}" fill-opacity="0.22" stroke="${ring}" stroke-width="1.75"/>
    <circle cx="16" cy="16" r="5" fill="${fill}" stroke="#0B1018" stroke-width="1.3"/>
    <circle cx="16" cy="16" r="1.8" fill="${core}"/>
  </svg>`;
}

export async function registerRadarIcons(map: MapLibreMap): Promise<void> {
  const icons: Array<{ name: string; svg: string; size?: number }> = [
    { name: 'plane-commercial', svg: airlinerSvg('#FFCC00', '#181C24') },
    { name: 'plane-cargo', svg: heavyJetSvg('#F59E0B', '#181C24') },
    { name: 'plane-private', svg: lightPlaneSvg('#FFE066', '#181C24') },
    { name: 'plane-helicopter', svg: helicopterSvg('#34D399', '#181C24') },
    { name: 'plane-other', svg: airlinerSvg('#FDE047', '#181C24') },
    { name: 'plane-ground', svg: airlinerSvg('#94A3B8', '#0F172A') },
    { name: 'plane-selected', svg: airlinerSvg('#EF4444', '#FFFFFF') },
    {
      name: 'airport-large',
      svg: airportPinSvg('#2563EB', '#60A5FA', '#FFFFFF'),
      size: 32,
    },
    {
      name: 'airport-medium',
      svg: airportPinSvg('#3B82F6', '#93C5FD', '#E2E8F0'),
      size: 26,
    },
  ];

  await Promise.all(
    icons.map(async ({ name, svg, size }) => {
      if (!map.hasImage(name)) {
        const img = await makeSvgImage(svg, size ?? 48);
        if (!map.hasImage(name)) {
          map.addImage(name, img);
        }
      }
    })
  );
}
