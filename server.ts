import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import net from 'node:net';
import { spawn, execFileSync } from 'node:child_process';
import type { ChildProcessByStdio } from 'node:child_process';
import type { Readable } from 'node:stream';
import dotenv from 'dotenv';
import type {
  AllowedBitrate,
  AllowedChannels,
  AllowedSampleRate,
  AppSettings,
  ListenerInfo,
  LogLevel,
  RelayEvent,
  RelaySnapshot,
  StationConfig,
  StationRuntime,
  StationView,
  StreamStatus,
} from './src/types.ts';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(process.cwd(), 'data'));
const ALLOW_PRIVATE_STREAMS = String(process.env.ALLOW_PRIVATE_STREAMS || 'false').toLowerCase() === 'true';
const ENV_PUBLIC_BASE_URL = (process.env.PUBLIC_BASE_URL || '').trim().replace(/\/+$/, '');
const ENV_INACTIVITY_MINUTES = Math.min(
  240,
  Math.max(1, Number(process.env.INACTIVITY_TIMEOUT_MINUTES || 30) || 30)
);

const STATIONS_FILE = path.resolve(DATA_DIR, 'stations.json');
const SETTINGS_FILE = path.resolve(DATA_DIR, 'settings.json');

const ALLOWED_BITRATES: ReadonlyArray<AllowedBitrate> = [64, 96, 128, 192, 256, 320];
const ALLOWED_SAMPLE_RATES: ReadonlyArray<AllowedSampleRate> = [22050, 44100, 48000];
const ALLOWED_CHANNELS: ReadonlyArray<AllowedChannels> = [1, 2];

const MAX_EVENTS = 150;
const STALL_TIMEOUT_MS = 22_000;
const MAX_BACKOFF_FAILURES_NO_LISTENERS = 3;

const DEFAULT_SETTINGS: AppSettings = {
  publicBaseUrl: ENV_PUBLIC_BASE_URL,
  inactivityTimeoutMinutes: ENV_INACTIVITY_MINUTES,
  immediateStopOnDisconnect: false,
  autoReconnect: true,
  reconnectMaxDelaySec: 10,
  defaultBitrate: 128,
  defaultSampleRate: 44100,
  defaultChannels: 2,
};

const SEED_STATIONS: Array<Omit<StationConfig, 'id' | 'createdAt' | 'updatedAt'>> = [
  {
    slug: 'fip-radio-france',
    shortCode: '1',
    name: 'FIP (Radio France)',
    sourceUrl: 'https://stream.radiofrance.fr/fip/fip.m3u8?id=radiofrance',
    genre: 'Еклектично · Џез',
    bitrate: 128,
    sampleRate: 44100,
    channels: 2,
    enabled: true,
  },
  {
    slug: 'somafm-groove-salad',
    shortCode: '2',
    name: 'SomaFM Groove Salad',
    sourceUrl: 'https://hls.somafm.com/hls/groovesalad/320k/program.m3u8',
    genre: 'Амбиент · Даунтемпо',
    bitrate: 192,
    sampleRate: 44100,
    channels: 2,
    enabled: true,
  },
  {
    slug: 'fip-jazz',
    shortCode: '3',
    name: 'FIP Jazz',
    sourceUrl: 'https://stream.radiofrance.fr/fipjazz/fipjazz_hifi.m3u8',
    genre: 'Џез',
    bitrate: 128,
    sampleRate: 44100,
    channels: 2,
    enabled: true,
  },
  {
    slug: 'fip-rock',
    shortCode: '4',
    name: 'FIP Rock',
    sourceUrl: 'https://stream.radiofrance.fr/fiprock/fiprock_hifi.m3u8',
    genre: 'Рок',
    bitrate: 128,
    sampleRate: 44100,
    channels: 2,
    enabled: true,
  },
];

// --- Safe filesystem helpers ---

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function assertInsideDataDir(targetPath: string): string {
  const resolved = path.resolve(targetPath);
  const base = DATA_DIR.endsWith(path.sep) ? DATA_DIR : DATA_DIR + path.sep;
  if (!resolved.startsWith(base)) {
    throw new Error('Невалидна патека до датотека.');
  }
  return resolved;
}

