export type StreamStatus =
  | 'idle'
  | 'starting'
  | 'streaming'
  | 'reconnecting'
  | 'stopping'
  | 'error';

export type AllowedBitrate = 64 | 96 | 128 | 192 | 256 | 320;
export type AllowedSampleRate = 22050 | 44100 | 48000;
export type AllowedChannels = 1 | 2;

export interface StationConfig {
  id: string;
  slug: string;
  shortCode?: string;
  name: string;
  sourceUrl: string;
  genre: string;
  bitrate: AllowedBitrate;
  sampleRate: AllowedSampleRate;
  channels: AllowedChannels;
  enabled: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface ListenerInfo {
  id: string;
  stationId: string;
  stationName: string;
  ip: string;
  userAgent: string;
  deviceLabel: string;
  connectedAt: number;
  bytesSent: number;
}

export interface StationRuntime {
  status: StreamStatus;
  pid: number | null;
  activeListeners: number;
  listeners: ListenerInfo[];
  startedAt: number | null;
  lastAccessedAt: number | null;
  lastDataAt: number | null;
  idleShutdownAt: number | null;
  reconnectCount: number;
  bytesTranscoded: number;
  currentKbps: number;
  lastError: string | null;
}

export interface StationView extends StationConfig {
  runtime: StationRuntime;
}

export interface AppSettings {
  publicBaseUrl: string;
  inactivityTimeoutMinutes: number;
  immediateStopOnDisconnect: boolean;
  autoReconnect: boolean;
  reconnectMaxDelaySec: number;
  defaultBitrate: AllowedBitrate;
  defaultSampleRate: AllowedSampleRate;
  defaultChannels: AllowedChannels;
}

export type LogLevel = 'info' | 'warn' | 'error' | 'success';

export interface RelayEvent {
  id: string;
  timestamp: number;
  level: LogLevel;
  stationId: string | null;
  stationName: string | null;
  message: string;
}

export interface ServerInfo {
  ffmpegAvailable: boolean;
  ffmpegVersion: string;
  port: number;
  uptimeSeconds: number;
  memoryRssMb: number;
  allowPrivateStreams: boolean;
  activeProcesses: number;
  totalListeners: number;
  serverTime: number;
}

export interface RelaySnapshot {
  stations: StationView[];
  settings: AppSettings;
  events: RelayEvent[];
  server: ServerInfo;
}

export interface DockerFilesResponse {
  dockerCompose: string;
  dockerfile: string;
  envExample: string;
}
