/* global URL, caches, fetch */
// Only cache public same-origin app files. Never store API responses or remote artwork.
const cacheName = 'animark-public-v2'
globalThis.addEventListener('install', () => {
  globalThis.skipWaiting?.()
})
globalThis.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== cacheName).map((k) => caches.delete(k))))
      .then(() => globalThis.clients?.claim?.()),
  )
})
globalThis.addEventListener('fetch', (event) => {
  const request = event.request
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== globalThis.location.origin) return
  const page =
    request.mode === 'navigate' &&
    /^\/(explore\/?|me\/?|u\/[^/]+\/?|works\/[^/]+\/?)?$/.test(url.pathname)
  if (!page && !/^\/(assets\/|data\/.*\.json$|icon\.svg$|manifest\.webmanifest$)/.test(url.pathname))
    return
  const key = page ? '/' : request
  event.respondWith(
    (async () => {
      const cache = await caches.open(cacheName)
      try {
        const response = await fetch(request)
        if (response.ok && !response.redirected)
          await cache.put(key, response.clone()).catch(() => {})
        return response
      } catch (error) {
        const cached = await cache.match(key)
        if (cached) return cached
        throw error
      }
    })(),
  )
})