function atomicWriteJson(filePath: string, data: unknown): void {
  ensureDataDir();
  const safePath = assertInsideDataDir(filePath);
  const tmpPath = `${safePath}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, safePath);
}

function readJsonOrFallback<T>(filePath: string, fallback: T): T {
  try {
    const safePath = assertInsideDataDir(filePath);
    if (!fs.existsSync(safePath)) {
      return fallback;
    }
    const raw = fs.readFileSync(safePath, 'utf8');
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

// --- Validation helpers ---

function slugify(input: string): string {
  const cyrillicMap: Record<string, string> = {
    а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', ѓ: 'gj', е: 'e', ж: 'zh', з: 'z',
    ѕ: 'dz', и: 'i', ј: 'j', к: 'k', л: 'l', љ: 'lj', м: 'm', н: 'n', њ: 'nj',
    о: 'o', п: 'p', р: 'r', с: 's', т: 't', ќ: 'kj', у: 'u', ф: 'f', х: 'h',
    ц: 'c', ч: 'ch', џ: 'dj', ш: 'sh',
  };
  const lower = input.toLowerCase();
  let transliterated = '';
  for (const ch of lower) {
    transliterated += cyrillicMap[ch] ?? ch;
  }
  const clean = transliterated
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return clean || `stanica-${crypto.randomBytes(3).toString('hex')}`;
}

function isPrivateOrBlockedHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!h) return true;
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local')) {
    return true;
  }
  const ipVersion = net.isIP(h);
  if (ipVersion === 4) {
    const parts = h.split('.').map((p) => Number(p));
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
  } else if (ipVersion === 6) {
    if (
      h === '::1' ||
      h === '::' ||
      h.startsWith('fe80:') ||
      h.startsWith('fc') ||
      h.startsWith('fd') ||
      h.startsWith('::ffff:127.') ||
      h.startsWith('::ffff:10.') ||
      h.startsWith('::ffff:192.168.') ||
      h.startsWith('::ffff:169.254.')
    ) {
      return true;
    }
  }
  return false;
}

function validateStreamUrl(rawUrl: string): { ok: true; url: string } | { ok: false; error: string } {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed || trimmed.length > 2048) {
    return { ok: false, error: 'Внесете валидна URL адреса за стримот.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'URL адресата не е во исправен формат.' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: 'Дозволени се само http:// и https:// линкови.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Линковите со вградено корисничко име/лозинка не се поддржани.' };
  }
  if (!ALLOW_PRIVATE_STREAMS && isPrivateOrBlockedHost(parsed.hostname)) {
    return {
      ok: false,
      error:
        'Локалните и приватните мрежни адреси се блокирани. Ако користите локален LAN стрим, поставете ALLOW_PRIVATE_STREAMS=true во docker-compose.yml.',
    };
  }
  return { ok: true, url: parsed.toString() };
}

function validateBaseUrl(rawUrl: string): { ok: true; url: string } | { ok: false; error: string } {
  const trimmed = String(rawUrl || '').trim().replace(/\/+$/, '');
  if (!trimmed) return { ok: true, url: '' };
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { ok: false, error: 'Основната адреса мора да започнува со http:// или https://.' };
    }
    return { ok: true, url: parsed.origin + parsed.pathname.replace(/\/+$/, '') };
  } catch {
    return { ok: false, error: 'Основната адреса не е валидна (пример: http://192.168.1.50:8123).' };
  }
}

function detectDeviceLabel(userAgent: string): string {
  const ua = userAgent.toLowerCase();
  if (ua.includes('revo') || ua.includes('frontier') || ua.includes('fsapi')) return 'REVO+ / Frontier Silicon';
  if (ua.includes('vlc')) return 'VLC Плеер';
  if (ua.includes('kodi') || ua.includes('xbmc')) return 'Kodi';
  if (ua.includes('mpv')) return 'mpv';
  if (ua.includes('foobar')) return 'foobar2000';
  if (ua.includes('winamp') || ua.includes('mpeg')) return 'Класичен MP3 Плеер';
  if (ua.includes('applecoremedia') || ua.includes('itunes') || ua.includes('airplay')) return 'Apple Audio';
  if (ua.includes('chrome') || ua.includes('firefox') || ua.includes('safari') || ua.includes('edg/')) {
    return 'Веб Прелистувач';
  }
  if (ua.includes('curl') || ua.includes('wget')) return 'CLI / Тест Алатка';
  if (!ua.trim()) return 'Интернет Радио Уред';
  return userAgent.slice(0, 32);
}

function extractClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  let ip = '';
  if (typeof forwarded === 'string' && forwarded.trim()) {
    ip = forwarded.split(',')[0].trim();
  } else {
    ip = req.socket.remoteAddress || 'непозната';
  }
  return ip.replace(/^::ffff:/, '');
}

function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function sanitizeIcyHeader(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim().slice(0, 120);
}

// --- Probe ffmpeg ---

function probeFfmpeg(): { available: boolean; version: string } {
  try {
    const out = execFileSync('ffmpeg', ['-version'], { encoding: 'utf8', timeout: 4000 });
    const firstLine = (out.split('\n')[0] || 'ffmpeg').trim();
    const match = firstLine.match(/ffmpeg version\s+([^\s]+)/i);
    return { available: true, version: match ? match[1] : firstLine };
  } catch {
    return { available: false, version: 'Не е инсталиран' };
  }
}

const FFMPEG_INFO = probeFfmpeg();

// --- State & persistence ---

function loadInitialSettings(): AppSettings {
  const saved = readJsonOrFallback<Partial<AppSettings>>(SETTINGS_FILE, {});
  return {
    publicBaseUrl: typeof saved.publicBaseUrl === 'string' ? saved.publicBaseUrl : DEFAULT_SETTINGS.publicBaseUrl,
    inactivityTimeoutMinutes:
      typeof saved.inactivityTimeoutMinutes === 'number' &&
      saved.inactivityTimeoutMinutes >= 1 &&
      saved.inactivityTimeoutMinutes <= 240
        ? Math.round(saved.inactivityTimeoutMinutes)
        : DEFAULT_SETTINGS.inactivityTimeoutMinutes,
    immediateStopOnDisconnect:
      typeof saved.immediateStopOnDisconnect === 'boolean'
        ? saved.immediateStopOnDisconnect
        : DEFAULT_SETTINGS.immediateStopOnDisconnect,
    autoReconnect:
      typeof saved.autoReconnect === 'boolean' ? saved.autoReconnect : DEFAULT_SETTINGS.autoReconnect,
    reconnectMaxDelaySec:
      typeof saved.reconnectMaxDelaySec === 'number' &&
      saved.reconnectMaxDelaySec >= 2 &&
      saved.reconnectMaxDelaySec <= 60
        ? Math.round(saved.reconnectMaxDelaySec)
        : DEFAULT_SETTINGS.reconnectMaxDelaySec,
    defaultBitrate: ALLOWED_BITRATES.includes(saved.defaultBitrate as AllowedBitrate)
      ? (saved.defaultBitrate as AllowedBitrate)
      : DEFAULT_SETTINGS.defaultBitrate,
    defaultSampleRate: ALLOWED_SAMPLE_RATES.includes(saved.defaultSampleRate as AllowedSampleRate)
      ? (saved.defaultSampleRate as AllowedSampleRate)
      : DEFAULT_SETTINGS.defaultSampleRate,
    defaultChannels: ALLOWED_CHANNELS.includes(saved.defaultChannels as AllowedChannels)
      ? (saved.defaultChannels as AllowedChannels)
      : DEFAULT_SETTINGS.defaultChannels,
  };
}

function loadInitialStations(): StationConfig[] {
  ensureDataDir();
  if (!fs.existsSync(STATIONS_FILE)) {
    const now = Date.now();
    const seeded: StationConfig[] = SEED_STATIONS.map((s, idx) => ({
      ...s,
      id: crypto.randomUUID(),
      createdAt: now + idx,
      updatedAt: now + idx,
    }));
    atomicWriteJson(STATIONS_FILE, seeded);
    return seeded;
  }
  const parsed = readJsonOrFallback<unknown>(STATIONS_FILE, []);
  if (!Array.isArray(parsed)) return [];
  return parsed.filter(
    (s): s is StationConfig =>
      Boolean(s) &&
      typeof s === 'object' &&
      typeof (s as StationConfig).id === 'string' &&
      typeof (s as StationConfig).slug === 'string' &&
      typeof (s as StationConfig).name === 'string' &&
      typeof (s as StationConfig).sourceUrl === 'string'
  );
}

let settings: AppSettings = loadInitialSettings();
let stations: StationConfig[] = loadInitialStations();
const events: RelayEvent[] = [];

// --- Runtime stream manager ---

interface ActiveListener {
  info: ListenerInfo;
  res: Response;
  closed: boolean;
}

interface StreamSession {
  stationId: string;
  status: StreamStatus;
  proc: ChildProcessByStdio<null, Readable, Readable> | null;
  listeners: Map<string, ActiveListener>;
  startedAt: number | null;
  lastAccessedAt: number | null;
  lastDataAt: number | null;
  idleShutdownAt: number | null;
  reconnectCount: number;
  consecutiveFailures: number;
  bytesTranscoded: number;
  bytesInWindow: number;
  windowStartedAt: number;
  currentKbps: number;
  lastError: string | null;
  manualStop: boolean;
  reconnectTimer: NodeJS.Timeout | null;
  killTimer: NodeJS.Timeout | null;
  stderrTail: string;
}

const sessions = new Map<string, StreamSession>();
const sseClients = new Set<Response>();
let broadcastScheduled = false;
let lastBroadcastAt = 0;

function getOrCreateSession(stationId: string): StreamSession {
  let session = sessions.get(stationId);
  if (!session) {
    session = {
      stationId,
      status: 'idle',
      proc: null,
      listeners: new Map(),
      startedAt: null,
      lastAccessedAt: null,
      lastDataAt: null,
      idleShutdownAt: null,
      reconnectCount: 0,
      consecutiveFailures: 0,
      bytesTranscoded: 0,
      bytesInWindow: 0,
      windowStartedAt: Date.now(),
      currentKbps: 0,
      lastError: null,
      manualStop: false,
      reconnectTimer: null,
      killTimer: null,
      stderrTail: '',
    };
    sessions.set(stationId, session);
  }
  return session;
}

function addEvent(
  level: LogLevel,
  message: string,
  station?: Pick<StationConfig, 'id' | 'name'> | null
): void {
  const evt: RelayEvent = {
    id: crypto.randomUUID(),
    timestamp: Date.now(),
    level,
    stationId: station?.id ?? null,
    stationName: station?.name ?? null,
    message,
  };
  events.unshift(evt);
  if (events.length > MAX_EVENTS) {
    events.length = MAX_EVENTS;
  }
  scheduleBroadcast(true);
}

function buildStationView(station: StationConfig): StationView {
  const s = sessions.get(station.id);
  const listenersList: ListenerInfo[] = s ? Array.from(s.listeners.values()).map((l) => ({ ...l.info })) : [];
  const runtime: StationRuntime = {
    status: s ? s.status : 'idle',
    pid: s?.proc?.pid ?? null,
    activeListeners: listenersList.length,
    listeners: listenersList,
    startedAt: s?.startedAt ?? null,
    lastAccessedAt: s?.lastAccessedAt ?? null,
    lastDataAt: s?.lastDataAt ?? null,
    idleShutdownAt: s?.idleShutdownAt ?? null,
    reconnectCount: s?.reconnectCount ?? 0,
    bytesTranscoded: s?.bytesTranscoded ?? 0,
    currentKbps: s?.currentKbps ?? 0,
    lastError: s?.lastError ?? null,
  };
  return { ...station, runtime };
}

function buildSnapshot(): RelaySnapshot {
  const views = stations.map(buildStationView);
  let activeProcesses = 0;
  let totalListeners = 0;
  for (const v of views) {
    if (
      v.runtime.status === 'starting' ||
      v.runtime.status === 'streaming' ||
      v.runtime.status === 'reconnecting'
    ) {
      activeProcesses += 1;
    }
    totalListeners += v.runtime.activeListeners;
  }
  const mem = process.memoryUsage();
  return {
    stations: views,
    settings,
    events: events.slice(0, 80),
    server: {
      ffmpegAvailable: FFMPEG_INFO.available,
      ffmpegVersion: FFMPEG_INFO.version,
      port: PORT,
      uptimeSeconds: Math.floor(process.uptime()),
      memoryRssMb: Math.round((mem.rss / (1024 * 1024)) * 10) / 10,
      allowPrivateStreams: ALLOW_PRIVATE_STREAMS,
      activeProcesses,
      totalListeners,
      serverTime: Date.now(),
    },
  };
}

function sendSseSnapshot(res: Response, snapshot: RelaySnapshot): void {
  try {
    res.write(`event: snapshot\ndata: ${JSON.stringify(snapshot)}\n\n`);
  } catch {
    sseClients.delete(res);
  }
}

function flushBroadcast(): void {
  broadcastScheduled = false;
  lastBroadcastAt = Date.now();
  if (sseClients.size === 0) return;
  const snapshot = buildSnapshot();
  for (const client of sseClients) {
    sendSseSnapshot(client, snapshot);
  }
}

function scheduleBroadcast(immediate = false): void {
  if (sseClients.size === 0) return;
  const now = Date.now();
  if (immediate || now - lastBroadcastAt >= 450) {
    if (broadcastScheduled) return;
    broadcastScheduled = true;
    setImmediate(flushBroadcast);
    return;
  }
  if (broadcastScheduled) return;
  broadcastScheduled = true;
  setTimeout(flushBroadcast, 450);
}

function clearTimers(session: StreamSession): void {
  if (session.reconnectTimer) {
    clearTimeout(session.reconnectTimer);
    session.reconnectTimer = null;
  }
  if (session.killTimer) {
    clearTimeout(session.killTimer);
    session.killTimer = null;
  }
}

function terminateChild(session: StreamSession): void {
  const child = session.proc;
  session.proc = null;
  if (!child || child.killed) return;
  try {
    child.kill('SIGTERM');
  } catch {
    // ignore already exited
  }
  session.killTimer = setTimeout(() => {
    try {
      if (!child.killed) {
        child.kill('SIGKILL');
      }
    } catch {
      // ignore
    }
    session.killTimer = null;
  }, 3000);
}

function closeAllListeners(session: StreamSession): void {
  for (const listener of session.listeners.values()) {
    listener.closed = true;
    try {
      if (!listener.res.writableEnded) {
        listener.res.end();
      }
    } catch {
      // ignore
    }
  }
  session.listeners.clear();
}

function stopStationStream(stationId: string, reason: string, disconnectListeners = false): void {
  const station = stations.find((s) => s.id === stationId);
  const session = sessions.get(stationId);
  if (!session) return;

  const wasActive =
    session.proc !== null ||
    session.reconnectTimer !== null ||
    session.status === 'streaming' ||
    session.status === 'starting' ||
    session.status === 'reconnecting';

  session.manualStop = true;
  clearTimers(session);
  session.idleShutdownAt = null;
  session.currentKbps = 0;
  session.bytesInWindow = 0;
  session.consecutiveFailures = 0;

  if (disconnectListeners) {
    closeAllListeners(session);
  }

  if (session.proc) {
    session.status = 'stopping';
    terminateChild(session);
  }

  session.status = 'idle';
  session.startedAt = null;
  session.lastDataAt = null;

  if (wasActive && station) {
    addEvent('info', reason, station);
  }
  scheduleBroadcast(true);
}

function buildFfmpegArgs(station: StationConfig): string[] {
  const args: string[] = [
    '-hide_banner',
    '-loglevel',
    'warning',
    '-nostdin',
    '-fflags',
    '+discardcorrupt+genpts+nobuffer',
    '-flags',
    'low_delay',
    '-rw_timeout',
    '15000000',
    '-user_agent',
    'Mozilla/5.0 (compatible; RadioBridge/1.0)',
  ];

  // HTTP / HLS auto-reconnect options supported across ffmpeg 4.x–7.x
  args.push(
    '-reconnect',
    '1',
    '-reconnect_streamed',
    '1',
    '-reconnect_delay_max',
    '5'
  );

  // Add reconnect_on_network_error for ffmpeg 4.3+
  args.push('-reconnect_on_network_error', '1');

  args.push(
    '-i',
    station.sourceUrl,
    '-vn',
    '-sn',
    '-dn',
    '-c:a',
    'libmp3lame',
    '-b:a',
    `${station.bitrate}k`,
    '-ar',
    String(station.sampleRate),
    '-ac',
    String(station.channels),
    '-reservoir',
    '0',
    '-write_xing',
    '0',
    '-id3v2_version',
    '0',
    '-content_type',
    'audio/mpeg',
    '-f',
    'mp3',
    'pipe:1'
  );
  return args;
}

function scheduleReconnect(station: StationConfig, session: StreamSession, cause: string): void {
  if (session.manualStop) return;
  if (!settings.autoReconnect) {
    session.status = 'error';
    session.lastError = cause;
    addEvent('error', `Прекин: ${cause}. Автоматското реповезување е исклучено.`, station);
    scheduleBroadcast(true);
    return;
  }

  // Avoid infinite hammering if zero listeners AND repeated failures already happened
  if (session.listeners.size === 0 && session.consecutiveFailures >= MAX_BACKOFF_FAILURES_NO_LISTENERS) {
    session.status = 'error';
    session.lastError = cause;
    session.idleShutdownAt = null;
    addEvent(
      'warn',
      `Процесот е запрен по ${session.consecutiveFailures} неуспешни обиди без активни слушатели.`,
      station
    );
    scheduleBroadcast(true);
    return;
  }

  session.consecutiveFailures += 1;
  session.reconnectCount += 1;
  const delaySec = Math.min(
    settings.reconnectMaxDelaySec,
    Math.max(1, Math.pow(2, Math.min(session.consecutiveFailures - 1, 4)))
  );

  session.status = 'reconnecting';
  session.currentKbps = 0;
  session.lastError = cause;
  addEvent(
    'warn',
    `${cause} — автоматско реповезување #${session.reconnectCount} за ${delaySec} сек...`,
    station
  );
  scheduleBroadcast(true);

  clearTimers(session);
  session.reconnectTimer = setTimeout(() => {
    session.reconnectTimer = null;
    if (session.manualStop) return;
    const latestStation = stations.find((s) => s.id === station.id);
    if (!latestStation || !latestStation.enabled) return;
    startFfmpegProcess(latestStation, session, true);
  }, delaySec * 1000);
}

