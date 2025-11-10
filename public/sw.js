const CACHE_NAME = 'a-star-router-v2'; // Mude a versão para forçar a atualização!

// Arquivos que compõem o "esqueleto" do seu aplicativo.
const APP_SHELL_URLS = [
    '/',
    '/index.html',
    '/script.js',
    '/manifest.json',
    '/icons/icon-192x192.png',
    '/icons/icon-512x512.png',
    'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css',
    'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js'
];

// Instala o Service Worker e armazena o App Shell no cache.
self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME).then((cache) => {
            console.log('[SW] Caching App Shell');
            return cache.addAll(APP_SHELL_URLS);
        })
    );
});

// Limpa caches antigos quando uma nova versão do SW é ativada.
self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((cacheNames) => {
            return Promise.all(
                cacheNames.map((cacheName) => {
                    if (cacheName !== CACHE_NAME) {
                        console.log('[SW] Clearing old cache:', cacheName);
                        return caches.delete(cacheName);
                    }
                })
            );
        })
    );
});

// Intercepta requisições de rede.
self.addEventListener('fetch', (event) => {
    const { request } = event;

    // --- CORREÇÃO PRINCIPAL AQUI ---
    // 1. Se for uma chamada para a nossa API, ignore o cache e vá direto para a rede.
    if (request.url.includes('/api/find-road-path')) {
        // Não chame event.respondWith para deixar a requisição passar normalmente.
        return;
    }

    // 2. Para todas as outras requisições (assets do app), use a estratégia "Cache First".
    event.respondWith(
        caches.match(request).then((cachedResponse) => {
            // Se tivermos uma resposta no cache, retorne-a.
            if (cachedResponse) {
                return cachedResponse;
            }
            // Se não, vá para a rede.
            return fetch(request);
        })
    );
});
