import { useEffect, useRef, useState, useCallback } from 'react';
import { Plus, Radio, Square, Volume2, VolumeX } from 'lucide-react';
import type {
  AppSettings,
  RelayEvent,
  RelaySnapshot,
  ServerInfo,
  StationView,
} from './types.ts';
import { StationsView } from './components/StationsView.tsx';
import { ListenersView } from './components/ListenersView.tsx';
import { PlaylistsView } from './components/PlaylistsView.tsx';
import { DockerView } from './components/DockerView.tsx';
import { StationModal } from './components/StationModal.tsx';
import { getStatusLabel } from './utils/format.ts';

type TabKey = 'stations' | 'listeners' | 'playlists' | 'docker';

const FALLBACK_SETTINGS: AppSettings = {
  publicBaseUrl: '',
  inactivityTimeoutMinutes: 30,
  immediateStopOnDisconnect: false,
  autoReconnect: true,
  reconnectMaxDelaySec: 10,
  defaultBitrate: 128,
  defaultSampleRate: 44100,
  defaultChannels: 2,
};

export default function App() {
  const [activeTab, setActiveTab] = useState<TabKey>('stations');
  const [stations, setStations] = useState<StationView[]>([]);
  const [settings, setSettings] = useState<AppSettings>(FALLBACK_SETTINGS);
  const [events, setEvents] = useState<RelayEvent[]>([]);
  const [server, setServer] = useState<ServerInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingStation, setEditingStation] = useState<StationView | null>(null);

  // Audio preview state
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playingStationId, setPlayingStationId] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);

  // Toast feedback
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, 2400);
  }, []);

  const applySnapshot = useCallback((snapshot: RelaySnapshot) => {
    setStations(snapshot.stations);
    setSettings(snapshot.settings);
    setEvents(snapshot.events);
    setServer(snapshot.server);
    setLoading(false);
  }, []);

  // Connect real-time SSE stream with auto-reconnect
  useEffect(() => {
    let es: EventSource | null = null;
    let reconnectTimer: number | null = null;
    let closed = false;

    const fetchOnce = async () => {
      try {
        const res = await fetch('/api/state');
        if (res.ok) {
          const data = (await res.json()) as RelaySnapshot;
          if (!closed) applySnapshot(data);
        }
      } catch {
        // SSE will keep retrying
      }
    };

    const connect = () => {
      if (closed) return;
      es = new EventSource('/api/events');
      es.addEventListener('snapshot', (e: MessageEvent) => {
        try {
          const snapshot = JSON.parse(e.data) as RelaySnapshot;
          if (!closed) applySnapshot(snapshot);
        } catch {
          // ignore malformed packet
        }
      });
      es.onerror = () => {
        es?.close();
        es = null;
        if (!closed && reconnectTimer === null) {
          reconnectTimer = window.setTimeout(() => {
            reconnectTimer = null;
            connect();
          }, 2500);
        }
      };
    };

    void fetchOnce();
    connect();

    return () => {
      closed = true;
      es?.close();
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
    };
  }, [applySnapshot]);

  // Local clock tick solely for rendering smooth countdown/duration strings against server timestamps
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const handleCopy = useCallback(
    async (text: string, label: string) => {
      try {
        await navigator.clipboard.writeText(text);
        showToast(label);
      } catch {
        // fallback for non-HTTPS LAN contexts (common on OMV 8 http://192.168.x.x:8123!)
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.left = '-9999px';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        showToast(label);
      }
    },
    [showToast]
  );

  const stopPreview = useCallback(() => {
    const el = audioRef.current;
    if (el) {
      el.pause();
      el.removeAttribute('src');
      el.load();
    }
    setPlayingStationId(null);
  }, []);

  const handleTogglePlay = useCallback(
    (station: StationView) => {
      if (playingStationId === station.id) {
        stopPreview();
        return;
      }
      const el = audioRef.current;
      if (!el) return;
      el.src = `/stream/${encodeURIComponent(station.slug)}.mp3?preview=${Date.now()}`;
      el.muted = muted;
      setPlayingStationId(station.id);
      el.play().catch(() => {
        showToast('Не може да се стартува аудио прегледот.');
        stopPreview();
      });
    },
    [playingStationId, muted, stopPreview, showToast]
  );

  const handleDeleteStation = async (station: StationView) => {
    if (playingStationId === station.id) stopPreview();
    try {
      const res = await fetch(`/api/stations/${station.id}`, { method: 'DELETE' });
      if (res.ok) {
        showToast(`Избришана е станицата ${station.name}`);
      }
    } catch {
      showToast('Неуспешно бришење на станицата.');
    }
  };

  const handleStopStation = async (station: StationView) => {
    if (playingStationId === station.id) stopPreview();
    try {
      const res = await fetch(`/api/stations/${station.id}/stop`, { method: 'POST' });
      if (res.ok) {
        showToast(`Запрен е процесот за ${station.name}`);
      }
    } catch {
      showToast('Грешка при запирање на процесот.');
    }
  };

  const handleReconnectStation = async (station: StationView) => {
    try {
      const res = await fetch(`/api/stations/${station.id}/reconnect`, { method: 'POST' });
      if (res.ok) {
        showToast(`Реповезување на ${station.name}...`);
      }
    } catch {
      showToast('Грешка при реповезување.');
    }
  };

  const handleStopAll = async () => {
    stopPreview();
    try {
      const res = await fetch('/api/actions/stop-all', { method: 'POST' });
      if (res.ok) {
        showToast('Сите ffmpeg процеси се запрени.');
      }
    } catch {
      showToast('Грешка при запирање.');
    }
  };

  const handleCreateShortLink = async (station: StationView) => {
    try {
      const res = await fetch(`/api/stations/${station.id}/short-link`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = (await res.json()) as StationView & { error?: string };
      if (!res.ok) {
        showToast(data.error || 'Неуспешно креирање на краток линк.');
        return;
      }
      if (data.shortCode) {
        showToast(`Креиран краток линк: /s/${data.shortCode}`);
      }
    } catch {
      showToast('Грешка при креирање на краток линк.');
    }
  };

  const handleClearEvents = async () => {
    try {
      await fetch('/api/events/clear', { method: 'POST' });
      showToast('Дневникот е исчистен.');
    } catch {
      showToast('Грешка при чистење на дневникот.');
    }
  };

  const playingStation = stations.find((s) => s.id === playingStationId) || null;

  const navItems: Array<{ id: TabKey; label: string }> = [
    { id: 'stations', label: 'Станици' },
    { id: 'listeners', label: 'Слушатели' },
    { id: 'playlists', label: 'Плејлисти' },
    { id: 'docker', label: 'Docker & OMV 8' },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-[#F6F7F8] text-[#0F172A]">
      {/* Hidden audio element for real MP3 preview through /stream/:slug.mp3 */}
      <audio
        ref={audioRef}
        preload="none"
        onError={() => {
          if (playingStationId) {
            showToast('Прекин во аудио прегледот — проверете го изворниот линк.');
          }
        }}
      />

      {/* Top Bar Contract: strictly 3 zones — Wordmark — 4 concise single-line nav links — 1 primary CTA */}
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
          <a
            href="#stations"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('stations');
            }}
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            RadioBridge
          </a>

          <nav
            className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600"
            aria-label="Главна навигација"
          >
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                  activeTab === item.id
                    ? 'text-slate-900 border-slate-900'
                    : 'border-transparent hover:text-slate-900'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <button
            type="button"
            onClick={() => {
              setEditingStation(null);
              setModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            Додај станица
          </button>
        </div>

        {/* Mobile navigation row */}
        <div className="md:hidden border-t border-slate-100 px-4 overflow-x-auto">
          <div className="flex items-center gap-5 h-10 text-xs font-medium">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`h-full border-b-2 whitespace-nowrap shrink-0 transition-colors ${
                  activeTab === item.id
                    ? 'text-slate-900 border-slate-900'
                    : 'text-slate-500 border-transparent'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      </header>

      {/* Main workspace */}
      <main className={`flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 ${playingStation ? 'pb-24' : ''}`}>
        {activeTab === 'stations' && (
          <StationsView
            stations={stations}
            settings={settings}
            server={server}
            nowMs={nowMs}
            playingStationId={playingStationId}
            loading={loading}
            onTogglePlay={handleTogglePlay}
            onAdd={() => {
              setEditingStation(null);
              setModalOpen(true);
            }}
            onEdit={(st) => {
              setEditingStation(st);
              setModalOpen(true);
            }}
            onDelete={handleDeleteStation}
            onStopStation={handleStopStation}
            onReconnectStation={handleReconnectStation}
            onStopAll={handleStopAll}
            onCreateShortLink={handleCreateShortLink}
            onCopy={handleCopy}
          />
        )}

        {activeTab === 'listeners' && (
          <ListenersView
            stations={stations}
            events={events}
            nowMs={nowMs}
            onClearEvents={handleClearEvents}
          />
        )}

        {activeTab === 'playlists' && (
          <PlaylistsView
            settings={settings}
            stations={stations}
            onCopy={handleCopy}
            onSettingsSaved={() => showToast('Поставките се ажурирани.')}
          />
        )}

        {activeTab === 'docker' && <DockerView onCopy={handleCopy} />}
      </main>

      {/* Conditional live preview audio bar (only visible while actively testing a stream) */}
      {playingStation && (
        <div className="fixed bottom-0 inset-x-0 z-40 bg-slate-900 text-white border-t border-slate-800">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-14 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <Radio className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
              <div className="min-w-0">
                <div className="text-sm font-medium truncate">{playingStation.name}</div>
                <div className="text-xs text-slate-400 tabular-nums truncate">
                  {getStatusLabel(playingStation.runtime.status, playingStation.runtime.activeListeners)} ·{' '}
                  {playingStation.bitrate} kbps MP3
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  const nextMuted = !muted;
                  setMuted(nextMuted);
                  if (audioRef.current) audioRef.current.muted = nextMuted;
                }}
                className="p-2 text-slate-300 hover:text-white rounded-lg hover:bg-slate-800 transition-colors"
                aria-label={muted ? 'Вклучи звук' : 'Исклучи звук'}
              >
                {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={stopPreview}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white text-slate-900 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                Запри слушање
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Toast notification */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed right-4 z-50 px-4 py-2.5 text-sm font-medium text-white bg-slate-900 rounded-lg shadow-lg transition-opacity ${
            playingStation ? 'bottom-18' : 'bottom-5'
          }`}
        >
          {toast}
        </div>
      )}

      <StationModal
        open={modalOpen}
        editing={editingStation}
        stations={stations}
        settings={settings}
        onClose={() => setModalOpen(false)}
        onSaved={() =>
          showToast(editingStation ? 'Станицата е успешно ажурирана.' : 'Станицата е успешно додадена.')
        }
      />
    </div>
  );
}