function startFfmpegProcess(station: StationConfig, session: StreamSession, isReconnect = false): void {
  if (!FFMPEG_INFO.available) {
    session.status = 'error';
    session.lastError = 'ffmpeg не е инсталиран на серверот.';
    addEvent('error', 'Не може да се стартува конверзија: ffmpeg недостасува.', station);
    scheduleBroadcast(true);
    return;
  }

  const check = validateStreamUrl(station.sourceUrl);
  if (!check.ok) {
    session.status = 'error';
    session.lastError = check.error;
    addEvent('error', check.error, station);
    scheduleBroadcast(true);
    return;
  }

  clearTimers(session);
  session.manualStop = false;
  session.stderrTail = '';
  session.status = isReconnect ? 'reconnecting' : 'starting';
  session.lastDataAt = Date.now();
  session.windowStartedAt = Date.now();
  session.bytesInWindow = 0;
  if (!isReconnect) {
    session.startedAt = Date.now();
    session.lastError = null;
  }

  const args = buildFfmpegArgs(station);
  let child: ChildProcessByStdio<null, Readable, Readable>;
  try {
    child = spawn('ffmpeg', args, {
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Неуспешно стартување на ffmpeg.';
    session.status = 'error';
    session.lastError = msg;
    addEvent('error', msg, station);
    scheduleBroadcast(true);
    return;
  }

  session.proc = child;
  addEvent(
    'info',
    isReconnect
      ? `Повторно поврзување на изворот (${station.bitrate} kbps MP3)...`
      : `Стартувана конверзија M3U8 → MP3 (${station.bitrate} kbps, ${station.sampleRate / 1000} kHz).`,
    station
  );
  scheduleBroadcast(true);

  let gotFirstChunk = false;

  child.stdout.on('data', (chunk: Buffer) => {
    if (session.proc !== child) return;
    const now = Date.now();
    session.lastDataAt = now;
    session.bytesTranscoded += chunk.length;
    session.bytesInWindow += chunk.length;

    if (!gotFirstChunk) {
      gotFirstChunk = true;
      session.consecutiveFailures = 0;
      session.status = 'streaming';
      session.lastError = null;
      addEvent(
        'success',
        isReconnect
          ? 'Стримот е успешно обновен без прекин кон плеерите.'
          : 'Емитувањето во MP3 е активно.',
        station
      );
      scheduleBroadcast(true);
    }

    for (const [lid, listener] of session.listeners.entries()) {
      if (listener.closed || listener.res.writableEnded || listener.res.destroyed) {
        session.listeners.delete(lid);
        continue;
      }
      try {
        // Avoid unbounded buffering for stalled slow clients
        if (listener.res.writableLength < 512 * 1024) {
          listener.res.write(chunk);
          listener.info.bytesSent += chunk.length;
        }
      } catch {
        listener.closed = true;
        session.listeners.delete(lid);
      }
    }
  });

  child.stderr.on('data', (data: Buffer) => {
    if (session.proc !== child) return;
    const text = data.toString('utf8').trim();
    if (!text) return;
    session.stderrTail = (session.stderrTail + '\n' + text).slice(-600);
  });

  child.on('error', (err) => {
    if (session.proc !== child) return;
    session.proc = null;
    if (session.manualStop) return;
    scheduleReconnect(station, session, `Грешка во ffmpeg: ${err.message}`);
  });

  child.on('close', (code, signal) => {
    if (session.proc !== child) return;
    session.proc = null;
    if (session.manualStop) return;

    const latestStation = stations.find((s) => s.id === station.id);
    if (!latestStation || !latestStation.enabled) {
      session.status = 'idle';
      scheduleBroadcast(true);
      return;
    }

    const lastLine = session.stderrTail
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .slice(-1)[0];

    const reason = lastLine
      ? `Изворот се прекина (${lastLine.slice(0, 120)})`
      : `ffmpeg процесот заврши (код: ${code ?? signal ?? 'непознат'})`;

    // Reconnect if listeners are still attached OR still inside inactivity grace period
    const withinGrace =
      session.idleShutdownAt !== null && session.idleShutdownAt > Date.now();
    if (session.listeners.size > 0 || withinGrace) {
      scheduleReconnect(latestStation, session, reason);
    } else {
      session.status = 'idle';
      session.startedAt = null;
      session.lastDataAt = null;
      scheduleBroadcast(true);
    }
  });
}

function attachListener(station: StationConfig, req: Request, res: Response): void {
  const session = getOrCreateSession(station.id);
  const now = Date.now();
  const listenerId = crypto.randomUUID();
  const ip = extractClientIp(req);
  const userAgent = String(req.headers['user-agent'] || '').slice(0, 180);
  const deviceLabel = detectDeviceLabel(userAgent);

  // Headers tailored for REVO+, Frontier Silicon, VLC and legacy MP3 hardware players
  res.status(200);
  res.setHeader('Content-Type', 'audio/mpeg');
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.setHeader('Accept-Ranges', 'none');
  res.setHeader('Connection', 'close');
  res.setHeader('X-Accel-Buffering', 'no');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('icy-name', sanitizeIcyHeader(station.name));
  res.setHeader('icy-genre', sanitizeIcyHeader(station.genre || 'Internet Radio'));
  res.setHeader('icy-br', String(station.bitrate));
  res.setHeader('icy-sr', String(station.sampleRate));
  res.flushHeaders();

  const listener: ActiveListener = {
    info: {
      id: listenerId,
      stationId: station.id,
      stationName: station.name,
      ip,
      userAgent,
      deviceLabel,
      connectedAt: now,
      bytesSent: 0,
    },
    res,
    closed: false,
  };

  session.listeners.set(listenerId, listener);
  session.lastAccessedAt = now;
  session.idleShutdownAt = null; // Cancel idle countdown immediately!
  session.manualStop = false;

  addEvent('info', `Поврзан слушател: ${deviceLabel} (${ip}).`, station);

  // Start ffmpeg on demand if not already running
  if (!session.proc && !session.reconnectTimer) {
    startFfmpegProcess(station, session, false);
  }

  scheduleBroadcast(true);

  const onDisconnect = () => {
    if (listener.closed) return;
    listener.closed = true;
    const existed = session.listeners.delete(listenerId);
    if (!existed) return;

    addEvent('info', `Исклучен слушател: ${deviceLabel} (${ip}).`, station);

    if (session.listeners.size === 0) {
      if (settings.immediateStopOnDisconnect) {
        stopStationStream(
          station.id,
          'Нема активни слушатели — конверзијата е запрена веднаш за заштеда на ресурси.',
          false
        );
      } else {
        const timeoutMs = settings.inactivityTimeoutMinutes * 60 * 1000;
        session.idleShutdownAt = Date.now() + timeoutMs;
        addEvent(
          'info',
          `Нема активни слушатели — автоматско гасење на процесот по ${settings.inactivityTimeoutMinutes} мин неактивност.`,
          station
        );
      }
    }
    scheduleBroadcast(true);
  };

  req.on('close', onDisconnect);
  req.on('error', onDisconnect);
  res.on('close', onDisconnect);
  res.on('error', onDisconnect);
}

// --- 1-second supervisor tick: bitrate calc, stall watchdog & 30-min inactivity shutdown ---

const supervisorInterval = setInterval(() => {
  const now = Date.now();
  let dirty = false;

  for (const station of stations) {
    const session = sessions.get(station.id);
    if (!session) continue;

    // 1. Prune closed listeners defensively
    for (const [lid, listener] of session.listeners.entries()) {
      if (listener.closed || listener.res.writableEnded || listener.res.destroyed) {
        session.listeners.delete(lid);
        dirty = true;
      }
    }

    // 2. Real-time bitrate window (kbps)
    const elapsedSec = (now - session.windowStartedAt) / 1000;
    if (elapsedSec >= 1) {
      const nextKbps =
        session.status === 'streaming'
          ? Math.round(((session.bytesInWindow * 8) / 1000 / elapsedSec) * 10) / 10
          : 0;
      if (nextKbps !== session.currentKbps) {
        session.currentKbps = nextKbps;
        dirty = true;
      }
      session.bytesInWindow = 0;
      session.windowStartedAt = now;
    }

    // 3. Automatic shutdown after inactivity timeout
    if (
      session.listeners.size === 0 &&
      session.idleShutdownAt !== null &&
      now >= session.idleShutdownAt
    ) {
      stopStationStream(
        station.id,
        `Автоматско гасење по ${settings.inactivityTimeoutMinutes} мин неактивност (заштеда на ресурси).`,
        false
      );
      dirty = true;
      continue;
    }

    // 4. Keep SSE countdown timers fresh while active or waiting for idle shutdown
    if (
      session.status === 'streaming' ||
      session.status === 'starting' ||
      session.status === 'reconnecting' ||
      session.idleShutdownAt !== null
    ) {
      dirty = true;
    }

    // 5. Stall watchdog (if ffmpeg hangs without outputting data for > 22s)
    if (
      session.proc &&
      (session.status === 'streaming' || session.status === 'starting') &&
      session.lastDataAt !== null &&
      now - session.lastDataAt > STALL_TIMEOUT_MS
    ) {
      const oldProc = session.proc;
      session.proc = null;
      try {
        oldProc.kill('SIGKILL');
      } catch {
        // ignore
      }
      if (session.listeners.size > 0 || (session.idleShutdownAt && session.idleShutdownAt > now)) {
        scheduleReconnect(station, session, 'Стримот замрзна (нема податоци повеќе од 20 сек)');
      } else {
        session.status = 'idle';
      }
      dirty = true;
    }
  }

  if (dirty && sseClients.size > 0) {
    scheduleBroadcast(true);
  }
}, 1000);

supervisorInterval.unref?.();

function resolveBaseUrl(req: Request): string {
  if (settings.publicBaseUrl) {
    return settings.publicBaseUrl.replace(/\/+$/, '');
  }
  const protoHeader = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  const proto = protoHeader || req.protocol || 'http';
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || `localhost:${PORT}`)
    .split(',')[0]
    .trim();
  return `${proto}://${host}`;
}

const RESERVED_SHORT_CODES = new Set([
  'api',
  'stream',
  'assets',
  'src',
  'index',
  'playlist',
  'stations',
  's',
]);

function normalizeShortCode(raw: string): { ok: true; code: string } | { ok: false; error: string } {
  const cleaned = String(raw || '').trim().toLowerCase();
  if (!cleaned) return { ok: true, code: '' };
  if (!/^[a-z0-9]{1,8}$/.test(cleaned)) {
    return {
      ok: false,
      error: 'Краткиот код смее да содржи само мали латинични букви и бројки (1–8 знаци).',
    };
  }
  if (RESERVED_SHORT_CODES.has(cleaned)) {
    return { ok: false, error: 'Тој краток код е резервиран од системот. Одберете друг.' };
  }
  return { ok: true, code: cleaned };
}

function generateNextShortCode(): string {
  const used = new Set(
    stations.map((s) => (s.shortCode || '').toLowerCase()).filter(Boolean)
  );
  let n = 1;
  while (used.has(String(n)) || RESERVED_SHORT_CODES.has(String(n))) {
    n += 1;
  }
  return String(n);
}

function findStationBySlugOrId(key: string): StationConfig | undefined {
  const clean = key.replace(/\.mp3$/i, '').trim().toLowerCase();
  return stations.find((s) => s.slug.toLowerCase() === clean || s.id.toLowerCase() === clean);
}

function findStationByShortCode(key: string): StationConfig | undefined {
  const clean = key.replace(/\.mp3$/i, '').trim().toLowerCase();
  if (!clean || !/^[a-z0-9]{1,8}$/.test(clean)) return undefined;
  return stations.find((s) => s.shortCode && s.shortCode.toLowerCase() === clean);
}

function sendHeadProbe(station: StationConfig, res: Response): void {
  if (!station.enabled) {
    res.status(404).end();
    return;
  }
  res.status(200);
  res.setHeader('Content-Type', 'audio/mpeg');
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  res.setHeader('Accept-Ranges', 'none');
  res.setHeader('icy-name', sanitizeIcyHeader(station.name));
  res.setHeader('icy-br', String(station.bitrate));
  res.end();
}

function formatPlaylistStreamUrl(station: StationConfig, baseUrl: string, useShort: boolean): string {
  if (useShort && station.shortCode) {
    return `${baseUrl}/s/${encodeURIComponent(station.shortCode)}`;
  }
  return `${baseUrl}/stream/${encodeURIComponent(station.slug)}.mp3`;
}

// --- Express App ---

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '100kb' }));

