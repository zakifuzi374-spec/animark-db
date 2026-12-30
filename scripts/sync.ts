import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fetchLists } from './fetch-wikipedia-list.ts'
import { resolveIds } from './wiki-ids.ts'
import { enrichKitsu } from './title-search.ts'
import { batchAnilist, searchAnilist } from './enrich-anilist.ts'
import { createJikanEnricher } from './enrich-jikan.ts'
import { enrichTmdb } from './enrich-tmdb.ts'
import { build } from './build-static-json.ts'
import type { Work } from './work.ts'

export function options(env: NodeJS.ProcessEnv) {
  const first = Math.max(2000,Number(env.START_YEAR || 2000))
  const last = Number(env.END_YEAR || new Date().getUTCFullYear())
  const limit = Number(env.ENRICH_LIMIT || 600)
  if (![first,last,limit].every(Number.isSafeInteger) || first < 1900 || last > 2100 ||
      first > last || limit < 0) throw new Error('Invalid year range or limit')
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
  for (const enrich of [enrichTmdb, enrichJikan]) {
    if (enrich === enrichTmdb && work.poster_url) continue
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

const name = (w:Work) => w.title_ja.normalize('NFKC').replace(/\s/g,'')
const key = (w:Work) => w.season_year + ':' + name(w)

export function catalog(previous:Work[], incoming:Work[], first:number, last:number) {
  const old = previous.filter(w => w.season_year >= 2000 && w.media_type === 'TV')
  const byId = new Map(old.map(w => [w.id,w]))
  const byQid = new Map(old.filter(w => w.wikidata_id).map(w => [w.wikidata_id,w]))
  const byName = new Map(old.map(w => [key(w),w]))
  const byPage = new Map(old.filter(w => w.wikipedia_title).map(w => [w.season_year + ':' + w.wikipedia_title,w]))
  const result = new Map<string,Work>()
  const seen = new Map<string,Work>()
  for (const row of incoming) {
    if (row.season_year < Math.max(first,2000) || row.season_year > last) continue
    const identity = row.wikipedia_title ? row.wikipedia_title + ':' + name(row) : key(row)
    const duplicate = seen.get(identity)
    if (duplicate && (duplicate.season_year === row.season_year ||
        !duplicate.start_date || !row.start_date || (duplicate.end_date && duplicate.end_date >= row.start_date))) {
      duplicate.end_date = [duplicate.end_date,row.end_date].sort().filter(Boolean).at(-1)
      duplicate.studio ||= row.studio
      duplicate.episodes ??= row.episodes
      continue
    }
    const prior = byId.get(row.id) ?? byName.get(key(row)) ??
      byPage.get(row.season_year + ':' + row.wikipedia_title) ?? byQid.get(row.wikidata_id)
    const work = prior && !result.has(prior.id) ? {
      ...prior,id:prior.id,title_ja:row.title_ja,wikipedia_title:row.wikipedia_title,
      season_year:row.season_year,season_cour:row.season_cour ?? prior.season_cour,
      start_date:row.start_date ?? prior.start_date,end_date:row.end_date ?? prior.end_date,
      studio:row.studio ?? prior.studio,episodes:row.episodes ?? prior.episodes,
    } : {...row}
    seen.set(identity,work)
    result.set(work.id,work)
  }
  return [...result.values()]
}

export function batchFor(works:Work[],limit:number) {
  return works.filter(w => !w.poster_url || !w.synced_at || (w.mal_id && w.poster_source === 'ANILIST'))
    .sort((a,b) => Number(!!b.mal_id && b.poster_source === 'ANILIST') - Number(!!a.mal_id && a.poster_source === 'ANILIST') ||
      (a.attempted_at ?? '').localeCompare(b.attempted_at ?? '') ||
      b.season_year-a.season_year || (b.start_date ?? '').localeCompare(a.start_date ?? ''))
    .slice(0,limit)
}

async function attempt(run:()=>Promise<void>) {
  try {
    await run()
    return true
  } catch (error) {
    console.warn(error instanceof Error ? error.message : 'Enrichment failed')
    return false
  }
}

export async function synchronize(previous:Work[], incoming:Work[], config:ReturnType<typeof options>) {
  const {first,last,limit} = config
  const works = catalog(previous,incoming,first,last)
  if (!works.length) throw new Error('No works in range')
  const batch = batchFor(works,limit)
  const now = Date.now()
  const jikan = createJikanEnricher(true)
  console.log({found:incoming.length,total:works.length,batch:batch.length})
  for (let i=0; i<batch.length; i+=50) {
    const group = batch.slice(i,i+50)
    const ids = await attempt(() => resolveIds(group))
    const matched = await batchAnilist(group).catch(error => {
      console.warn('AniList batch failed',error)
      return new Set<Work>()
    })
    for (const work of group) {
      const ani = (matched.has(work) && work.poster_url) || await attempt(() => searchAnilist(work))
      const kitsu = await attempt(() => enrichKitsu(work))
      await enrichImagesAndThemes(work,now,jikan)
      if (!ids || !ani || !kitsu) delete work.synced_at
      work.attempted_at = new Date(now).toISOString()
    }
  }
  // A franchise item can represent several seasons. Only collapse aliases of the same airing.
  const unique = new Map<string,Work>()
  for (const w of works) {
    const identity = w.wikidata_id ? w.wikidata_id + ':' + (w.start_date || w.season_year) : w.id
    const other = unique.get(identity)
    if (!other) {
      unique.set(identity,w)
      continue
    }
    const [primary,alias] = w.id === w.wikidata_id ? [w,other] : [other,w]
    if (!primary.poster_url && alias.poster_url) {
      primary.poster_url = alias.poster_url
      primary.poster_source = alias.poster_source
    }
    primary.anilist_id ??= alias.anilist_id
    primary.mal_id ??= alias.mal_id
    primary.tmdb_id ??= alias.tmdb_id
    unique.set(identity,primary)
  }
  return [...unique.values()].sort((a,b) => a.id.localeCompare(b.id))
}

export function save(works:Work[],root='.') {
  build(works,join(root,'public/data'))
  mkdirSync(join(root,'data'),{recursive:true})
  writeFileSync(join(root,'data/works.json'), '[\n' + works.map(w => JSON.stringify(w)).join(',\n') + '\n]\n')
}

if (import.meta.main) {
  const path = 'data/works.json'
  const previous: Work[] = existsSync(path) ? JSON.parse(readFileSync(path,'utf8')) : []
  const works = await synchronize(previous,await fetchLists(),options(process.env))
  save(works)
}
