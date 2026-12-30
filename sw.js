const CACHE_PREFIX = 'dinamica-uterina-';
const CACHE_NAME = 'dinamica-uterina-v4';

const PRECACHE_ASSETS = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './manifest.json',
  './js/timer.js',
  './js/wakelock.js',
  './js/audio.js',
  './js/report.js',
  './js/storage.js',
  './js/chart.js',
  './assets/keepawake.mp4',
  './icons/apple-touch-icon.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
];

/**
 * Converte uma resposta 200 completa em 206 Partial Content para suportar
 * requisições Byte-Range do Safari no iOS ao reproduzir keepawake.mp4.
 */
async function buildRangeResponse(request, fullResponse) {
  const rangeHeader = request.headers.get('range');
  if (!rangeHeader || !fullResponse) {
    return fullResponse;
  }

  const bytesMatch = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
  if (!bytesMatch) {
    return fullResponse;
  }

  const buffer = await fullResponse.arrayBuffer();
  const total = buffer.byteLength;
  const startRaw = bytesMatch[1];
  const endRaw = bytesMatch[2];

  let start;
  let end;
  if (startRaw === '' && endRaw !== '') {
    // Suffix byte range: bytes=-N
    const suffix = Number(endRaw);
    start = Math.max(0, total - suffix);
    end = total - 1;
  } else {
    start = startRaw === '' ? 0 : Number(startRaw);
    end = endRaw === '' ? total - 1 : Math.min(Number(endRaw), total - 1);
  }

  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    start < 0 ||
    start >= total ||
    end < start
  ) {
    return new Response(null, {
      status: 416,
      statusText: 'Range Not Satisfiable',
      headers: { 'Content-Range': `bytes */${total}` },
    });
  }

  const chunk = buffer.slice(start, end + 1);
  const contentType = fullResponse.headers.get('content-type') || 'video/mp4';

  return new Response(chunk, {
    status: 206,
    statusText: 'Partial Content',
    headers: {
      'Content-Type': contentType,
      'Content-Range': `bytes ${start}-${end}/${total}`,
      'Content-Length': String(chunk.byteLength),
      'Accept-Ranges': 'bytes',
    },
  });
}

async function resolveFullAsset(request) {
  const cached = await caches.match(request);
  if (cached) {
    return cached;
  }
  // Para vídeos/assets em cache sem query string, tenta URL limpa apenas quando não há search
  const url = new URL(request.url);
  if (!url.search) {
    const cleanCached = await caches.match(url.pathname);
    if (cleanCached) return cleanCached;
  }
  const networkResp = await fetch(request);
  if (networkResp && networkResp.status === 200 && networkResp.type === 'basic') {
    const clone = networkResp.clone();
    caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
  }
  return networkResp;
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        cache.addAll(PRECACHE_ASSETS.map((url) => new Request(url, { cache: 'reload' })))
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.map((key) => {
            // Remove apenas caches antigos deste app, preservando outros apps em github.io
            if (key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME) {
              return caches.delete(key);
            }
            return Promise.resolve();
          })
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Suporte correto a Range (206 Partial Content) exigido pelo Safari iOS para <video>
  if (request.headers.has('range')) {
    event.respondWith(
      (async () => {
        try {
          const cleanReq = new Request(url.href, { method: 'GET' });
          const fullResp = await resolveFullAsset(cleanReq);
          if (fullResp && fullResp.status === 200) {
            return await buildRangeResponse(request, fullResp);
          }
          return fullResp;
        } catch {
          return new Response('', { status: 503, statusText: 'Offline' });
        }
      })()
    );
    return;
  }

  event.respondWith(
    (async () => {
      const cached = await caches.match(request);
      if (cached) {
        return cached;
      }

      if (request.mode === 'navigate') {
        const shell = (await caches.match('./index.html')) || (await caches.match('./'));
        if (shell) {
          return shell;
        }
      }

      try {
        const response = await fetch(request);
        if (response && response.ok && response.type === 'basic') {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
        }
        return response;
      } catch {
        if (request.mode === 'navigate') {
          return (
            (await caches.match('./index.html')) ||
            (await caches.match('./')) ||
            new Response('Offline', { status: 503, statusText: 'Offline' })
          );
        }
        return new Response('', { status: 503, statusText: 'Offline' });
      }
    })()
  );
});
