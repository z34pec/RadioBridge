import type { StationConfig, StreamStatus } from '../types.ts';

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(2)} MB`;
  const gb = mb / 1024;
  return `${gb.toFixed(2)} GB`;
}

export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '00:00';
  const totalSec = Math.floor(ms / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (h > 0) return `${h}:${pad(m)}:${pad(s)}`;
  return `${pad(m)}:${pad(s)}`;
}

export function formatCountdown(targetMs: number, nowMs: number): string {
  const remaining = Math.max(0, targetMs - nowMs);
  return formatDuration(remaining);
}

export function formatClock(timestamp: number): string {
  try {
    return new Date(timestamp).toLocaleTimeString('mk-MK', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
  } catch {
    return '--:--:--';
  }
}

export function formatRelativeTime(timestamp: number | null, nowMs: number): string {
  if (!timestamp) return 'Никогаш';
  const diffSec = Math.max(0, Math.floor((nowMs - timestamp) / 1000));
  if (diffSec < 10) return 'Пред малку';
  if (diffSec < 60) return `Пред ${diffSec} сек`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `Пред ${diffMin} мин`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `Пред ${diffHr} ч`;
  const diffDay = Math.floor(diffHr / 24);
  return `Пред ${diffDay} д`;
}

export function getStatusLabel(status: StreamStatus, activeListeners: number): string {
  switch (status) {
    case 'streaming':
      return activeListeners > 0
        ? `Се емитува (${activeListeners})`
        : 'Активен (во мирување)';
    case 'starting':
      return 'Се вклучува';
    case 'reconnecting':
      return 'Се реповезува';
    case 'stopping':
      return 'Се гаси';
    case 'error':
      return 'Грешка';
    case 'idle':
    default:
      return 'Мирува';
  }
}

export function getStatusTextColor(status: StreamStatus): string {
  switch (status) {
    case 'streaming':
      return 'text-[#047857]';
    case 'starting':
    case 'reconnecting':
      return 'text-[#B45309]';
    case 'error':
      return 'text-[#B91C1C]';
    case 'stopping':
    case 'idle':
    default:
      return 'text-[#475569]';
  }
}

export function buildBaseOrigin(publicBaseUrl: string): string {
  const trimmed = publicBaseUrl.trim().replace(/\/+$/, '');
  if (trimmed) return trimmed;
  if (typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin;
  }
  return 'http://localhost:8123';
}

export function buildStreamUrl(station: Pick<StationConfig, 'slug'>, publicBaseUrl: string): string {
  return `${buildBaseOrigin(publicBaseUrl)}/stream/${encodeURIComponent(station.slug)}.mp3`;
}

export function buildShortStreamUrl(shortCode: string, publicBaseUrl: string): string {
  return `${buildBaseOrigin(publicBaseUrl)}/s/${encodeURIComponent(shortCode)}`;
}

export function buildShortMp3Url(shortCode: string, publicBaseUrl: string): string {
  return `${buildBaseOrigin(publicBaseUrl)}/${encodeURIComponent(shortCode)}.mp3`;
}

export function extractHostname(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

export function safeDownloadText(filename: string, content: string, mime = 'text/plain;charset=utf-8'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
