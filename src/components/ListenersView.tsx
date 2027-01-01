import { useMemo } from 'react';
import { Radio, Trash2, Users } from 'lucide-react';
import type { ListenerInfo, RelayEvent, StationView } from '../types.ts';
import { formatBytes, formatClock, formatDuration } from '../utils/format.ts';

interface ListenersViewProps {
  stations: StationView[];
  events: RelayEvent[];
  nowMs: number;
  onClearEvents: () => void;
}

export function ListenersView({ stations, events, nowMs, onClearEvents }: ListenersViewProps) {
  const allListeners = useMemo<ListenerInfo[]>(() => {
    const list: ListenerInfo[] = [];
    for (const s of stations) {
      for (const l of s.runtime.listeners) {
        list.push(l);
      }
    }
    return list.sort((a, b) => b.connectedAt - a.connectedAt);
  }, [stations]);

  const getLevelLabel = (level: RelayEvent['level']) => {
    switch (level) {
      case 'success':
        return { text: 'Успешно', color: 'text-[#047857]' };
      case 'warn':
        return { text: 'Предупредување', color: 'text-[#B45309]' };
      case 'error':
        return { text: 'Грешка', color: 'text-[#B91C1C]' };
      default:
        return { text: 'Инфо', color: 'text-slate-500' };
    }
  };

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900">
          Активни слушатели и дневник
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Детекција во реално време на секој поврзан плеер (REVO+, VLC, Kodi, прелистувач) и настани од ffmpeg конверторот.
        </p>
      </div>

      {/* Connected players table */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-900">
            Поврзани уреди во моментот ({allListeners.length})
          </h2>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {allListeners.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <Users className="w-8 h-8 text-slate-300 mx-auto mb-3" />
              <div className="text-sm font-medium text-slate-900">
                Моментално нема поврзани слушатели
              </div>
              <p className="mt-1 text-xs text-slate-500 max-w-md mx-auto">
                Штом REVO+ или друг плеер отвори MP3 линк, веднаш ќе се појави тука заедно со неговата IP адреса и сообраќајот.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                    <th className="py-3 px-5">Уред / Плеер</th>
                    <th className="py-3 px-4">Станица</th>
                    <th className="py-3 px-4">IP адреса</th>
                    <th className="py-3 px-4">Времетраење</th>
                    <th className="py-3 px-5 text-right">Пренесени податоци</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {allListeners.map((listener) => (
                    <tr key={listener.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-5">
                        <div className="font-medium text-slate-900 flex items-center gap-2">
                          <Radio className="w-3.5 h-3.5 text-[#047857] shrink-0" aria-hidden="true" />
                          {listener.deviceLabel}
                        </div>
                        {listener.userAgent && (
                          <div className="text-xs text-slate-400 font-mono truncate max-w-xs mt-0.5">
                            {listener.userAgent}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-slate-700">{listener.stationName}</td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-600 tabular-nums">
                        {listener.ip}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-600 tabular-nums">
                        {formatDuration(nowMs - listener.connectedAt)}
                      </td>
                      <td className="py-3 px-5 text-right font-mono text-xs text-slate-700 tabular-nums">
                        {formatBytes(listener.bytesSent)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      {/* Real-time event log */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-4">
          <h2 className="text-base font-semibold text-slate-900">
            Дневник на настани и реповезувања
          </h2>
          {events.length > 0 && (
            <button
              type="button"
              onClick={onClearEvents}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Исчисти дневник
            </button>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {events.length === 0 ? (
            <div className="px-6 py-10 text-center text-sm text-slate-500">
              Сè уште нема забележани настани.
            </div>
          ) : (
            <div className="divide-y divide-slate-200 max-h-[460px] overflow-y-auto">
              {events.map((evt) => {
                const level = getLevelLabel(evt.level);
                return (
                  <div
                    key={evt.id}
                    className="px-5 py-3 flex flex-col sm:flex-row sm:items-baseline gap-1 sm:gap-4 text-sm hover:bg-slate-50/70"
                  >
                    <span className="font-mono text-xs text-slate-400 tabular-nums shrink-0 w-18">
                      {formatClock(evt.timestamp)}
                    </span>
                    <span className={`text-xs font-medium shrink-0 w-28 ${level.color}`}>
                      {level.text}
                    </span>
                    <div className="text-slate-700 min-w-0 flex-1">
                      {evt.stationName && (
                        <span className="font-medium text-slate-900 mr-2">{evt.stationName}:</span>
                      )}
                      <span>{evt.message}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
