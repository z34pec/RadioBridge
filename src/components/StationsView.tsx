import { useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  Edit2,
  Link2,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Search,
  Square,
  Trash2,
} from 'lucide-react';
import type { AppSettings, ServerInfo, StationView } from '../types.ts';
import {
  buildShortStreamUrl,
  buildStreamUrl,
  extractHostname,
  formatBytes,
  formatCountdown,
  formatDuration,
  formatRelativeTime,
  getStatusLabel,
  getStatusTextColor,
} from '../utils/format.ts';

type FilterKey = 'all' | 'active' | 'idle' | 'reconnecting';

interface StationsViewProps {
  stations: StationView[];
  settings: AppSettings;
  server: ServerInfo | null;
  nowMs: number;
  playingStationId: string | null;
  loading: boolean;
  onTogglePlay: (station: StationView) => void;
  onAdd: () => void;
  onEdit: (station: StationView) => void;
  onDelete: (station: StationView) => void;
  onStopStation: (station: StationView) => void;
  onReconnectStation: (station: StationView) => void;
  onStopAll: () => void;
  onCreateShortLink: (station: StationView) => void;
  onCopy: (text: string, label: string) => void;
}

export function StationsView({
  stations,
  settings,
  server,
  nowMs,
  playingStationId,
  loading,
  onTogglePlay,
  onAdd,
  onEdit,
  onDelete,
  onStopStation,
  onReconnectStation,
  onStopAll,
  onCreateShortLink,
  onCopy,
}: StationsViewProps) {
  const [filter, setFilter] = useState<FilterKey>('all');
  const [search, setSearch] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const summary = useMemo(() => {
    let activeCount = 0;
    let totalListeners = 0;
    let totalReconnects = 0;
    let idleCountdownCount = 0;
    for (const s of stations) {
      if (
        s.runtime.status === 'streaming' ||
        s.runtime.status === 'starting' ||
        s.runtime.status === 'reconnecting'
      ) {
        activeCount += 1;
      }
      if (s.runtime.idleShutdownAt && s.runtime.activeListeners === 0) {
        idleCountdownCount += 1;
      }
      totalListeners += s.runtime.activeListeners;
      totalReconnects += s.runtime.reconnectCount;
    }
    return { activeCount, totalListeners, totalReconnects, idleCountdownCount };
  }, [stations]);

  const filteredStations = useMemo(() => {
    const q = search.trim().toLowerCase();
    return stations.filter((s) => {
      if (filter === 'active') {
        if (s.runtime.status !== 'streaming' && s.runtime.status !== 'starting') return false;
      } else if (filter === 'idle') {
        if (s.runtime.status !== 'idle') return false;
      } else if (filter === 'reconnecting') {
        if (s.runtime.status !== 'reconnecting' && s.runtime.status !== 'error') return false;
      }
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        s.genre.toLowerCase().includes(q) ||
        s.slug.toLowerCase().includes(q) ||
        s.sourceUrl.toLowerCase().includes(q)
      );
    });
  }, [stations, filter, search]);

  const handleCopyUrl = (station: StationView) => {
    const url = buildStreamUrl(station, settings.publicBaseUrl);
    onCopy(url, `Копиран MP3 линк за ${station.name}`);
    setCopiedId(station.id);
    setTimeout(() => setCopiedId((prev) => (prev === station.id ? null : prev)), 1800);
  };

  const handleCopyShortUrl = (station: StationView) => {
    if (!station.shortCode) return;
    const url = buildShortStreamUrl(station.shortCode, settings.publicBaseUrl);
    const key = `short-${station.id}`;
    onCopy(url, `Копиран краток линк за ${station.name}`);
    setCopiedId(key);
    setTimeout(() => setCopiedId((prev) => (prev === key ? null : prev)), 1800);
  };

  const renderStatusIcon = (station: StationView) => {
    const { status } = station.runtime;
    if (status === 'streaming') {
      return <Radio className="w-4 h-4 text-[#047857] shrink-0" aria-hidden="true" />;
    }
    if (status === 'starting' || status === 'reconnecting') {
      return <RefreshCw className="w-4 h-4 text-[#B45309] animate-spin shrink-0" aria-hidden="true" />;
    }
    if (status === 'error') {
      return <AlertCircle className="w-4 h-4 text-[#B91C1C] shrink-0" aria-hidden="true" />;
    }
    return <span className="inline-block w-2 h-2 rounded-full bg-slate-300 shrink-0 mx-1" aria-hidden="true" />;
  };

  return (
    <div className="space-y-6">
      {/* Page heading */}
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900">
            Радио станици
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Конверзија на M3U8 линкови во MP3 на барање. Без слушатели процесите мируваат за заштеда на ресурси на OMV 8.
          </p>
        </div>
        {server && !server.ffmpegAvailable && (
          <div className="px-3.5 py-2 text-xs text-[#B91C1C] bg-red-50 border border-red-200 rounded-lg">
            ffmpeg не е пронајден на овој сервер — инсталирајте ffmpeg или стартувајте преку Docker Compose.
          </div>
        )}
      </div>

      {/* Real-time 4-column summary strip (single container, hairline dividers, zero nested cards) */}
      <section
        aria-label="Преглед во реално време"
        className="grid grid-cols-2 lg:grid-cols-4 bg-white border border-slate-200 rounded-xl divide-y lg:divide-y-0 lg:divide-x divide-slate-200 overflow-hidden"
      >
        <div className="p-5">
          <div className="text-xs font-medium text-slate-500">Активни ffmpeg процеси</div>
          <div className="mt-1.5 flex items-baseline gap-2 tabular-nums">
            <span className="text-2xl font-semibold text-slate-900">{summary.activeCount}</span>
            <span className="text-sm text-slate-500">од {stations.length}</span>
          </div>
        </div>
        <div className="p-5 border-l border-slate-200 lg:border-l-0">
          <div className="text-xs font-medium text-slate-500">Поврзани слушатели</div>
          <div className="mt-1.5 flex items-baseline gap-2 tabular-nums">
            <span className="text-2xl font-semibold text-slate-900">{summary.totalListeners}</span>
            <span className="text-sm text-slate-500">
              {summary.totalListeners === 1 ? 'плеер' : 'плеери'}
            </span>
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs font-medium text-slate-500">Гасење при неактивност</div>
          <div className="mt-1.5 flex items-baseline gap-2 tabular-nums">
            <span className="text-2xl font-semibold text-slate-900">
              {settings.immediateStopOnDisconnect ? '0' : settings.inactivityTimeoutMinutes}
            </span>
            <span className="text-sm text-slate-500">
              {settings.immediateStopOnDisconnect ? 'сек (веднаш)' : 'мин'}
            </span>
          </div>
        </div>
        <div className="p-5 border-l border-slate-200 lg:border-l-0">
          <div className="text-xs font-medium text-slate-500">Автоматски реповезувања</div>
          <div className="mt-1.5 flex items-baseline gap-2 tabular-nums">
            <span className="text-2xl font-semibold text-slate-900">{summary.totalReconnects}</span>
            <span className="text-sm text-slate-500">
              {settings.autoReconnect ? 'вклучено' : 'исклучено'}
            </span>
          </div>
        </div>
      </section>

      {/* Toolbar: Segmented filter + Search + Stop All */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div
          className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg self-start overflow-x-auto max-w-full"
          role="tablist"
          aria-label="Филтер по статус"
        >
          {(
            [
              { id: 'all', label: `Сите (${stations.length})` },
              { id: 'active', label: 'Се емитува' },
              { id: 'idle', label: 'Мирува' },
              { id: 'reconnecting', label: 'Проблем' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={filter === item.id}
              onClick={() => setFilter(item.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                filter === item.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2.5">
          <div className="relative flex-1 md:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Пребарај станица..."
              className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
            />
          </div>
          {summary.activeCount > 0 && (
            <button
              type="button"
              onClick={onStopAll}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#B91C1C] bg-white border border-red-200 hover:bg-red-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
              Запри ги сите
            </button>
          )}
        </div>
      </div>

      {/* Main station list / table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="divide-y divide-slate-200">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="px-5 py-4 flex items-center justify-between gap-4 animate-pulse">
                <div className="space-y-2 flex-1">
                  <div className="h-4 w-48 bg-slate-200 rounded" />
                  <div className="h-3 w-72 bg-slate-100 rounded" />
                </div>
                <div className="h-8 w-24 bg-slate-100 rounded-lg" />
              </div>
            ))}
          </div>
        ) : filteredStations.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <Radio className="w-8 h-8 text-slate-300 mx-auto mb-3" />
            <h3 className="text-base font-medium text-slate-900">
              {stations.length === 0
                ? 'Нема додадени радио станици'
                : 'Нема станици што одговараат на филтерот'}
            </h3>
            <p className="mt-1 text-sm text-slate-500 max-w-md mx-auto">
              {stations.length === 0
                ? 'Додадете го првиот M3U8 линк од интернет радио за да добиете MP3 стрим за REVO+.'
                : 'Променете го пребарувањето или филтерот за да ги видите сите станици.'}
            </p>
            {stations.length === 0 && (
              <button
                type="button"
                onClick={onAdd}
                className="mt-5 inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4" />
                Додај прва станица
              </button>
            )}
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {/* Desktop column headers */}
            <div className="hidden lg:grid lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1.45fr)_auto] gap-4 px-5 py-3 text-xs font-medium text-slate-500 bg-slate-50/70">
              <div>Станица и формат</div>
              <div>Статус во реално време</div>
              <div>MP3 линк за REVO+</div>
              <div className="text-right">Акции</div>
            </div>

            {filteredStations.map((station) => {
              const streamUrl = buildStreamUrl(station, settings.publicBaseUrl);
              const isPlaying = playingStationId === station.id;
              const isRunning =
                station.runtime.status === 'streaming' ||
                station.runtime.status === 'starting' ||
                station.runtime.status === 'reconnecting';
              const isCountingDown =
                station.runtime.idleShutdownAt !== null && station.runtime.activeListeners === 0;
              const isCopied = copiedId === station.id;

              return (
                <div
                  key={station.id}
                  className={`px-5 py-4 grid grid-cols-1 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1.45fr)_auto] gap-4 lg:items-center transition-colors hover:bg-slate-50/70 ${
                    !station.enabled ? 'opacity-65' : ''
                  }`}
                >
                  {/* Zone 1: Name & unboxed metadata */}
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900 truncate">
                        {station.name}
                      </span>
                      {!station.enabled && (
                        <span className="text-xs text-slate-500 shrink-0">(Оневозможена)</span>
                      )}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 tabular-nums">
                      <span>{station.genre}</span>
                      <span aria-hidden="true">·</span>
                      <span>{station.bitrate} kbps MP3</span>
                      <span aria-hidden="true">·</span>
                      <span>{station.sampleRate / 1000} kHz</span>
                      <span aria-hidden="true">·</span>
                      <span>{station.channels === 2 ? 'Стерео' : 'Моно'}</span>
                      <span aria-hidden="true">·</span>
                      <span className="truncate max-w-[160px]" title={station.sourceUrl}>
                        {extractHostname(station.sourceUrl)}
                      </span>
                    </div>
                  </div>

                  {/* Zone 2: Real-time detection status */}
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      {renderStatusIcon(station)}
                      <span className={`text-sm font-medium ${getStatusTextColor(station.runtime.status)}`}>
                        {getStatusLabel(station.runtime.status, station.runtime.activeListeners)}
                      </span>
                    </div>
                    <div className="mt-1 text-xs text-slate-500 tabular-nums space-x-1.5">
                      {station.runtime.status === 'streaming' && (
                        <>
                          <span>{station.runtime.currentKbps.toFixed(0)} kbps</span>
                          <span aria-hidden="true">·</span>
                          <span>{formatBytes(station.runtime.bytesTranscoded)}</span>
                          {station.runtime.startedAt && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{formatDuration(nowMs - station.runtime.startedAt)}</span>
                            </>
                          )}
                        </>
                      )}
                      {isCountingDown && station.runtime.idleShutdownAt && (
                        <span className="text-[#B45309]">
                          Гасење за {formatCountdown(station.runtime.idleShutdownAt, nowMs)}
                        </span>
                      )}
                      {station.runtime.status === 'idle' && (
                        <span>
                          0% CPU · Последен пристап:{' '}
                          {formatRelativeTime(station.runtime.lastAccessedAt, nowMs)}
                        </span>
                      )}
                      {station.runtime.status === 'reconnecting' && station.runtime.lastError && (
                        <span className="text-[#B45309] block truncate" title={station.runtime.lastError}>
                          {station.runtime.lastError}
                        </span>
                      )}
                      {station.runtime.status === 'error' && station.runtime.lastError && (
                        <span className="text-[#B91C1C] block truncate" title={station.runtime.lastError}>
                          {station.runtime.lastError}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Zone 3: Copyable MP3 stream link + short link */}
                  <div className="min-w-0 space-y-1.5">
                    <div className="min-w-0 flex items-center gap-2">
                      <code
                        className="flex-1 min-w-0 truncate px-2.5 py-1.5 text-xs font-mono text-slate-700 bg-slate-100 rounded-md select-all"
                        title={streamUrl}
                      >
                        {streamUrl}
                      </code>
                      <button
                        type="button"
                        onClick={() => handleCopyUrl(station)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:text-slate-900 bg-white border border-slate-200 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap shrink-0"
                        title="Копирај полн MP3 линк"
                      >
                        {isCopied ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-[#047857]" />
                            Копирано
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            Копирај
                          </>
                        )}
                      </button>
                    </div>

                    {station.shortCode ? (
                      <div className="min-w-0 flex items-center gap-2">
                        <span className="text-[11px] font-medium text-slate-500 whitespace-nowrap shrink-0">
                          Краток:
                        </span>
                        <code
                          className="flex-1 min-w-0 truncate px-2 py-1 text-xs font-mono text-slate-900 bg-slate-50 border border-slate-200 rounded-md select-all"
                          title={buildShortStreamUrl(station.shortCode, settings.publicBaseUrl)}
                        >
                          {buildShortStreamUrl(station.shortCode, settings.publicBaseUrl)}
                        </code>
                        <button
                          type="button"
                          onClick={() => handleCopyShortUrl(station)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 hover:text-slate-900 bg-white border border-slate-200 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap shrink-0"
                          title={`Копирај краток линк (или /${station.shortCode}.mp3)`}
                        >
                          {copiedId === `short-${station.id}` ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-[#047857]" />
                              Копирано
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              Копирај
                            </>
                          )}
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onCreateShortLink(station)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 transition-colors whitespace-nowrap"
                      >
                        <Link2 className="w-3.5 h-3.5" />
                        Креирај краток линк
                      </button>
                    )}
                  </div>

                  {/* Zone 4: Functional actions */}
                  <div className="flex items-center gap-1.5 lg:justify-end">
                    <button
                      type="button"
                      disabled={!station.enabled}
                      onClick={() => onTogglePlay(station)}
                      className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 ${
                        isPlaying
                          ? 'bg-slate-900 text-white hover:bg-slate-800'
                          : 'bg-white border border-slate-200 text-slate-800 hover:bg-slate-50'
                      }`}
                      title={isPlaying ? 'Запри тест-слушање' : 'Тестирај MP3 стрим во прелистувач'}
                    >
                      {isPlaying ? (
                        <>
                          <Square className="w-3.5 h-3.5 fill-current" />
                          Запри
                        </>
                      ) : (
                        <>
                          <Play className="w-3.5 h-3.5 fill-current" />
                          Слушај
                        </>
                      )}
                    </button>

                    {isRunning && (
                      <>
                        <button
                          type="button"
                          onClick={() => onReconnectStation(station)}
                          className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors"
                          title="Присилно реповези ffmpeg без прекин"
                          aria-label={`Реповези ${station.name}`}
                        >
                          <RefreshCw className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onStopStation(station)}
                          className="p-2 text-[#B91C1C] hover:bg-red-50 rounded-lg transition-colors"
                          title="Запри ffmpeg процес веднаш"
                          aria-label={`Запри процес ${station.name}`}
                        >
                          <Square className="w-4 h-4" />
                        </button>
                      </>
                    )}

                    <button
                      type="button"
                      onClick={() => onEdit(station)}
                      className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors"
                      title="Уреди станица"
                      aria-label={`Уреди ${station.name}`}
                    >
                      <Edit2 className="w-4 h-4" />
                    </button>

                    <button
                      type="button"
                      onClick={() => onDelete(station)}
                      className="p-2 text-slate-400 hover:text-[#B91C1C] hover:bg-red-50 rounded-lg transition-colors"
                      title="Избриши станица"
                      aria-label={`Избриши ${station.name}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Subtle server compatibility footer note (real values only) */}
      {server && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 px-1 tabular-nums">
          <span>
            Порта: {server.port} · ffmpeg: {server.ffmpegVersion} · Меморија: {server.memoryRssMb} MB
          </span>
          <span>
            Време на работа: {formatDuration(server.uptimeSeconds * 1000)}
          </span>
        </div>
      )}
    </div>
  );
}
