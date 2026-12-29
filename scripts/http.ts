import { setTimeout as sleep } from 'node:timers/promises'

// Each service is consumed serially. Reserve a new slot even on retries.
export function client(interval: number) {
  let next = 0
  return async function request<T>(url: string, options: RequestInit = {}): Promise<T> {
    const headers = new Headers(options.headers)
    headers.set('User-Agent', 'AniMarkDB/1.0 (+https://github.com/zakifuzi374-spec/animark-db)')
    if (!headers.has('Accept')) headers.set('Accept', 'application/json')
    for (let attempt = 0; ; attempt++) {
      await sleep(Math.max(0, next - Date.now()))
      next = Date.now() + interval
      let retryable = true
      try {
        const response = await fetch(url, { ...options, headers, signal: AbortSignal.timeout(65000) })
        if (response.ok) return await response.json() as T
        retryable = response.status === 429 || response.status >= 500 || response.status === 408
        const after = response.headers.get('Retry-After')
        if (after) {
          const until = /^\d+$/.test(after) ? Date.now() + Number(after) * 1000 : Date.parse(after)
          if (Number.isFinite(until)) next = Math.max(next, until)
        }
        throw new Error(new URL(url).hostname + ' HTTP ' + response.status)
      } catch (error) {
        if (!retryable || attempt >= 3) throw error
        next = Math.max(next, Date.now() + 2000 * 2 ** attempt)
      }
    }
  }
}
