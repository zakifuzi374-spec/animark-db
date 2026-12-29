import { client, NetworkLimitError } from './http.ts'
import type { Work } from './work.ts'

export function parseThemes(data: { openings: string[], endings: string[] }) {
  return [data.openings, data.endings].flatMap((songs, side) =>
    songs.map((song, i) => {
      const episodes = song.match(/\(eps?\.?\s*([^)]+)\)\s*$/i)
      const clean = song.slice(0, episodes?.index).replace(/^\s*#?\d+[:.]\s*/, '').trim()
      const parts = clean.match(/^(.*?)["”]?\s+by\s+(.+)$/i)
      return {
        theme_type: side ? 'ED' : 'OP',
        seq: i + 1,
        title: (parts?.[1] ?? clean).replace(/^["“]|["”]$/g, '').trim(),
        artist: parts?.[2].trim(),
        episodes_note: episodes?.[1].trim(),
      }
    }))
}

export function createJikanEnricher() {
  const request = client(1000, 3)
  let skip = process.env.SKIP_JIKAN === '1'
  if (skip) console.log('Skipping Jikan: SKIP_JIKAN=1')

  return async function enrichJikan(work: Work) {
    if (!work.mal_id) return true
    if (skip) return false
    try {
      const result = await request<{data: Parameters<typeof parseThemes>[0]}>(
        'https://api.jikan.moe/v4/anime/' + work.mal_id + '/themes')
      work.themes = parseThemes(result.data)
      return true
    } catch (error) {
      if (!(error instanceof NetworkLimitError)) throw error
      skip = true
      console.warn(`Skipping Jikan for the rest of this run: ${error.message}`)
      return false
    }
  }
}