// Health endpoint for Docker Compose / OMV 8
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    ffmpeg: FFMPEG_INFO.available,
    uptimeSeconds: Math.floor(process.uptime()),
  });
});

// Full snapshot
app.get('/api/state', (_req: Request, res: Response) => {
  res.json(buildSnapshot());
});

// Real-time Server-Sent Events stream
app.get('/api/events', (req: Request, res: Response) => {
  res.status(200);
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();

  sseClients.add(res);
  sendSseSnapshot(res, buildSnapshot());

  const keepAlive = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {
      clearInterval(keepAlive);
      sseClients.delete(res);
    }
  }, 20_000);

  req.on('close', () => {
    clearInterval(keepAlive);
    sseClients.delete(res);
  });
});

// Add station
app.post('/api/stations', (req: Request, res: Response) => {
  const body = req.body as Record<string, unknown>;
  const name = String(body.name || '').trim().slice(0, 80);
  if (!name) {
    res.status(400).json({ error: 'Внесете име на станицата.' });
    return;
  }

  const urlCheck = validateStreamUrl(String(body.sourceUrl || ''));
  if (!urlCheck.ok) {
    res.status(400).json({ error: urlCheck.error });
    return;
  }

  const bitrate = ALLOWED_BITRATES.includes(Number(body.bitrate) as AllowedBitrate)
    ? (Number(body.bitrate) as AllowedBitrate)
    : settings.defaultBitrate;
  const sampleRate = ALLOWED_SAMPLE_RATES.includes(Number(body.sampleRate) as AllowedSampleRate)
    ? (Number(body.sampleRate) as AllowedSampleRate)
    : settings.defaultSampleRate;
  const channels = ALLOWED_CHANNELS.includes(Number(body.channels) as AllowedChannels)
    ? (Number(body.channels) as AllowedChannels)
    : settings.defaultChannels;

  const requestedSlug = typeof body.slug === 'string' && body.slug.trim() ? body.slug : name;
  const baseSlug = slugify(requestedSlug);
  let slug = baseSlug;
  let suffix = 2;
  while (stations.some((s) => s.slug === slug)) {
    slug = `${baseSlug}-${suffix}`;
    suffix += 1;
  }

  let shortCode: string | undefined;
  if (typeof body.shortCode === 'string' && body.shortCode.trim()) {
    const scCheck = normalizeShortCode(body.shortCode);
    if (!scCheck.ok) {
      res.status(400).json({ error: scCheck.error });
      return;
    }
    if (scCheck.code) {
      if (stations.some((s) => (s.shortCode || '').toLowerCase() === scCheck.code)) {
        res.status(409).json({ error: `Краткиот код „${scCheck.code}“ веќе се користи.` });
        return;
      }
      shortCode = scCheck.code;
    }
  } else if (body.generateShortCode === true) {
    shortCode = generateNextShortCode();
  }

  const now = Date.now();
  const station: StationConfig = {
    id: crypto.randomUUID(),
    slug,
    ...(shortCode ? { shortCode } : {}),
    name,
    sourceUrl: urlCheck.url,
    genre: String(body.genre || '').trim().slice(0, 60) || 'Интернет Радио',
    bitrate,
    sampleRate,
    channels,
    enabled: body.enabled !== false,
    createdAt: now,
    updatedAt: now,
  };

  stations = [...stations, station];
  atomicWriteJson(STATIONS_FILE, stations);
  addEvent('info', `Додадена е нова станица: ${station.name}.`, station);
  scheduleBroadcast(true);
  res.status(201).json(buildStationView(station));
});

