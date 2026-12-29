import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { discover, wikipedia } from './fetch-wikidata.ts'
import { enrichAnilist } from './enrich-anilist.ts'
import { createJikanEnricher } from './enrich-jikan.ts'
import { enrichTmdb } from './enrich-tmdb.ts'
import { build } from './build-static-json.ts'
import type { Work } from './work.ts'

export function options(env: NodeJS.ProcessEnv) {
  const first = Number(env.START_YEAR || 1917)
  const last = Number(env.END_YEAR || new Date().getUTCFullYear())
  const limit = Number(env.LIMIT || Number.MAX_SAFE_INTEGER)
  if (![first,last,limit].every(Number.isSafeInteger) || first < 1900 || last > 2100 ||
      first > last || limit < 1) throw new Error('Invalid year range or limit')
  return {first,last,limit}
}

export function changes(previous: Work[], incoming: Work[], now: number) {
  const known = new Map(previous.map(w => [w.id, w]))
  const pending: Work[] = []
  for (const item of incoming) {
    const old = known.get(item.id)
    if (!old) {
      pending.push(item)
      continue
    }
    const metadata = {title_ja:item.title_ja, media_type:item.media_type, season_year:item.season_year,
      start_date:item.start_date, season_cour:item.season_cour, end_date:item.end_date,
      episodes:item.episodes, studio:item.studio, wikipedia_title:item.wikipedia_title,
      tmdb_id:item.tmdb_id, mal_id:item.mal_id ?? old.mal_id, anilist_id:item.anilist_id ?? old.anilist_id}
    const stale = !old.synced_at || now - Date.parse(old.synced_at) >= 90 * 86400000
    const missingPoster = process.env.TMDB_ACCESS_TOKEN && item.tmdb_id && old.poster_source !== 'TMDB'
    if (stale || missingPoster || Object.keys(metadata).some(k =>
      metadata[k as keyof typeof metadata] !== old[k as keyof typeof metadata])) {
      pending.push({...old, ...metadata})
    }
  }
  return pending
}

export async function enrichImagesAndThemes(work: Work, now: number, enrichJikan = createJikanEnricher()) {
  let complete = true
  for (const enrich of [enrichJikan, enrichTmdb]) {
    try {
      if (await enrich(work) === false) complete = false
    } catch (error) {
      console.warn(work.id, error instanceof Error ? error.message : 'Enrichment failed')
      complete = false
    }
  }
  if (complete) work.synced_at = new Date(now).toISOString()
  else delete work.synced_at
}

async function sync() {
  const {first,last,limit} = options(process.env)
  const path = 'data/works.json'
  const previous: Work[] = existsSync(path) ? JSON.parse(readFileSync(path,'utf8')) : []
  const catalog = new Map(previous.map(w => [w.id,w]))
  const incoming = await discover(first,last,limit)
  if (!incoming.length && !previous.length) throw new Error('No works discovered')
  const now = Date.now()
  const pending = changes(previous, incoming, now)
  // Prioritize new records, then refresh the oldest entries within the Actions time budget.
  pending.sort((a,b) => (a.synced_at ?? '').localeCompare(b.synced_at ?? ''))
  const batch = pending.slice(0, process.env.GITHUB_EVENT_NAME === 'schedule' ? 1500 : limit)
  console.log({found:incoming.length, pending:pending.length, batch:batch.length})
  const enrichJikan = createJikanEnricher()
  for (let i = 0; i < batch.length; i += 20) {
    const group = batch.slice(i,i+20)
    await wikipedia(group)
    await enrichAnilist(group)
    for (const work of group) {
      await enrichImagesAndThemes(work, now, enrichJikan)
      catalog.set(work.id, work)
    }
  }
  const works = [...catalog.values()].sort((a,b) => a.id.localeCompare(b.id))
  build(works)
  mkdirSync('data',{recursive:true})
  writeFileSync(path, '[\n' + works.map(w => JSON.stringify(w)).join(',\n') + '\n]\n')
}

if (import.meta.main) await sync()
