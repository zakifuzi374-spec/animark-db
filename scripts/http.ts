import { setTimeout as sleep } from 'node:timers/promises'

export class NetworkLimitError extends Error {}

// Each service is consumed serially. Reserve a new slot even on retries.
export function client(interval: number, networkLimit = 3) {
  let failures = 0
  let next = 0
  return async function request<T>(url: string, options: RequestInit = {}): Promise<T> {
    if (failures >= networkLimit) throw new NetworkLimitError("Service unavailable for this run")
    const headers = new Headers(options.headers)
    headers.set('User-Agent', 'AniMarkDB/1.0 (+https://github.com/zakifuzi374-spec/animark-db)')
    if (!headers.has('Accept')) headers.set('Accept', 'application/json')
    for (let attempt = 0; ; attempt++) {
      await sleep(Math.max(0, next - Date.now()))
      next = Date.now() + interval
      let retryable = true
      let httpError = false
      try {
        const response = await fetch(url, { ...options, headers, signal: AbortSignal.timeout(65000) })
        if (response.ok) {
          const data = await response.json() as T
          failures = 0
          return data
        }
        httpError = true
        retryable = response.status === 429 || response.status >= 500 || response.status === 408
        const after = response.headers.get('Retry-After')
        if (after) {
          const until = /^\d+$/.test(after) ? Date.now() + Number(after) * 1000 : Date.parse(after)
          if (Number.isFinite(until)) next = Math.max(next, until)
        }
        throw new Error(new URL(url).hostname + ' HTTP ' + response.status)
      } catch (error) {
        // Count transport failures per attempt, including timeouts while reading the body.
        if (httpError || error instanceof SyntaxError) failures = 0
        else if (++failures >= networkLimit) {
          throw new NetworkLimitError(`${networkLimit} consecutive network errors or timeouts`, {cause:error})
        }
        if (!retryable || attempt >= 3) throw error
        next = Math.max(next, Date.now() + 2000 * 2 ** attempt)
      }
    }
  }
}