// Update station
app.put('/api/stations/:id', (req: Request, res: Response) => {
  const id = String(req.params.id);
  const idx = stations.findIndex((s) => s.id === id);
  if (idx === -1) {
    res.status(404).json({ error: 'Станицата не е пронајдена.' });
    return;
  }
  const existing = stations[idx];
  const body = req.body as Record<string, unknown>;

  const name =
    body.name !== undefined ? String(body.name).trim().slice(0, 80) : existing.name;
  if (!name) {
    res.status(400).json({ error: 'Името на станицата не смее да биде празно.' });
    return;
  }

  let sourceUrl = existing.sourceUrl;
  if (body.sourceUrl !== undefined) {
    const urlCheck = validateStreamUrl(String(body.sourceUrl));
    if (!urlCheck.ok) {
      res.status(400).json({ error: urlCheck.error });
      return;
    }
    sourceUrl = urlCheck.url;
  }

  let slug = existing.slug;
  if (typeof body.slug === 'string' && body.slug.trim()) {
    const baseSlug = slugify(body.slug);
    let candidate = baseSlug;
    let suffix = 2;
    while (stations.some((s) => s.id !== existing.id && s.slug === candidate)) {
      candidate = `${baseSlug}-${suffix}`;
      suffix += 1;
    }
    slug = candidate;
  }

  const bitrate =
    body.bitrate !== undefined && ALLOWED_BITRATES.includes(Number(body.bitrate) as AllowedBitrate)
      ? (Number(body.bitrate) as AllowedBitrate)
      : existing.bitrate;
  const sampleRate =
    body.sampleRate !== undefined &&
    ALLOWED_SAMPLE_RATES.includes(Number(body.sampleRate) as AllowedSampleRate)
      ? (Number(body.sampleRate) as AllowedSampleRate)
      : existing.sampleRate;
  const channels =
    body.channels !== undefined && ALLOWED_CHANNELS.includes(Number(body.channels) as AllowedChannels)
      ? (Number(body.channels) as AllowedChannels)
      : existing.channels;
  const genre =
    body.genre !== undefined ? String(body.genre).trim().slice(0, 60) || 'Интернет Радио' : existing.genre;
  const enabled = body.enabled !== undefined ? Boolean(body.enabled) : existing.enabled;

  let shortCode = existing.shortCode;
  if (body.shortCode !== undefined) {
    if (body.shortCode === null || String(body.shortCode).trim() === '') {
      shortCode = undefined;
    } else {
      const scCheck = normalizeShortCode(String(body.shortCode));
      if (!scCheck.ok) {
        res.status(400).json({ error: scCheck.error });
        return;
      }
      if (
        scCheck.code &&
        stations.some(
          (s) => s.id !== existing.id && (s.shortCode || '').toLowerCase() === scCheck.code
        )
      ) {
        res.status(409).json({ error: `Краткиот код „${scCheck.code}“ веќе се користи.` });
        return;
      }
      shortCode = scCheck.code || undefined;
    }
  }

  const updated: StationConfig = {
    ...existing,
    slug,
    shortCode,
    name,
    sourceUrl,
    genre,
    bitrate,
    sampleRate,
    channels,
    enabled,
    updatedAt: Date.now(),
  };
  if (!shortCode) {
    delete updated.shortCode;
  }

  stations[idx] = updated;
  atomicWriteJson(STATIONS_FILE, stations);

  const audioChanged =
    updated.sourceUrl !== existing.sourceUrl ||
    updated.bitrate !== existing.bitrate ||
    updated.sampleRate !== existing.sampleRate ||
    updated.channels !== existing.channels;

  const session = sessions.get(existing.id);
  if (!updated.enabled) {
    stopStationStream(existing.id, 'Станицата е оневозможена.', true);
  } else if (audioChanged && session && (session.proc || session.reconnectTimer)) {
    // Restart ffmpeg seamlessly while keeping listeners connected
    terminateChild(session);
    startFfmpegProcess(updated, session, true);
    addEvent('info', 'Параметрите се изменети — ffmpeg се рестартира без прекин.', updated);
  }

  scheduleBroadcast(true);
  res.json(buildStationView(updated));
});

