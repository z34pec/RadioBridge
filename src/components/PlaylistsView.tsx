import { useState, useEffect } from 'react';
import type { FormEvent } from 'react';
import { Check, Copy, Download, Save } from 'lucide-react';
import type {
  AllowedBitrate,
  AllowedChannels,
  AllowedSampleRate,
  AppSettings,
  StationView,
} from '../types.ts';
import { buildBaseOrigin, buildShortStreamUrl, buildStreamUrl } from '../utils/format.ts';

interface PlaylistsViewProps {
  settings: AppSettings;
  stations: StationView[];
  onCopy: (text: string, label: string) => void;
  onSettingsSaved: () => void;
}

const BITRATES: AllowedBitrate[] = [64, 96, 128, 192, 256, 320];
const SAMPLE_RATES: AllowedSampleRate[] = [22050, 44100, 48000];

export function PlaylistsView({ settings, stations, onCopy, onSettingsSaved }: PlaylistsViewProps) {
  const [publicBaseUrl, setPublicBaseUrl] = useState(settings.publicBaseUrl);
  const [inactivityTimeoutMinutes, setInactivityTimeoutMinutes] = useState(
    settings.inactivityTimeoutMinutes
  );
  const [immediateStopOnDisconnect, setImmediateStopOnDisconnect] = useState(
    settings.immediateStopOnDisconnect
  );
  const [autoReconnect, setAutoReconnect] = useState(settings.autoReconnect);
  const [reconnectMaxDelaySec, setReconnectMaxDelaySec] = useState(settings.reconnectMaxDelaySec);
  const [defaultBitrate, setDefaultBitrate] = useState<AllowedBitrate>(settings.defaultBitrate);
  const [defaultSampleRate, setDefaultSampleRate] = useState<AllowedSampleRate>(
    settings.defaultSampleRate
  );
  const [defaultChannels, setDefaultChannels] = useState<AllowedChannels>(settings.defaultChannels);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [useShortLinks, setUseShortLinks] = useState(false);

  useEffect(() => {
    setPublicBaseUrl(settings.publicBaseUrl);
    setInactivityTimeoutMinutes(settings.inactivityTimeoutMinutes);
    setImmediateStopOnDisconnect(settings.immediateStopOnDisconnect);
    setAutoReconnect(settings.autoReconnect);
    setReconnectMaxDelaySec(settings.reconnectMaxDelaySec);
    setDefaultBitrate(settings.defaultBitrate);
    setDefaultSampleRate(settings.defaultSampleRate);
    setDefaultChannels(settings.defaultChannels);
  }, [settings]);

  const origin = buildBaseOrigin(publicBaseUrl || settings.publicBaseUrl);
  const shortSuffix = useShortLinks ? '?short=1' : '';
  const playlistFiles = [
    {
      key: 'pls',
      title: 'PLS Плејлиста (.pls)',
      desc: 'Најпогоден формат за REVO+, Frontier Silicon, Winamp и постари интернет радија.',
      url: `${origin}/playlist.pls${shortSuffix}`,
      downloadPath: `/playlist.pls${shortSuffix}`,
    },
    {
      key: 'm3u',
      title: 'M3U Плејлиста (.m3u)',
      desc: 'Стандардна листа од сите конвертирани MP3 стримови за VLC, Kodi и мобилни плеери.',
      url: `${origin}/playlist.m3u${shortSuffix}`,
      downloadPath: `/playlist.m3u${shortSuffix}`,
    },
    {
      key: 'opml',
      title: 'OPML Именик (.opml)',
      desc: 'XML листа погодна за увоз во хардверски портали и медија сервери.',
      url: `${origin}/stations.opml${shortSuffix}`,
      downloadPath: `/stations.opml${shortSuffix}`,
    },
  ];

  const handleCopyItem = (key: string, text: string, label: string) => {
    onCopy(text, label);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
  };

  const handleCopyAllLinks = () => {
    const enabled = stations.filter((s) => s.enabled);
    const base = publicBaseUrl || settings.publicBaseUrl;
    const text = enabled
      .map(
        (s) =>
          `${s.name}\n${
            useShortLinks && s.shortCode
              ? buildShortStreamUrl(s.shortCode, base)
              : buildStreamUrl(s, base)
          }`
      )
      .join('\n\n');
    handleCopyItem(
      'all-links',
      text,
      `Копирани ${enabled.length} ${useShortLinks ? 'кратки' : 'MP3'} линкови`
    );
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSavedNotice(false);
    setSaving(true);
    try {
      const res = await fetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          publicBaseUrl: publicBaseUrl.trim(),
          inactivityTimeoutMinutes,
          immediateStopOnDisconnect,
          autoReconnect,
          reconnectMaxDelaySec,
          defaultBitrate,
          defaultSampleRate,
          defaultChannels,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error || 'Неуспешно зачувување на поставките.');
        return;
      }
      setSavedNotice(true);
      onSettingsSaved();
      setTimeout(() => setSavedNotice(false), 2500);
    } catch {
      setError('Нема врска со серверот.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900">
          Плејлисти и поставки за REVO+
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Преземете готови листи со MP3 стримови и прилагодете го тајмерот за автоматско гасење и реповезување.
        </p>
      </div>

      {/* Playlist links section */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Готови плејлисти</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Сите линкови покажуваат кон конвертирани MP3 стримови (audio/mpeg).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
              <button
                type="button"
                onClick={() => setUseShortLinks(false)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  !useShortLinks
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Полни MP3
              </button>
              <button
                type="button"
                onClick={() => setUseShortLinks(true)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  useShortLinks
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Кратки (/s/...)
              </button>
            </div>
            <button
              type="button"
              onClick={handleCopyAllLinks}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              {copiedKey === 'all-links' ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[#047857]" />
                  Копирани сите
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  Копирај ги сите линкови
                </>
              )}
            </button>
          </div>
        </div>

        <div className="divide-y divide-slate-200">
          {playlistFiles.map((item) => (
            <div
              key={item.key}
              className="px-6 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
            >
              <div className="min-w-0">
                <div className="text-sm font-semibold text-slate-900">{item.title}</div>
                <p className="text-xs text-slate-500 mt-0.5">{item.desc}</p>
              </div>
              <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0">
                <code className="px-3 py-1.5 text-xs font-mono text-slate-700 bg-slate-100 rounded-md max-w-full truncate">
                  {item.url}
                </code>
                <button
                  type="button"
                  onClick={() => handleCopyItem(item.key, item.url, `Копиран линк за ${item.title}`)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md whitespace-nowrap shrink-0"
                >
                  {copiedKey === item.key ? (
                    <Check className="w-3.5 h-3.5 text-[#047857]" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  {copiedKey === item.key ? 'Копирано' : 'Копирај'}
                </button>
                <a
                  href={item.downloadPath}
                  download
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md whitespace-nowrap shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  Преземи
                </a>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Settings form */}
      <form
        onSubmit={handleSave}
        className="bg-white border border-slate-200 rounded-xl p-6 space-y-6"
      >
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Мрежа, заштеда на ресурси и реповезување
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Поставките се зачувуваат во <span className="font-mono">/app/data/settings.json</span> и важат веднаш.
          </p>
        </div>

        {error && (
          <div className="p-3 text-sm text-[#B91C1C] bg-red-50 border border-red-200 rounded-lg">
            {error}
          </div>
        )}
        {savedNotice && (
          <div className="p-3 text-sm text-[#047857] bg-emerald-50 border border-emerald-200 rounded-lg">
            Поставките се успешно зачувани.
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="md:col-span-2">
            <label htmlFor="set-base-url" className="block text-sm font-medium text-slate-700 mb-1.5">
              Основна LAN адреса на OMV 8 серверот (за REVO+ линковите)
            </label>
            <input
              id="set-base-url"
              type="text"
              value={publicBaseUrl}
              onChange={(e) => setPublicBaseUrl(e.target.value)}
              placeholder="http://192.168.1.50:8123"
              className="w-full max-w-lg px-3.5 py-2.5 text-sm font-mono border border-slate-300 rounded-lg bg-white text-slate-900 focus:border-slate-900 focus:outline-none"
            />
            <p className="mt-1.5 text-xs text-slate-500">
              Ако е празно, автоматски се користи тековната адреса од прелистувачот. За REVO+ внесете ја IP адресата на OMV 8 со порта <span className="font-mono">8123</span>.
            </p>
          </div>

          <div>
            <label htmlFor="set-timeout" className="block text-sm font-medium text-slate-700 mb-1.5">
              Автоматско гасење по неактивност (минути)
            </label>
            <input
              id="set-timeout"
              type="number"
              min={1}
              max={240}
              disabled={immediateStopOnDisconnect}
              value={inactivityTimeoutMinutes}
              onChange={(e) => setInactivityTimeoutMinutes(Math.max(1, Number(e.target.value) || 30))}
              className="w-36 px-3.5 py-2 text-sm tabular-nums border border-slate-300 rounded-lg bg-white text-slate-900 disabled:bg-slate-100 disabled:text-slate-400"
            />
            <p className="mt-1.5 text-xs text-slate-500">
              Препорачано: 30 минути. Стримот останува подготвен за кратки прекини на Wi-Fi, потоа ffmpeg се гаси сам.
            </p>
          </div>

          <div>
            <label htmlFor="set-reconnect-delay" className="block text-sm font-medium text-slate-700 mb-1.5">
              Макс. пауза при реповезување (секунди)
            </label>
            <input
              id="set-reconnect-delay"
              type="number"
              min={2}
              max={60}
              disabled={!autoReconnect}
              value={reconnectMaxDelaySec}
              onChange={(e) => setReconnectMaxDelaySec(Math.max(2, Number(e.target.value) || 10))}
              className="w-36 px-3.5 py-2 text-sm tabular-nums border border-slate-300 rounded-lg bg-white text-slate-900 disabled:bg-slate-100 disabled:text-slate-400"
            />
            <p className="mt-1.5 text-xs text-slate-500">
              Првите обиди се за 1–2 секунди, а при подолг пад се зголемува до оваа вредност.
            </p>
          </div>

          <div className="md:col-span-2 space-y-3 pt-1">
            <label className="flex items-start gap-3 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={autoReconnect}
                onChange={(e) => setAutoReconnect(e.target.checked)}
                className="mt-0.5 w-4 h-4 rounded border-slate-300 text-slate-900"
              />
              <div>
                <div className="text-sm font-medium text-slate-900">
                  Автоматско реповезување без прекин кон плеерот
                </div>
                <div className="text-xs text-slate-500">
                  Ја држи HTTP врската кон REVO+ отворена додека ffmpeg повторно се поврзува на M3U8 изворот.
                </div>
              </div>
            </label>

            <label className="flex items-start gap-3 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={immediateStopOnDisconnect}
                onChange={(e) => setImmediateStopOnDisconnect(e.target.checked)}
                className="mt-0.5 w-4 h-4 rounded border-slate-300 text-slate-900"
              />
              <div>
                <div className="text-sm font-medium text-slate-900">
                  Запри ffmpeg веднаш кога последниот слушател ќе се исклучи
                </div>
                <div className="text-xs text-slate-500">
                  Максимална заштеда на CPU (игнорира 30-минутно чекање). Остави исклучено ако сакаш моментално продолжување при кратки Wi-Fi прекини.
                </div>
              </div>
            </label>
          </div>

          <div className="md:col-span-2 pt-3 border-t border-slate-200">
            <div className="text-sm font-medium text-slate-900 mb-3">
              Стандарден MP3 профил за нови станици
            </div>
            <div className="grid grid-cols-3 gap-3 max-w-md">
              <div>
                <label htmlFor="def-br" className="block text-xs text-slate-500 mb-1">
                  Битрејт
                </label>
                <select
                  id="def-br"
                  value={defaultBitrate}
                  onChange={(e) => setDefaultBitrate(Number(e.target.value) as AllowedBitrate)}
                  className="w-full px-3 py-2 text-sm tabular-nums border border-slate-300 rounded-lg bg-white text-slate-900"
                >
                  {BITRATES.map((b) => (
                    <option key={b} value={b}>
                      {b} kbps
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="def-sr" className="block text-xs text-slate-500 mb-1">
                  Фреквенција
                </label>
                <select
                  id="def-sr"
                  value={defaultSampleRate}
                  onChange={(e) => setDefaultSampleRate(Number(e.target.value) as AllowedSampleRate)}
                  className="w-full px-3 py-2 text-sm tabular-nums border border-slate-300 rounded-lg bg-white text-slate-900"
                >
                  {SAMPLE_RATES.map((sr) => (
                    <option key={sr} value={sr}>
                      {sr / 1000} kHz
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="def-ch" className="block text-xs text-slate-500 mb-1">
                  Канали
                </label>
                <select
                  id="def-ch"
                  value={defaultChannels}
                  onChange={(e) => setDefaultChannels(Number(e.target.value) as AllowedChannels)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white text-slate-900"
                >
                  <option value={2}>Стерео</option>
                  <option value={1}>Моно</option>
                </select>
              </div>
            </div>
          </div>
        </div>

        <div className="pt-4 border-t border-slate-200 flex items-center justify-end">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Се зачувува...' : 'Зачувај поставки'}
          </button>
        </div>
      </form>

      {/* REVO+ quick guide */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
        <h2 className="text-base font-semibold text-slate-900">
          Брзо додавање на REVO+ и Frontier Silicon радија
        </h2>
        <ol className="list-decimal list-inside space-y-2 text-sm text-slate-700 leading-relaxed">
          <li>
            Копирајте го MP3 линкот за посакуваната станица (пример:{' '}
            <span className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">
              {origin}/stream/fip-radio-france.mp3
            </span>
            ).
          </li>
          <li>
            Внесете го во порталот на радиото (<strong>Added Stations / My Media</strong>) или во локалниот плеер/DLNA сервер преку <span className="font-mono text-xs">playlist.pls</span>.
          </li>
          <li>
            Стримот користи чист <span className="font-mono text-xs">audio/mpeg</span> на <span className="font-mono text-xs">44.1 kHz</span>, што обезбедува максимална компатибилност и со постари хардверски чипови.
          </li>
          <li>
            За да се избегне зафаќање на процесорот на OMV 8, апликацијата одговара на <span className="font-mono text-xs">HEAD</span> проверки без стартување на ffmpeg.
          </li>
        </ol>
      </section>
    </div>
  );
}
