# RadioBridge — M3U8 во MP3 Стриминг Мост за OMV 8 и REVO+

**[Македонски](#македонски) · [English](#english)**

---

## Македонски

**RadioBridge** е self-hosted веб апликација наменета да работи под **Docker Compose** на **OpenMediaVault 8 (OMV 8)** (порта **8123**). Нејзината цел е да ги претвора модерните интернет радио стримови (**HLS / M3U8**) во класичен **MP3** формат (`audio/mpeg`) во реално време користејќи `ffmpeg`, за да можат без проблем да се слушаат на постари хардверски интернет радио плеери како **REVO+**, Frontier Silicon, Pure, Squeezebox, Winamp, VLC, Kodi и други.

---

## Како работи програмот

```
[M3U8 / HLS радио извор]
          │
          ▼  (се стартува САМО кога има слушател)
     [ffmpeg]  ──►  libmp3lame (64–320 kbps, 22.05 / 44.1 / 48 kHz, Стерео/Моно)
          │
          ▼  (еден процес по станица — fan-out кон сите слушатели)
[RadioBridge Express сервер :8123]
          ├──► /stream/<stanica>.mp3   (полн линк)
          ├──► /s/<code>               (краток линк без пренасочување)
          ├──► /<code>.mp3             (краток MP3 линк)
          └──► /api/events             (SSE статус во реално време кон веб UI)
```

1. **Конверзија на барање (On-Demand)**  
   Кога ниеден плеер не слуша одредена станица, процесот `ffmpeg` **не работи** и не зафаќа CPU или RAM на серверот. Дури и кога хардверските радија испраќаат `HEAD` проверка за да го проверат форматот (`audio/mpeg`), серверот одговара веднаш без да стартува транскодирање.

2. **Детекција на слушатели во реално време**  
   Апликацијата користи **Server-Sent Events (SSE)** за моментално да прикаже:
   - дали до некој линк е пристапено и колку уреди се поврзани;
   - тип на плеер (препознава `REVO+ / Frontier Silicon`, `VLC`, `Kodi`, `mpv`, прелистувач и др.), IP адреса, времетраење и пренесени податоци;
   - тековен битрејт (`kbps`), статус на процесот и одбројување до автоматско гасење.

3. **Споделен процес (Fan-out)**  
   Ако повеќе уреди истовремено ја слушаат истата станица (на пример REVO+ во кујна и прелистувач за тест), се извршува само **еден** `ffmpeg` процес, а излезниот MP3 поток се дистрибуира до сите поврзани клиенти.

4. **Автоматско гасење по 30 минути неактивност**  
   Кога последниот слушател ќе се исклучи, започнува одбројување (стандардно **30 минути**, конфигурабилно од 1 до 240 минути). Ако во тој период плеерот повторно се поврзе, стримот продолжува веднаш без чекање. По истекот на тајмерот, `ffmpeg` автоматски се гаси (`SIGTERM`, со `SIGKILL` резерва). По желба, во табот **Плејлисти** може да се вклучи и опцијата за **веднашно гасење** штом нема слушатели.

5. **Автоматско реповезување без прекин**  
   Доколку изворниот M3U8 линк се прекине, замрзне (нема нови податоци >22 секунди) или врати привремена мрежна грешка:
   - HTTP врската кон **REVO+ / плеерот останува отворена**;
   - `ffmpeg` автоматски се реповезува со експоненцијална пауза (`1s → 2s → 4s → до макс. 10s`);
   - штом сигналот се врати, аудио емитувањето продолжува без рачна интервенција.

6. **Кратки линкови за лесно внесување во плеер**  
   За да не мора да пишувате долги адреси преку копчињата на самото радио, секоја станица може да добие краток код (пример `1`, `2`, `fip`, 1–8 мали латинични букви или бројки). Кратките линкови стримаат **директно со `200 OK` (без HTTP redirect)** за целосна компатибилност со постарите чипови.

---

## Веб интерфејс (4 таба)

- **Станици** — преглед на активни процеси, поврзани слушатели, тајмер за неактивност и број на реповезувања. Овозможува додавање/уредување/бришење станици, филтрирање, копирање на полн и краток линк, креирање краток линк со еден клик, директно тест-слушање во прелистувач, рачно реповезување и запирање на еден или сите процеси.
- **Слушатели** — табела во реално време со сите моментално поврзани уреди (IP адреса, плеер, станица, времетраење, MB) и дневник на настани од `ffmpeg`.
- **Плејлисти** — преземање готови листи (`.pls`, `.m3u`, `.opml`) со прекинувач за полни или кратки линкови (`?short=1`), како и поставки за основна LAN адреса на OMV 8, тајмер за неактивност, автоматско реповезување и стандарден MP3 профил.
- **Docker & OMV 8** — приказ, копирање и преземање на актуелните `docker-compose.yml` и `Dockerfile` со чекори за подигање на OpenMediaVault 8.

---

## Инсталација на OpenMediaVault 8 (Docker Compose)

1. Копирајте ги датотеките од проектот во папка на вашиот OMV 8 сервер, на пример:
   ```text
   /srv/dev-disk-by-uuid-.../appdata/radiobridge
   ```
2. Во **OMV 8 Web UI** отворете **Services → Compose → Files → Add**.
3. Внесете ја содржината од `docker-compose.yml` (или посочете ја патеката до папката).
4. Кликнете **Save**, потоа **Build / Pull** и **Up**.
5. Отворете го интерфејсот во прелистувач:
   ```text
   http://<IP-НА-OMV-8>:8123
   ```

Станиците и поставките се зачувуваат во `./data:/app/data` (`stations.json` и `settings.json`) и остануваат недопрени при рестартирање или ажурирање на контејнерот. Контејнерот има вграден `healthcheck` на `/api/health` и ограничување на меморија (`512m`).

---

## Формати на линкови и плејлисти

Заменете `192.168.1.50` со IP адресата на вашиот OMV 8 сервер (се поставува во табот **Плејлисти**):

| Намена | URL пример |
|---|---|
| Полн MP3 стрим | `http://192.168.1.50:8123/stream/bbc-3.mp3` |
| Краток линк | `http://192.168.1.50:8123/s/1` |
| Краток MP3 линк | `http://192.168.1.50:8123/1.mp3` |
| PLS плејлиста (REVO+) | `http://192.168.1.50:8123/playlist.pls` |
| PLS со кратки линкови | `http://192.168.1.50:8123/playlist.pls?short=1` |
| M3U плејлиста (VLC/Kodi) | `http://192.168.1.50:8123/playlist.m3u` |
| M3U со кратки линкови | `http://192.168.1.50:8123/playlist.m3u?short=1` |
| OPML именик | `http://192.168.1.50:8123/stations.opml` |

---

## Конфигурација (Environment променливи)

Сите опции се поставуваат во `docker-compose.yml` (или `.env`):

| Променлива | Стандардно | Опис |
|---|---|---|
| `PORT` | `8123` (во Docker) | Порта за веб интерфејсот, API и MP3 стримовите |
| `HOST` | `0.0.0.0` | Мрежен интерфејс за слушање |
| `DATA_DIR` | `/app/data` | Директориум за трајно зачувување на `stations.json` и `settings.json` |
| `INACTIVITY_TIMEOUT_MINUTES` | `30` | Време до автоматско гасење на `ffmpeg` без слушатели (во минути) |
| `PUBLIC_BASE_URL` | *(празно)* | Фиксна LAN адреса за генерираните линкови (пример `http://192.168.1.50:8123`) |
| `ALLOW_PRIVATE_STREAMS` | `false` | Поставете `true` само ако користите локален LAN Icecast/HLS извор |
| `TZ` | `Europe/Skopje` | Временска зона за логовите и приказот на време |

---

## Главни API рути

- `GET /api/health` — проверка на состојбата за Docker healthcheck.
- `GET /api/state` — моментален преглед на станици, слушатели, поставки и сервер.
- `GET /api/events` — SSE поток за промени во реално време.
- `POST /api/stations` · `PUT /api/stations/:id` · `DELETE /api/stations/:id` — управување со станици.
- `POST /api/stations/:id/short-link` — креирање, промена или бришење краток код.
- `POST /api/stations/:id/reconnect` — присилно реповезување на `ffmpeg` без прекинување на слушателите.
- `POST /api/stations/:id/stop` · `POST /api/actions/stop-all` — моментално запирање на процеси.
- `PUT /api/settings` — зачувување на поставките.
- `GET /api/docker-files` — враќање на содржината од `docker-compose.yml` и `Dockerfile`.

---

## Безбедност и стабилност

- `ffmpeg` се извршува директно преку `spawn(..., { shell: false })` со строго валидирани вредности за битрејт (`64–320 kbps`), фреквенција (`22.05 / 44.1 / 48 kHz`) и канали (`1 / 2`).
- Изворните линкови се ограничени само на `http://` и `https://`, без вградени лозинки, и стандардно се блокираат локални/приватни адреси (`localhost`, `127.0.0.1`, `192.168.x.x`, `10.x.x.x`, `169.254.x.x`) освен ако експлицитно не е вклучено `ALLOW_PRIVATE_STREAMS=true`.
- Податоците во `./data` се запишуваат атомично преку привремена датотека за да не се оштетат при ненадеен прекин на струја.
- Во Docker контејнерот апликацијата работи под не-root корисник (`radiobridge`).

---

## Брзо решавање проблеми

- **Плеерот не го пушта линкот**: проверете дали е поставена точната IP адреса на OMV 8 во табот **Плејлисти**, дали портата `8123` е отворена во firewall и обидете се со краткиот линк `/s/1` или `/1.mp3`.
- **Нема звук при тест во прелистувач**: проверете го статусот и последните пораки во табот **Слушатели** (дневник на настани) за да видите дали изворниот M3U8 линк е достапен.
- **Локален радио сервер во домашната мрежа е блокиран**: во `docker-compose.yml` сменете `ALLOW_PRIVATE_STREAMS=true` и рестартирајте го контејнерот.

---

## English

# RadioBridge — M3U8 to MP3 Streaming Bridge for OMV 8 and REVO+

**RadioBridge** is a self-hosted web application designed to run under **Docker Compose** on **OpenMediaVault 8 (OMV 8)** (port **8123**). It converts modern internet radio streams (**HLS / M3U8**) into classic **MP3** (`audio/mpeg`) in real time using `ffmpeg`, allowing older hardware internet radio players such as **REVO+**, Frontier Silicon, Pure, Squeezebox, Winamp, VLC, Kodi, and similar devices to play them reliably.

---

### How the Program Works

```
[M3U8 / HLS Radio Source]
          │
          ▼  (starts ONLY when a listener connects)
     [ffmpeg]  ──►  libmp3lame (64–320 kbps, 22.05 / 44.1 / 48 kHz, Stereo/Mono)
          │
          ▼  (one process per station — fan-out to all listeners)
[RadioBridge Express Server :8123]
          ├──► /stream/<station>.mp3   (full link)
          ├──► /s/<code>               (short link without redirect)
          ├──► /<code>.mp3             (short MP3 link)
          └──► /api/events             (real-time SSE updates to web UI)
```

1. **On-Demand Transcoding**  
   When no player is listening to a station, `ffmpeg` **does not run**, consuming zero CPU and RAM on the server. When hardware radios send `HEAD` probes to check the format (`audio/mpeg`), the server responds immediately without spawning a transcoder.

2. **Real-Time Listener Detection**  
   Using **Server-Sent Events (SSE)**, the interface instantly shows:
   - whether a stream link is currently being accessed and how many players are connected;
   - player type detection (`REVO+ / Frontier Silicon`, `VLC`, `Kodi`, `mpv`, web browser, etc.), IP address, connection duration, and bytes transferred;
   - live bitrate (`kbps`), process status, and countdown to automatic shutdown.

3. **Shared Process (Fan-out)**  
   If multiple devices listen to the same station simultaneously (for example, a REVO+ in the kitchen and a browser test), only **one** `ffmpeg` instance runs and its MP3 output is broadcast to every connected client.

4. **Automatic Shutdown After 30 Minutes of Inactivity**  
   When the last listener disconnects, an inactivity countdown begins (default **30 minutes**, configurable from 1 to 240 minutes). If a player reconnects before the timer expires, playback resumes immediately without cold-start buffering. Once the timer reaches zero, `ffmpeg` shuts down automatically (`SIGTERM`, with `SIGKILL` fallback). You can also enable **immediate stop on disconnect** in the **Плејлисти** (Playlists) tab for maximum resource savings.

5. **Seamless Auto-Reconnect**  
   If the upstream M3U8 stream drops, stalls (no data for >22 seconds), or returns a temporary network error:
   - the HTTP connection to **REVO+ / the player stays open**;
   - `ffmpeg` automatically reconnects using exponential backoff (`1s → 2s → 4s → up to 10s`);
   - as soon as audio resumes, playback continues seamlessly without manual intervention.

6. **Short Links for Easy Entry on Players**  
   To avoid typing long URLs using a radio's keypad or rotary knob, every station can be assigned a short code (such as `1`, `2`, `fip`, 1–8 lowercase alphanumeric characters). Short links stream **directly with `200 OK` (no HTTP redirect)** for full compatibility with older hardware firmware.

---

### Web Interface (4 Tabs)

- **Станици (Stations)** — Live overview of active processes, connected listeners, inactivity timer, and reconnect count. Add/edit/delete stations, filter/search, copy full or short links, generate a short link in one click, preview audio directly in the browser, force reconnect, or stop one/all processes.
- **Слушатели (Listeners)** — Real-time table of all connected devices (IP address, player, station, duration, MB) plus a live `ffmpeg` event log.
- **Плејлисти (Playlists)** — Download ready-to-use `.pls`, `.m3u`, and `.opml` playlists with a toggle for full or short URLs (`?short=1`), configure the OMV 8 LAN base URL, inactivity timeout, auto-reconnect settings, and default MP3 audio profile.
- **Docker & OMV 8** — View, copy, and download the actual `docker-compose.yml` and `Dockerfile` along with step-by-step OpenMediaVault 8 deployment instructions.

---

### Deployment on OpenMediaVault 8 (Docker Compose)

1. Copy the project files to a folder on your OMV 8 server, for example:
   ```text
   /srv/dev-disk-by-uuid-.../appdata/radiobridge
   ```
2. In the **OMV 8 Web UI**, go to **Services → Compose → Files → Add**.
3. Paste the contents of `docker-compose.yml` (or point to the project directory).
4. Click **Save**, then **Build / Pull**, and **Up**.
5. Open the web interface in your browser:
   ```text
   http://<OMV-8-IP>:8123
   ```

Stations and settings persist in `./data:/app/data` (`stations.json` and `settings.json`) across container restarts and updates. The container includes a built-in `healthcheck` at `/api/health` and a memory limit (`512m`).

---

### Stream & Playlist URL Formats

Replace `192.168.1.50` with your OMV 8 server's LAN IP address (configured in the **Плејлисти** tab):

| Purpose | Example URL |
|---|---|
| Full MP3 stream | `http://192.168.1.50:8123/stream/bbc-3.mp3` |
| Short link | `http://192.168.1.50:8123/s/1` |
| Short MP3 link | `http://192.168.1.50:8123/1.mp3` |
| PLS playlist (REVO+) | `http://192.168.1.50:8123/playlist.pls` |
| PLS with short links | `http://192.168.1.50:8123/playlist.pls?short=1` |
| M3U playlist (VLC/Kodi) | `http://192.168.1.50:8123/playlist.m3u` |
| M3U with short links | `http://192.168.1.50:8123/playlist.m3u?short=1` |
| OPML directory | `http://192.168.1.50:8123/stations.opml` |

---

### Configuration (Environment Variables)

Set these in `docker-compose.yml` (or `.env`):

| Variable | Default | Description |
|---|---|---|
| `PORT` | `8123` (in Docker) | Port for the web UI, API, and MP3 streams |
| `HOST` | `0.0.0.0` | Network interface to bind to |
| `DATA_DIR` | `/app/data` | Persistent directory for `stations.json` and `settings.json` |
| `INACTIVITY_TIMEOUT_MINUTES` | `30` | Minutes of zero listeners before stopping `ffmpeg` |
| `PUBLIC_BASE_URL` | *(empty)* | Fixed LAN base URL for generated links (e.g. `http://192.168.1.50:8123`) |
| `ALLOW_PRIVATE_STREAMS` | `false` | Set to `true` only if streaming from local LAN Icecast/HLS sources |
| `TZ` | `Europe/Skopje` | Timezone for logs and timestamps |

---

### Key API Endpoints

- `GET /api/health` — Docker healthcheck status.
- `GET /api/state` — Full snapshot of stations, listeners, settings, and server info.
- `GET /api/events` — Real-time SSE event stream.
- `POST /api/stations` · `PUT /api/stations/:id` · `DELETE /api/stations/:id` — Station management.
- `POST /api/stations/:id/short-link` — Create, update, or clear a station's short code.
- `POST /api/stations/:id/reconnect` — Force `ffmpeg` reconnect without dropping listeners.
- `POST /api/stations/:id/stop` · `POST /api/actions/stop-all` — Immediately stop running processes.
- `PUT /api/settings` — Save application settings.
- `GET /api/docker-files` — Returns `docker-compose.yml` and `Dockerfile` contents.

---

### Security & Reliability

- `ffmpeg` is spawned directly via `spawn(..., { shell: false })` with allowlisted audio values for bitrate (`64–320 kbps`), sample rate (`22.05 / 44.1 / 48 kHz`), and channels (`1 / 2`).
- Source URLs are restricted to `http://` and `https://` without embedded credentials, and loopback/private/link-local addresses (`localhost`, `127.0.0.1`, `192.168.x.x`, `10.x.x.x`, `169.254.x.x`) are blocked by default unless `ALLOW_PRIVATE_STREAMS=true` is explicitly enabled.
- Data files in `./data` are written atomically via temporary file rename to prevent corruption during power loss.
- The Docker container runs as a non-root user (`radiobridge`).

---

### Troubleshooting

- **Player fails to open the link**: Confirm the OMV 8 LAN IP is set in the **Плејлисти** tab, verify port `8123` is open in your firewall, and try the short link `/s/1` or `/1.mp3`.
- **No audio during browser preview**: Check the station status and recent log entries in the **Слушатели** tab to verify the upstream M3U8 URL is reachable.
- **Local LAN radio server is blocked**: Set `ALLOW_PRIVATE_STREAMS=true` in `docker-compose.yml` and restart the container.
