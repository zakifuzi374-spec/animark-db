import { client } from './http.ts'
import type { Work } from './work.ts'

const request = client(1000)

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

export async function enrichJikan(work: Work) {
  if (!work.mal_id) return
  const result = await request<{data: Parameters<typeof parseThemes>[0]}>(
    'https://api.jikan.moe/v4/anime/' + work.mal_id + '/themes')
  work.themes = parseThemes(result.data)
}