// Create, set, or remove a short link code for a station in one click
app.post('/api/stations/:id/short-link', (req: Request, res: Response) => {
  const id = String(req.params.id);
  const idx = stations.findIndex((s) => s.id === id);
  if (idx === -1) {
    res.status(404).json({ error: 'Станицата не е пронајдена.' });
    return;
  }
  const existing = stations[idx];
  const body = (req.body || {}) as Record<string, unknown>;

  let nextCode: string | undefined;
  if (body.clear === true || body.shortCode === null) {
    nextCode = undefined;
  } else if (typeof body.shortCode === 'string' && body.shortCode.trim()) {
    const check = normalizeShortCode(body.shortCode);
    if (!check.ok) {
      res.status(400).json({ error: check.error });
      return;
    }
    if (
      stations.some(
        (s) => s.id !== existing.id && (s.shortCode || '').toLowerCase() === check.code
      )
    ) {
      res.status(409).json({ error: `Краткиот код „${check.code}“ веќе се користи.` });
      return;
    }
    nextCode = check.code;
  } else {
    nextCode = existing.shortCode || generateNextShortCode();
  }

  const updated: StationConfig = {
    ...existing,
    ...(nextCode ? { shortCode: nextCode } : {}),
    updatedAt: Date.now(),
  };
  if (!nextCode) {
    delete updated.shortCode;
  }
  stations[idx] = updated;
  atomicWriteJson(STATIONS_FILE, stations);
  addEvent(
    'info',
    nextCode
      ? `Креиран е краток линк: /s/${nextCode} (и /${nextCode}.mp3).`
      : 'Краткиот линк е отстранет.',
    updated
  );
  scheduleBroadcast(true);
  res.json(buildStationView(updated));
});

