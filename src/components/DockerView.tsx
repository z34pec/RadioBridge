import { useEffect, useState } from 'react';
import { Check, Copy, Download } from 'lucide-react';
import type { DockerFilesResponse } from '../types.ts';
import { safeDownloadText } from '../utils/format.ts';

interface DockerViewProps {
  onCopy: (text: string, label: string) => void;
}

export function DockerView({ onCopy }: DockerViewProps) {
  const [files, setFiles] = useState<DockerFilesResponse | null>(null);
  const [activeFile, setActiveFile] = useState<'compose' | 'dockerfile'>('compose');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    fetch('/api/docker-files')
      .then((res) => res.json())
      .then((data: DockerFilesResponse) => setFiles(data))
      .catch(() => {
        // leave empty state gracefully
      });
  }, []);

  const currentContent =
    activeFile === 'compose' ? files?.dockerCompose || '' : files?.dockerfile || '';
  const currentFilename = activeFile === 'compose' ? 'docker-compose.yml' : 'Dockerfile';

  const handleCopy = () => {
    if (!currentContent) return;
    onCopy(currentContent, `Копиран ${currentFilename}`);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900">
          Docker Compose за OMV 8
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Готов <span className="font-mono text-xs">docker-compose.yml</span> и <span className="font-mono text-xs">Dockerfile</span> со вграден ffmpeg за порта <span className="font-mono text-xs">8123</span>.
        </p>
      </div>

      {/* Step-by-step OMV 8 deployment */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <h2 className="text-base font-semibold text-slate-900">
          Упатство за подигање на OpenMediaVault 8
        </h2>
        <ol className="list-decimal list-inside space-y-2.5 text-sm text-slate-700 leading-relaxed">
          <li>
            Копирајте ги датотеките од проектот во папка на вашиот OMV 8 сервер (пример:{' '}
            <code className="text-xs font-mono bg-slate-100 px-1.5 py-0.5 rounded">
              /srv/dev-disk-by-uuid-.../appdata/radiobridge
            </code>
            ).
          </li>
          <li>
            Во OMV 8 отворете <strong>Services → Compose → Files → Add</strong> и внесете ја содржината на <code className="text-xs font-mono bg-slate-100 px-1.5 py-0.5 rounded">docker-compose.yml</code>.
          </li>
          <li>
            Активирајте <strong>Build / Pull</strong> и потоа <strong>Up</strong>. Контејнерот автоматски ќе инсталира лесен <code className="text-xs font-mono bg-slate-100 px-1.5 py-0.5 rounded">ffmpeg</code> (Alpine Linux) и ќе ги зачувува сите станици во <code className="text-xs font-mono bg-slate-100 px-1.5 py-0.5 rounded">./data</code>.
          </li>
          <li>
            Отворете го графичкиот интерфејс на <code className="text-xs font-mono bg-slate-100 px-1.5 py-0.5 rounded">http://&lt;OMV-IP&gt;:8123</code> и во табот <strong>Плејлисти</strong> внесете ја истата адреса за REVO+ линковите.
          </li>
        </ol>
      </section>

      {/* File viewer */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 sm:px-6 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-slate-50/70">
          <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
            <button
              type="button"
              onClick={() => setActiveFile('compose')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                activeFile === 'compose'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              docker-compose.yml
            </button>
            <button
              type="button"
              onClick={() => setActiveFile('dockerfile')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                activeFile === 'dockerfile'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Dockerfile
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopy}
              disabled={!currentContent}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              {copied ? (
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
            <button
              type="button"
              onClick={() => safeDownloadText(currentFilename, currentContent)}
              disabled={!currentContent}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              Преземи
            </button>
          </div>
        </div>

        <pre className="p-5 sm:p-6 overflow-x-auto text-xs sm:text-[13px] leading-relaxed font-mono text-slate-800 bg-slate-50">
          <code>
            {currentContent || 'Се вчитува содржината на датотеката...'}
          </code>
        </pre>
      </section>

      {/* Quick summary specs */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="p-5 bg-white border border-slate-200 rounded-xl">
          <div className="text-xs font-medium text-slate-500">Мрежна порта</div>
          <div className="mt-1 text-lg font-semibold font-mono text-slate-900 tabular-nums">8123 / TCP</div>
          <p className="mt-1 text-xs text-slate-500">
            Веб интерфејс, API и MP3 стримови работат на истата порта.
          </p>
        </div>
        <div className="p-5 bg-white border border-slate-200 rounded-xl">
          <div className="text-xs font-medium text-slate-500">Постојани податоци</div>
          <div className="mt-1 text-lg font-semibold font-mono text-slate-900">./data:/app/data</div>
          <p className="mt-1 text-xs text-slate-500">
            Станиците и поставките се зачувуваат при ажурирање на контејнерот.
          </p>
        </div>
        <div className="p-5 bg-white border border-slate-200 rounded-xl">
          <div className="text-xs font-medium text-slate-500">Штедење ресурси</div>
          <div className="mt-1 text-lg font-semibold font-mono text-slate-900 tabular-nums">512 MB max</div>
          <p className="mt-1 text-xs text-slate-500">
            Еден ffmpeg процес по станица + автоматско гасење по 30 мин.
          </p>
        </div>
      </section>
    </div>
  );
}
