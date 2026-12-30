const CACHE_PREFIX = 'avatar-app-shell-';
const CACHE_NAME = `${CACHE_PREFIX}v3`;
const APP_SHELL = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/offline.html',
  '/icons/avatar-icon.svg',
];

const KEPT_FILE = { ignoreVary: true };

async function precacheAppShell() {
  const cache = await caches.open(CACHE_NAME);
  await cache.addAll(APP_SHELL);

  const indexResponse = await fetch('/index.html', { cache: 'no-store' });
  if (!isCacheableResponse(indexResponse)) return;
  const html = await indexResponse.text();
  const assetPaths = Array.from(
    html.matchAll(/(?:src|href)=["'](\/assets\/[^"']+)["']/g),
    (match) => match[1],
  );
  if (assetPaths.length > 0) await cache.addAll([...new Set(assetPaths)]);
  await cacheEveryBuiltFile(cache, assetPaths);
}

async function cacheEveryBuiltFile(cache, alreadyNamed = []) {
  try {
    const manifest = await fetch('/asset-manifest.json', { cache: 'no-store' });
    if (!isCacheableResponse(manifest)) return;
    const { files } = await manifest.json();
    const current = new Set((files || []).filter((f) => typeof f === 'string' && f.startsWith('/assets/')));
    if (!current.size) return;
    alreadyNamed.forEach((f) => current.add(f));
    for (const file of current) {
      if (await cache.match(file, KEPT_FILE)) continue;
      try { await cache.add(file); } catch {  }
    }
    for (const request of await cache.keys()) {
      const { pathname } = new URL(request.url);
      if (pathname.startsWith('/assets/') && !current.has(pathname)) await cache.delete(request);
    }
  } catch {  }
}

async function refreshKeptFiles() {
  const cache = await caches.open(CACHE_NAME);
  try {
    const index = await fetch('/index.html', { cache: 'no-store' });
    if (isCacheableResponse(index)) await cache.put('/index.html', index.clone());
  } catch {  }
  await cacheEveryBuiltFile(cache);
}

self.addEventListener('install', (event) => {
  event.waitUntil(precacheAppShell());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
          .map((key) => caches.delete(key)),
      ))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING' || event.data?.type === 'SKIP_WAITING') self.skipWaiting();
  if (event.data === 'PRECACHE') event.waitUntil(refreshKeptFiles());
});

function isCacheableResponse(response) {
  return response && response.ok && response.type === 'basic';
}

function isStaticAsset(request, url) {
  return request.destination === 'script'
    || request.destination === 'style'
    || request.destination === 'image'
    || request.destination === 'font'
    || url.pathname.startsWith('/assets/')
    || url.pathname.startsWith('/icons/')
    || url.pathname === '/manifest.webmanifest';
}

const NAVIGATION_WAIT_MS = 6000;

async function networkFirstNavigation(request) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const response = await Promise.race([
      fetch(request),
      new Promise((resolve) => setTimeout(async () => {
        const saved = (await cache.match('/index.html')) || (await cache.match('/'));
        if (saved) resolve(saved);
      }, NAVIGATION_WAIT_MS)),
    ]);
    if (isCacheableResponse(response)) await cache.put('/index.html', response.clone());
    return response;
  } catch {
    return (await cache.match('/index.html'))
      || (await cache.match('/'))
      || (await cache.match('/offline.html'))
      || Response.error();
  }
}

async function cacheFirstStatic(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request, KEPT_FILE);
  if (cached) return cached;

  try {
    const response = await fetch(request);
    if (isCacheableResponse(response)) await cache.put(request, response.clone());
    return response;
  } catch (err) {
    if (request.destination === 'image') return Response.error();
    throw err;
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || request.headers.has('Authorization')) return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api')) return;
  if (url.pathname.startsWith('/f/') || url.pathname.startsWith('/downloads/')) return;

  if (request.mode === 'navigate') {
    event.respondWith(networkFirstNavigation(request));
    return;
  }

  if (isStaticAsset(request, url)) {
    event.respondWith(cacheFirstStatic(request));
  }
});
