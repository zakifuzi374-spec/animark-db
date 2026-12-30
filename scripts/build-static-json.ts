import { existsSync, mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { bayesianScore } from '../src/lib/ranking.ts'
import type { Work } from './work.ts'

export const era = (year: number) => year < 1990 ? '1980s-older' : Math.floor(year / 10) * 10 + 's'
export const bucket = (year: number) => year >= 2010 && year < 2060 ? String(year) : era(year)

export function build(works: Work[], root = 'public/data') {
  const files = new Map<string, string>()
  const add = (path: string, value: unknown) => files.set(path + '.json', JSON.stringify(value) + '\n')
  const votes = works.reduce((sum, w) => sum + w.vote_count, 0)
  const mean = votes ? works.reduce((sum, w) => sum + w.score_sum, 0) / votes : 3.5
  const ids = new Map(works.filter(w => w.anilist_id).map(w => [w.anilist_id, w.id]))
  const groups = new Map<string, Work[]>()
  const index = works.slice().sort((a,b) => a.id.localeCompare(b.id)).map(w => {
    const key = bucket(w.season_year)
    const group = groups.get(key) ?? []
    group.push({...w, relations: w.relations.map(r => r.anilist_id ?
      {...r, to_work_id: ids.get(r.anilist_id)} : r)})
    groups.set(key, group)
    return {
      id: w.id, title_ja: w.title_ja, title_kana: w.title_kana ?? null, title_en: w.title_en,
      media_type: w.media_type, year: w.season_year, cour: w.season_cour ?? null,
      studio: w.studio ?? null, source_type: w.source_type, genres: w.genres ?? [], poster_url: w.poster_url ?? null,
      poster_logo: w.poster_source === 'MAL' || w.poster_source === 'JIKAN' || w.poster_source === 'TMDB',
      score: w.vote_count ? w.score_sum / w.vote_count : 0, votes: w.vote_count,
      bayesian_score: bayesianScore(w.score_sum, w.vote_count, mean), bucket: key,
      themes_search_text: w.themes.map(t => [t.title,t.artist].filter(Boolean).join(' ')).join(' '),
      credits_search_text: [...new Set(w.credits.map(c => c.person_name))].join(' '),
    }
  })
  add('index-lite', index)
  for (const [key, group] of groups) add('buckets/' + key, group)
  index.sort((a,b) => b.bayesian_score - a.bayesian_score || b.votes - a.votes)
  const rank = (key: string, rows: typeof index) => add('rankings/' + key, rows.slice(0, 200))
  rank('all', index)
  rank('tv', index.filter(w => w.media_type === 'TV'))
  rank('movie', index.filter(w => w.media_type === 'MOVIE'))
  for (const key of new Set(index.map(w => era(w.year)))) {
    rank('era-' + key, index.filter(w => era(w.year) === key))
  }
  if (files.size + 1 >= 100 || [...files.values()].some(s => Buffer.byteLength(s) > 25 * 1024 ** 2)) {
    throw new Error('Static data exceeds Pages budget')
  }
  let changed = false
  for (const dir of ['buckets','rankings']) {
    mkdirSync(root + '/' + dir, {recursive:true})
    for (const file of readdirSync(root + '/' + dir)) {
      if (file.endsWith('.json') && !files.has(dir + '/' + file)) {
        unlinkSync(root + '/' + dir + '/' + file)
        changed = true
      }
    }
  }
  for (const [file, contents] of files) {
    const path = root + '/' + file
    if (existsSync(path) && readFileSync(path,'utf8') === contents) continue
    writeFileSync(path, contents)
    changed = true
  }
  if (changed || !existsSync(root + '/meta.json')) {
    writeFileSync(root + '/meta.json', JSON.stringify({updated_at: new Date().toISOString(),
      total_works: works.length, total_votes: votes, global_mean_score: mean,
      buckets: Object.fromEntries([...groups].map(([key, list]) => [key,list.length]))}) + '\n')
  }
  return index
}

export type IndexItem = ReturnType<typeof build>[number]

if (import.meta.main) {
  const path = process.argv.includes('--from-fixtures') ? 'scripts/fixtures/sample-works.json' : 'data/works.json'
  build(JSON.parse(readFileSync(path, 'utf8')))
}
