import { readFileSync, writeFileSync } from 'node:fs'
import { build } from './build-static-json.ts'
import type { Work } from './work.ts'

const LIMIT = Number(process.env.LIMIT || 400)
const DELAY_MS = Number(process.env.DELAY_MS || 1050)
const SAVE_EVERY = 100

const HIGHLIGHTS = [
  '葬送のフリーレン',
  '薬屋のひとりごと',
  'ダンダダン',
  'チェンソーマン',
  '鬼滅の刃',
  'SPY×FAMILY',
  'ぼっち・ざ・ろっく',
  '呪術廻戦',
  'ブルーロック',
  '【推しの子】',
]

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function fetchJikanPoster(malId: number): Promise<string | null> {
  let backoff = 1500
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const res = await fetch(`https://api.jikan.moe/v4/anime/${malId}`, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(12000),
      })
      if (res.status === 429 || res.status >= 500) {
        await sleep(backoff)
        backoff = Math.min(backoff * 2, 12000)
        continue
      }
      if (!res.ok) return null
      const json = (await res.json()) as {
        data?: { images?: { jpg?: { large_image_url?: string; image_url?: string } } }
      }
      const url =
        json.data?.images?.jpg?.large_image_url || json.data?.images?.jpg?.image_url || null
      if (!url || /questionmark|icon-banned|qm_50/i.test(url)) return null
      return url
    } catch {
      await sleep(backoff)
      backoff = Math.min(backoff * 2, 12000)
    }
  }
  return null
}

function saveWorks(works: Work[]) {
  writeFileSync(
    'data/works.json',
    '[\n' + works.map((w) => JSON.stringify(w)).join(',\n') + '\n]\n',
  )
}

async function main() {
  const works: Work[] = JSON.parse(readFileSync('data/works.json', 'utf8'))
  const isHighlight = (w: Work) => HIGHLIGHTS.some((h) => w.title_ja.startsWith(h))
  const targets = works
    .filter(
      (w) =>
        w.mal_id &&
        w.poster_source !== 'MAL' &&
        w.poster_source !== 'JIKAN' &&
        w.poster_source !== 'TMDB',
    )
    .sort(
      (a, b) =>
        Number(isHighlight(b)) - Number(isHighlight(a)) ||
        b.season_year - a.season_year ||
        (b.start_date ?? '').localeCompare(a.start_date ?? ''),
    )
  const queue = LIMIT > 0 ? targets.slice(0, LIMIT) : targets
  console.log({ totalWorks: works.length, remaining: targets.length, running: queue.length })
  if (!queue.length) {
    build(works, 'public/data')
    return
  }

  let ok = 0
  let miss = 0
  const started = Date.now()

  for (let i = 0; i < queue.length; i++) {
    const work = queue[i]
    const url = await fetchJikanPoster(work.mal_id!)
    if (url) {
      work.poster_url = url
      work.poster_source = 'JIKAN'
      ok++
    } else {
      miss++
    }
    if ((i + 1) % SAVE_EVERY === 0) {
      saveWorks(works)
      const sec = ((Date.now() - started) / 1000).toFixed(1)
      console.log(`progress ${i + 1}/${queue.length} (ok=${ok}, miss=${miss}, ${sec}s)`)
    }
    await sleep(DELAY_MS)
  }

  saveWorks(works)
  build(works, 'public/data')
  const sec = ((Date.now() - started) / 1000).toFixed(1)
  console.log(`DONE ${queue.length} (ok=${ok}, miss=${miss}, ${sec}s)`)
}

main()
