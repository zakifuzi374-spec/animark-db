export type StreamingPlatform = {
  id: 'prime' | 'netflix' | 'danime' | 'dmmtv' | 'unext' | 'abema' | 'disney' | 'hulu'
  name: string
  shortName: string
  badge: string
  color: string
  match: RegExp
  buildUrl: (query: string) => string
}

export type PlatformId = StreamingPlatform['id']

export function cleanPlatformQuery(title: string) {
  return (
    title
      .replace(/[（(][^）)]*(?:第\d+期|Season\s*\d+|クール|編|Part\s*\d+|続編)[^）)]*[）)]/gi, '')
      .replace(/\s+(?:Season\s*\d+|Part\s*\d+)$/i, '')
      .trim() || title.trim()
  )
}

export const STREAMING_PLATFORMS: readonly StreamingPlatform[] = [
  {
    id: 'prime',
    name: 'Prime Video',
    shortName: 'Prime',
    badge: 'P',
    color: '#00A8E1',
    match: /prime|amazon|アマゾン/i,
    buildUrl: (q) => `https://www.amazon.co.jp/s?k=${encodeURIComponent(q)}&i=instant-video`,
  },
  {
    id: 'netflix',
    name: 'Netflix',
    shortName: 'Netflix',
    badge: 'N',
    color: '#E50914',
    match: /netflix|ネットフリックス/i,
    buildUrl: (q) => `https://www.netflix.com/search?q=${encodeURIComponent(q)}`,
  },
  {
    id: 'danime',
    name: 'dアニメストア',
    shortName: 'dアニメ',
    badge: 'd',
    color: '#EB5528',
    match: /dアニメ|danime/i,
    buildUrl: (q) =>
      `https://animestore.docomo.ne.jp/animestore/sch_pc?searchKey=${encodeURIComponent(q)}`,
  },
  {
    id: 'dmmtv',
    name: 'DMM TV',
    shortName: 'DMM TV',
    badge: 'D',
    color: '#FF3366',
    match: /dmm/i,
    buildUrl: (q) => `https://tv.dmm.com/vod/list/?keyword=${encodeURIComponent(q)}`,
  },
  {
    id: 'unext',
    name: 'U-NEXT',
    shortName: 'U-NEXT',
    badge: 'U',
    color: '#00B4D8',
    match: /u-?next/i,
    buildUrl: (q) => `https://video.unext.jp/freeword?query=${encodeURIComponent(q)}`,
  },
  {
    id: 'abema',
    name: 'ABEMA',
    shortName: 'ABEMA',
    badge: 'A',
    color: '#00C853',
    match: /abema|アベマ/i,
    buildUrl: (q) => `https://abema.tv/search?q=${encodeURIComponent(q)}`,
  },
  {
    id: 'disney',
    name: 'Disney+',
    shortName: 'Disney+',
    badge: 'D+',
    color: '#2563EB',
    match: /disney|ディズニー/i,
    buildUrl: (q) => `https://www.disneyplus.com/ja-jp/search?q=${encodeURIComponent(q)}`,
  },
  {
    id: 'hulu',
    name: 'Hulu',
    shortName: 'Hulu',
    badge: 'H',
    color: '#1CE783',
    match: /hulu|フールー/i,
    buildUrl: (q) => `https://www.hulu.jp/search?q=${encodeURIComponent(q)}`,
  },
] as const

const PLATFORM_MAP = new Map<string, StreamingPlatform>(
  STREAMING_PLATFORMS.map((p) => [p.id, p]),
)

export function getPlatform(id: string): StreamingPlatform | undefined {
  return PLATFORM_MAP.get(id)
}

export function sanitizePlatforms(raw: unknown): PlatformId[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<PlatformId>()
  const out: PlatformId[] = []
  for (const item of raw) {
    if (typeof item === 'string' && PLATFORM_MAP.has(item)) {
      const id = item as PlatformId
      if (!seen.has(id)) {
        seen.add(id)
        out.push(id)
      }
    }
  }
  return out
}

export function platformWatchUrl(
  id: PlatformId,
  title: string,
  directLinks?: { service_name: string; url: string }[],
) {
  const plat = PLATFORM_MAP.get(id)
  if (!plat) return ''
  const matched = directLinks?.find(
    (s) =>
      plat.match.test(s.service_name) &&
      /^https?:\/\//i.test(s.url) &&
      !s.url.includes('example.invalid'),
  )
  if (matched) return matched.url
  return plat.buildUrl(cleanPlatformQuery(title))
}
