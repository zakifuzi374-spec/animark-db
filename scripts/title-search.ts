import type { Work } from './work.ts'
import { client } from './http.ts'

const strip = (s:string) => s.replace(/\([^)]*\)|（[^）]*）|第\s*[\d０-９一二三四五六七八九十]+\s*期|season\s*\d+/gi,'').trim()
const normalize = (s:string) => s.normalize('NFKC').toLowerCase().replace(/[\s\p{P}]/gu,'')

export function searches(w:Work) {
  return [...new Set([w.title_ja,strip(w.title_ja),w.title_en || ''].filter(Boolean))]
}

export function best<T>(w:Work, rows:T[], year:(row:T)=>number, titles:(row:T)=>string[]) {
  const keys = searches(w).map(normalize)
  let winner: T | undefined
  let score = 0
  for (const row of rows) {
    const distance = Math.abs(year(row)-w.season_year)
    if (!(distance <= 1)) continue
    for (const name of titles(row).filter(Boolean)) {
      const key = normalize(name)
      if (!key) continue
      const match = keys[0] === key ? 6 : keys.includes(key) ? 4 :
        keys.includes(normalize(strip(name))) ? 2 : 0
      if (match-distance > score) {
        winner = row
        score = match-distance
      }
    }
  }
  return winner
}

type Anime = {attributes:{
  startDate?:string; canonicalTitle:string; titles:Record<string,string>
  posterImage?:{large?:string;medium?:string}
}}
const kitsu = client(500)
export async function enrichKitsu(w:Work) {
  if (w.poster_url) return
  for (const title of new Set([w.title_ja,w.title_en])) {
    if (!title) continue
    const {data} = await kitsu<{data:Anime[]}>('https://kitsu.io/api/edge/anime?filter[text]=' + encodeURIComponent(title))
    const poster = (a:Anime) => a.attributes.posterImage?.large || a.attributes.posterImage?.medium
    const hit = best(w,data.filter(poster),a => Number(a.attributes.startDate?.slice(0,4)),
      a => [a.attributes.canonicalTitle,...Object.values(a.attributes.titles ?? {})])
    if (hit) {
      w.poster_url = poster(hit)
      w.poster_source = 'KITSU'
      return
    }
  }
}