// Delete station
app.delete('/api/stations/:id', (req: Request, res: Response) => {
  const id = String(req.params.id);
  const existing = stations.find((s) => s.id === id);
  if (!existing) {
    res.status(404).json({ error: 'Станицата не е пронајдена.' });
    return;
  }
  stopStationStream(id, 'Станицата е избришана.', true);
  sessions.delete(id);
  stations = stations.filter((s) => s.id !== id);
  atomicWriteJson(STATIONS_FILE, stations);
  scheduleBroadcast(true);
  res.json({ ok: true });
});

// Force stop a single station's ffmpeg process
app.post('/api/stations/:id/stop', (req: Request, res: Response) => {
  const id = String(req.params.id);
  const existing = stations.find((s) => s.id === id);
  if (!existing) {
    res.status(404).json({ error: 'Станицата не е пронајдена.' });
    return;
  }
  stopStationStream(id, 'Процесот е рачно запрен од корисникот.', true);
  res.json({ ok: true });
});

// Force restart / reconnect a station's ffmpeg process without dropping listeners
app.post('/api/stations/:id/reconnect', (req: Request, res: Response) => {
  const id = String(req.params.id);
  const existing = stations.find((s) => s.id === id);
  if (!existing) {
    res.status(404).json({ error: 'Станицата не е пронајдена.' });
    return;
  }
  const session = getOrCreateSession(existing.id);
  if (session.listeners.size === 0 && !session.proc) {
    res.status(400).json({ error: 'Нема активни слушатели за реповезување.' });
    return;
  }
  terminateChild(session);
  session.reconnectCount += 1;
  startFfmpegProcess(existing, session, true);
  res.json({ ok: true });
});

// Stop all running ffmpeg processes
app.post('/api/actions/stop-all', (_req: Request, res: Response) => {
  for (const s of stations) {
    stopStationStream(s.id, 'Сите процеси се рачно запрени.', true);
  }
  res.json({ ok: true });
});

// Clear event log
app.post('/api/events/clear', (_req: Request, res: Response) => {
  events.length = 0;
  scheduleBroadcast(true);
  res.json({ ok: true });
});

// Update settings
app.put('/api/settings', (req: Request, res: Response) => {
  const body = req.body as Record<string, unknown>;
  if (body.publicBaseUrl !== undefined) {
    const check = validateBaseUrl(String(body.publicBaseUrl));
    if (!check.ok) {
      res.status(400).json({ error: check.error });
      return;
    }
    settings = { ...settings, publicBaseUrl: check.url };
  }
  if (body.inactivityTimeoutMinutes !== undefined) {
    const val = Math.round(Number(body.inactivityTimeoutMinutes));
    if (!Number.isFinite(val) || val < 1 || val > 240) {
      res.status(400).json({ error: 'Тајмерот за неактивност мора да биде помеѓу 1 и 240 минути.' });
      return;
    }
    settings = { ...settings, inactivityTimeoutMinutes: val };
  }
  if (body.immediateStopOnDisconnect !== undefined) {
    settings = { ...settings, immediateStopOnDisconnect: Boolean(body.immediateStopOnDisconnect) };
  }
  if (body.autoReconnect !== undefined) {
    settings = { ...settings, autoReconnect: Boolean(body.autoReconnect) };
  }
  if (body.reconnectMaxDelaySec !== undefined) {
    const val = Math.round(Number(body.reconnectMaxDelaySec));
    if (Number.isFinite(val) && val >= 2 && val <= 60) {
      settings = { ...settings, reconnectMaxDelaySec: val };
    }
  }
  if (ALLOWED_BITRATES.includes(Number(body.defaultBitrate) as AllowedBitrate)) {
    settings = { ...settings, defaultBitrate: Number(body.defaultBitrate) as AllowedBitrate };
  }
  if (ALLOWED_SAMPLE_RATES.includes(Number(body.defaultSampleRate) as AllowedSampleRate)) {
    settings = { ...settings, defaultSampleRate: Number(body.defaultSampleRate) as AllowedSampleRate };
  }
  if (ALLOWED_CHANNELS.includes(Number(body.defaultChannels) as AllowedChannels)) {
    settings = { ...settings, defaultChannels: Number(body.defaultChannels) as AllowedChannels };
  }

  atomicWriteJson(SETTINGS_FILE, settings);
  addEvent('info', 'Поставките се зачувани.');
  scheduleBroadcast(true);
  res.json(settings);
});

