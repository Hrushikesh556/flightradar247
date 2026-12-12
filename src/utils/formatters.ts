export function formatAltitude(
  altitudeFt: number | null,
  unit: 'ft' | 'm' = 'ft',
  onGround = false
): string {
  if (onGround) return 'GND';
  if (altitudeFt === null || !Number.isFinite(altitudeFt)) return '—';
  if (unit === 'm') {
    const meters = Math.round(altitudeFt * 0.3048);
    return `${meters.toLocaleString()} m`;
  }
  return `${Math.round(altitudeFt).toLocaleString()} ft`;
}

export function formatSpeed(
  speedKts: number | null,
  unit: 'kts' | 'kmh' | 'mph' = 'kts'
): string {
  if (speedKts === null || !Number.isFinite(speedKts)) return '—';
  if (unit === 'kmh') {
    return `${Math.round(speedKts * 1.852)} km/h`;
  }
  if (unit === 'mph') {
    return `${Math.round(speedKts * 1.15078)} mph`;
  }
  return `${Math.round(speedKts)} kt`;
}

export function formatVerticalRate(fpm: number | null): string {
  if (fpm === null || !Number.isFinite(fpm)) return '—';
  const sign = fpm > 0 ? '+' : '';
  return `${sign}${Math.round(fpm).toLocaleString()} fpm`;
}

export function formatHeading(deg: number | null): string {
  if (deg === null || !Number.isFinite(deg)) return '—';
  const normalized = ((Math.round(deg) % 360) + 360) % 360;
  return `${String(normalized).padStart(3, '0')}°`;
}

export function formatCoord(val: number, isLat: boolean): string {
  const hemi = isLat ? (val >= 0 ? 'N' : 'S') : val >= 0 ? 'E' : 'W';
  return `${Math.abs(val).toFixed(4)}° ${hemi}`;
}

export function formatRelativeTime(iso: string | null): string {
  if (!iso) return '—';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '—';
  const sec = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (sec < 5) return 'Just now';
  if (sec < 60) return `${sec}s ago`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  return `${hr}h ago`;
}

export function formatDurationMinutes(minutes: number | null): string {
  if (minutes === null || !Number.isFinite(minutes) || minutes < 0) return '—';
  const hrs = Math.floor(minutes / 60);
  const mins = Math.round(minutes % 60);
  if (hrs === 0) return `${mins}m`;
  return `${hrs}h ${String(mins).padStart(2, '0')}m`;
}

export function formatUtcClock(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return `${d.toISOString().slice(11, 16)} UTC`;
}

export function formatLocalClock(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function categoryLabel(cat: string): string {
  switch (cat) {
    case 'commercial':
      return 'Commercial';
    case 'cargo':
      return 'Cargo';
    case 'private':
      return 'Private / GA';
    case 'helicopter':
      return 'Helicopter';
    default:
      return 'Unclassified';
  }
}
