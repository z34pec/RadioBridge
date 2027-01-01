import { useState, useEffect } from 'react';
import type { FormEvent } from 'react';
import { X } from 'lucide-react';
import type {
  AllowedBitrate,
  AllowedChannels,
  AllowedSampleRate,
  AppSettings,
  StationView,
} from '../types.ts';
import { buildBaseOrigin, buildShortMp3Url, buildShortStreamUrl } from '../utils/format.ts';

interface StationModalProps {
  open: boolean;
  editing: StationView | null;
  stations: StationView[];
  settings: AppSettings;
  onClose: () => void;
  onSaved: () => void;
}

const BITRATES: AllowedBitrate[] = [64, 96, 128, 192, 256, 320];
const SAMPLE_RATES: AllowedSampleRate[] = [22050, 44100, 48000];

export function StationModal({
  open,
  editing,
  stations,
  settings,
  onClose,
  onSaved,
}: StationModalProps) {
  const [name, setName] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [slug, setSlug] = useState('');
  const [shortCode, setShortCode] = useState('');
  const [genre, setGenre] = useState('');
  const [bitrate, setBitrate] = useState<AllowedBitrate>(settings.defaultBitrate);
  const [sampleRate, setSampleRate] = useState<AllowedSampleRate>(settings.defaultSampleRate);
  const [channels, setChannels] = useState<AllowedChannels>(settings.defaultChannels);
  const [enabled, setEnabled] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (editing) {
      setName(editing.name);
      setSourceUrl(editing.sourceUrl);
      setSlug(editing.slug);
      setShortCode(editing.shortCode || '');
      setGenre(editing.genre);
      setBitrate(editing.bitrate);
      setSampleRate(editing.sampleRate);
      setChannels(editing.channels);
      setEnabled(editing.enabled);
    } else {
      setName('');
      setSourceUrl('');
      setSlug('');
      setShortCode('');
      setGenre('');
      setBitrate(settings.defaultBitrate);
      setSampleRate(settings.defaultSampleRate);
      setChannels(settings.defaultChannels);
      setEnabled(true);
    }
  }, [open, editing, settings]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const previewSlug =
    slug.trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '') ||
    'ime-na-stanica';
  const previewUrl = `${buildBaseOrigin(settings.publicBaseUrl)}/stream/${previewSlug}.mp3`;
  const cleanShortCode = shortCode.trim().toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8);

  const handleGenerateShortCode = () => {
    const used = new Set(
      stations
        .filter((s) => !editing || s.id !== editing.id)
        .map((s) => (s.shortCode || '').toLowerCase())
        .filter(Boolean)
    );
    let n = 1;
    while (used.has(String(n))) n += 1;
    setShortCode(String(n));
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!name.trim()) {
      setError('Внесете име на радио станицата.');
      return;
    }
    if (!sourceUrl.trim()) {
      setError('Внесете M3U8 или интернет радио линк.');
      return;
    }

    setSaving(true);
    try {
      const endpoint = editing ? `/api/stations/${editing.id}` : '/api/stations';
      const method = editing ? 'PUT' : 'POST';
      const res = await fetch(endpoint, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          sourceUrl: sourceUrl.trim(),
          slug: slug.trim() || undefined,
          shortCode: cleanShortCode || (editing ? null : undefined),
          genre: genre.trim() || 'Интернет Радио',
          bitrate,
          sampleRate,
          channels,
          enabled,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error || 'Неуспешно зачувување на станицата.');
        return;
      }
      onSaved();
      onClose();
    } catch {
      setError('Нема врска со серверот. Обидете се повторно.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="station-modal-title"
    >
      <div
        className="w-full max-w-xl bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <h2 id="station-modal-title" className="text-lg font-semibold text-slate-900">
            {editing ? 'Уреди радио станица' : 'Додај нова радио станица'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-2 -mr-2 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 transition-colors"
            aria-label="Затвори"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          {error && (
            <div className="p-3 text-sm text-[#B91C1C] bg-red-50 border border-red-200 rounded-lg">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label htmlFor="st-name" className="block text-sm font-medium text-slate-700 mb-1.5">
                Име на станицата
              </label>
              <input
                id="st-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="пр. Радио Скопје / FIP Jazz"
                maxLength={80}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg bg-white text-slate-900 focus:border-slate-900 focus:outline-none"
                required
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="st-url" className="block text-sm font-medium text-slate-700 mb-1.5">
                Изворен M3U8 / HLS линк
              </label>
              <input
                id="st-url"
                type="url"
                value={sourceUrl}
                onChange={(e) => setSourceUrl(e.target.value)}
                placeholder="https://stream.example.com/live/playlist.m3u8"
                className="w-full px-3.5 py-2.5 text-sm font-mono border border-slate-300 rounded-lg bg-white text-slate-900 focus:border-slate-900 focus:outline-none"
                required
              />
            </div>

            <div>
              <label htmlFor="st-genre" className="block text-sm font-medium text-slate-700 mb-1.5">
                Жанр / опис
              </label>
              <input
                id="st-genre"
                type="text"
                value={genre}
                onChange={(e) => setGenre(e.target.value)}
                placeholder="пр. Џез · Вести · Поп"
                maxLength={60}
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg bg-white text-slate-900 focus:border-slate-900 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="st-slug" className="block text-sm font-medium text-slate-700 mb-1.5">
                Ознака за полн линк (опционално)
              </label>
              <input
                id="st-slug"
                type="text"
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                placeholder="fip-jazz"
                maxLength={48}
                className="w-full px-3.5 py-2 text-sm font-mono border border-slate-300 rounded-lg bg-white text-slate-900 focus:border-slate-900 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="st-short" className="block text-sm font-medium text-slate-700 mb-1.5">
                Краток код за лесно внесување во плеер (опционално)
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="st-short"
                  type="text"
                  value={shortCode}
                  onChange={(e) =>
                    setShortCode(e.target.value.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8))
                  }
                  placeholder="пр. 1, 2, fip"
                  maxLength={8}
                  className="flex-1 px-3.5 py-2 text-sm font-mono border border-slate-300 rounded-lg bg-white text-slate-900 focus:border-slate-900 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleGenerateShortCode}
                  className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  Генерирај
                </button>
                {shortCode && (
                  <button
                    type="button"
                    onClick={() => setShortCode('')}
                    className="px-3 py-2 text-xs font-medium text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    Отстрани
                  </button>
                )}
              </div>
              <p className="mt-1 text-xs text-slate-500">
                Само мали латинични букви и бројки (1–8 знаци), пример <span className="font-mono">1</span> или <span className="font-mono">r1</span>.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3 pt-1">
            <div>
              <label htmlFor="st-bitrate" className="block text-xs font-medium text-slate-600 mb-1.5">
                MP3 Битрејт
              </label>
              <select
                id="st-bitrate"
                value={bitrate}
                onChange={(e) => setBitrate(Number(e.target.value) as AllowedBitrate)}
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
              <label htmlFor="st-sr" className="block text-xs font-medium text-slate-600 mb-1.5">
                Фреквенција
              </label>
              <select
                id="st-sr"
                value={sampleRate}
                onChange={(e) => setSampleRate(Number(e.target.value) as AllowedSampleRate)}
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
              <label htmlFor="st-ch" className="block text-xs font-medium text-slate-600 mb-1.5">
                Канали
              </label>
              <select
                id="st-ch"
                value={channels}
                onChange={(e) => setChannels(Number(e.target.value) as AllowedChannels)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white text-slate-900"
              >
                <option value={2}>Стерео</option>
                <option value={1}>Моно</option>
              </select>
            </div>
          </div>

          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-2">
            <div>
              <div className="text-xs font-medium text-slate-500 mb-0.5">
                Полн MP3 линк за REVO+
              </div>
              <div className="text-xs font-mono text-slate-800 break-all">{previewUrl}</div>
            </div>
            {cleanShortCode && (
              <div className="pt-2 border-t border-slate-200">
                <div className="text-xs font-medium text-slate-500 mb-0.5">
                  Кратки линкови (директен MP3 стрим)
                </div>
                <div className="text-xs font-mono text-slate-900 break-all space-y-0.5">
                  <div>{buildShortStreamUrl(cleanShortCode, settings.publicBaseUrl)}</div>
                  <div className="text-slate-600">{buildShortMp3Url(cleanShortCode, settings.publicBaseUrl)}</div>
                </div>
              </div>
            )}
          </div>

          <label className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
              className="w-4 h-4 rounded border-slate-300 text-slate-900"
            />
            Овозможена станица (пристаплива преку MP3 линк и плејлисти)
          </label>

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-700 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              Откажи
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              {saving ? 'Се зачувува...' : editing ? 'Зачувај измени' : 'Додај станица'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