// Serve actual Docker Compose & Dockerfile contents for the OMV 8 guide tab
app.get('/api/docker-files', (_req: Request, res: Response) => {
  const safeRead = (filename: string): string => {
    try {
      const target = path.resolve(process.cwd(), filename);
      if (path.dirname(target) !== path.resolve(process.cwd())) return '';
      if (fs.existsSync(target)) {
        return fs.readFileSync(target, 'utf8');
      }
      return '';
    } catch {
      return '';
    }
  };
  res.json({
    dockerCompose: safeRead('docker-compose.yml'),
    dockerfile: safeRead('Dockerfile'),
    envExample: safeRead('.env.example'),
  });
});

// HEAD probe handler for REVO+ / Frontier Silicon radios (does NOT spawn ffmpeg!)
app.head('/stream/:slug', (req: Request, res: Response) => {
  const station = findStationBySlugOrId(String(req.params.slug));
  if (!station) {
    res.status(404).end();
    return;
  }
  sendHeadProbe(station, res);
});

// Live M3U8 -> MP3 streaming endpoint
app.get('/stream/:slug', (req: Request, res: Response) => {
  const station = findStationBySlugOrId(String(req.params.slug));
  if (!station) {
    res.status(404).json({ error: 'Станицата не е пронајдена.' });
    return;
  }
  if (!station.enabled) {
    res.status(503).json({ error: 'Станицата е привремено оневозможена.' });
    return;
  }
  attachListener(station, req, res);
});

// Ultra-short direct MP3 streaming routes (no redirects, compatible with legacy REVO+ hardware!)
app.head('/s/:code', (req: Request, res: Response) => {
  const station = findStationByShortCode(String(req.params.code));
  if (!station) {
    res.status(404).end();
    return;
  }
  sendHeadProbe(station, res);
});

app.get('/s/:code', (req: Request, res: Response) => {
  const station = findStationByShortCode(String(req.params.code));
  if (!station) {
    res.status(404).json({ error: 'Краткиот линк не е пронајден.' });
    return;
  }
  if (!station.enabled) {
    res.status(503).json({ error: 'Станицата е привремено оневозможена.' });
    return;
  }
  attachListener(station, req, res);
});

app.head('/:code.mp3', (req: Request, res: Response, next: NextFunction) => {
  const station = findStationByShortCode(String(req.params.code));
  if (!station) {
    next();
    return;
  }
  sendHeadProbe(station, res);
});

app.get('/:code.mp3', (req: Request, res: Response, next: NextFunction) => {
  const station = findStationByShortCode(String(req.params.code));
  if (!station) {
    next();
    return;
  }
  if (!station.enabled) {
    res.status(503).json({ error: 'Станицата е привремено оневозможена.' });
    return;
  }
  attachListener(station, req, res);
});

// Playlist exports for REVO+, VLC, Kodi & legacy internet radio players
app.get(['/playlist.m3u', '/playlist.m3u8'], (req: Request, res: Response) => {
  const baseUrl = resolveBaseUrl(req);
  const useShort = req.query.short === '1' || req.query.short === 'true';
  const lines = ['#EXTM3U'];
  for (const s of stations) {
    if (!s.enabled) continue;
    lines.push(`#EXTINF:-1,${s.name}`);
    lines.push(formatPlaylistStreamUrl(s, baseUrl, useShort));
  }
  res.setHeader('Content-Type', 'audio/x-mpegurl; charset=utf-8');
  res.setHeader('Content-Disposition', 'inline; filename="radiobridge.m3u"');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.send(lines.join('\n') + '\n');
});

app.get('/playlist.pls', (req: Request, res: Response) => {
  const baseUrl = resolveBaseUrl(req);
  const useShort = req.query.short === '1' || req.query.short === 'true';
  const enabledStations = stations.filter((s) => s.enabled);
  const lines = ['[playlist]'];
  enabledStations.forEach((s, i) => {
    const n = i + 1;
    lines.push(`File${n}=${formatPlaylistStreamUrl(s, baseUrl, useShort)}`);
    lines.push(`Title${n}=${s.name}`);
    lines.push(`Length${n}=-1`);
  });
  lines.push(`NumberOfEntries=${enabledStations.length}`);
  lines.push('Version=2');
  res.setHeader('Content-Type', 'audio/x-scpls; charset=utf-8');
  res.setHeader('Content-Disposition', 'inline; filename="radiobridge.pls"');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.send(lines.join('\n') + '\n');
});

app.get('/stations.opml', (req: Request, res: Response) => {
  const baseUrl = resolveBaseUrl(req);
  const useShort = req.query.short === '1' || req.query.short === 'true';
  const items = stations
    .filter((s) => s.enabled)
    .map(
      (s) =>
        `      <outline type="audio" text="${escapeXml(s.name)}" URL="${escapeXml(
          formatPlaylistStreamUrl(s, baseUrl, useShort)
        )}" bitrate="${s.bitrate}" />`
    )
    .join('\n');
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<opml version="2.0">
  <head>
    <title>RadioBridge MP3 Станици</title>
  </head>
  <body>
    <outline text="RadioBridge MP3 (REVO+)">
${items}
    </outline>
  </body>
</opml>
`;
  res.setHeader('Content-Type', 'text/x-opml; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="radiobridge.opml"');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.send(xml);
});

// JSON error guard for unknown API routes
app.use('/api', (_req: Request, res: Response) => {
  res.status(404).json({ error: 'API рутата не постои.' });
});

// --- Frontend serving (Vite middleware in dev, static dist in production) ---

async function mountFrontend(server: http.Server): Promise<void> {
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server },
        watch: null,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }
}

// Express error handler
app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  if (!res.headersSent) {
    res.status(500).json({ error: err.message || 'Внатрешна грешка на серверот.' });
  }
});

// --- Startup & graceful shutdown ---

async function start(): Promise<void> {
  const server = http.createServer(app);
  await mountFrontend(server);
  server.listen(PORT, HOST, () => {
    addEvent(
      'info',
      `RadioBridge е подготвен на порта ${PORT} (ffmpeg: ${FFMPEG_INFO.available ? FFMPEG_INFO.version : 'недостасува'}).`
    );
    console.log(`RadioBridge server listening on http://${HOST}:${PORT}`);
  });

  const shutdown = () => {
    clearInterval(supervisorInterval);
    for (const s of stations) {
      stopStationStream(s.id, 'Серверот се гаси.', true);
    }
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 4000).unref();
  };

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

start().catch((err) => {
  console.error('Failed to start RadioBridge server:', err);
  process.exit(1);
});
