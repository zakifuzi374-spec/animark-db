import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { client } from '../scripts/http.ts'
import api from '../scripts/fixtures/api.json'
import sample from '../scripts/fixtures/sample-works.json'
import { discover, normalize, wikipedia } from '../scripts/fetch-wikidata.ts'
import { applyMedia, batchAnilist } from '../scripts/enrich-anilist.ts'
import { enrichTmdb } from '../scripts/enrich-tmdb.ts'
import { parseThemes } from '../scripts/enrich-jikan.ts'
import { bucket, build } from '../scripts/build-static-json.ts'
import { changes, options, enrichImagesAndThemes } from '../scripts/sync.ts'
import type { Work } from '../scripts/work.ts'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

it('normalizes dates and IDs and rejects incomplete bindings', () => {
  expect(normalize(api.row)).toMatchObject({id:'Q111', title_ja:'テスト 作品', season_year:2024,
    season_cour:'AUTUMN', mal_id:12, tmdb_id:56, anilist_id:34})
  expect(normalize({...api.row, start:undefined})).toBeUndefined()
  expect(normalize({...api.row, mal:{value:'abc'}})?.mal_id).toBeUndefined()
})

it('limits discovery, resolves Wikipedia redirects and enriches only from JSON responses', async () => {
  const mock = vi.fn()
    .mockResolvedValueOnce(Response.json({results:{bindings:[api.row,api.row]}}))
    .mockResolvedValueOnce(Response.json(api.wiki))
    .mockResolvedValueOnce(Response.json({data:{Page:{media:[api.media],pageInfo:{hasNextPage:false}}}}))
    .mockResolvedValueOnce(Response.json(api.images))
  vi.stubGlobal('fetch', mock)
  const works = await discover(2016,2026,1)
  expect(works).toHaveLength(1)
  await wikipedia(works)
  await batchAnilist(works)
  const work = works[0]
  expect(work).toMatchObject({wikipedia_title:'テスト作品 (アニメ)', synopsis:'概要',
    poster_url:api.media.coverImage.large, genres:['Drama']})
  expect(work.credits.map(c => c.person_name)).toEqual(['声優','C'])
  vi.stubEnv('TMDB_ACCESS_TOKEN', undefined)
  await enrichTmdb(work)
  expect(mock).toHaveBeenCalledTimes(3)
  vi.stubEnv('TMDB_ACCESS_TOKEN', 'fixture')
  await enrichTmdb(work)
  expect(work.poster_url).toBe('https://image.tmdb.org/t/p/w500/a.jpg')
  expect(work.banner_url).toBe('https://image.tmdb.org/t/p/w1280/b.jpg')
  expect(mock).toHaveBeenCalledTimes(4)
  for (const [,init] of mock.mock.calls) expect(init.headers.get('User-Agent')).toContain('AniMark')
})

it('parses numbered openings, episode ranges and missing artists', () => {
  expect(parseThemes(api.themes)).toMatchObject([
    {theme_type:'OP', title:'Title', artist:'A & B', episodes_note:'1-12'},
    {theme_type:'ED', title:'曲名', artist:'歌手', episodes_note:'1'},
    {theme_type:'ED', seq:2, title:'不明'},
  ])
})

it('skips fresh entries and preserves votes when metadata changes', () => {
  vi.stubEnv('TMDB_ACCESS_TOKEN', '')
  const work = normalize(api.row)!
  const old = {...work, synced_at:new Date().toISOString(), vote_count:5}
  expect(changes([old],[work],Date.now())).toEqual([])
  expect(changes([old],[{...work,episodes:12}],Date.now())[0]).toMatchObject({episodes:12,vote_count:5})
  expect(() => options({START_YEAR:'2026', END_YEAR:'2016'})).toThrow()
  expect(() => options({ENRICH_LIMIT:'-1'})).toThrow()
})

it('groups full details, resolves links, caps rankings and removes obsolete buckets', () => {
  expect([1989,1990,2009,2010].map(bucket)).toEqual(['1980s-older','1990s','2000s','2010'])
  const dir = mkdtempSync(join(tmpdir(),'animark-'))
  const read = (path: string) => JSON.parse(readFileSync(join(dir,path+'.json'),'utf8'))
  try {
    const works = sample as Work[]
    build(works,dir)
    const meta = read('meta')
    expect(meta.total_works).toBe(works.length)
    expect(readdirSync(join(dir,'buckets')).length).toBeLessThan(works.length)
    expect(read('rankings/all').at(-1).bayesian_score).toBe(0)
    expect(read('index-lite').find((w: Work) => w.id === 'eva').themes_search_text).toContain('高橋洋子')
    build(works,dir)
    expect(read('meta')).toEqual(meta)
    const work = normalize(api.row)!
    applyMedia(work,api.media)
    build([work,...Array.from({length:201},(_,i) => ({...work,id:'z'+i,anilist_id:35+i}))],dir)
    expect(readdirSync(join(dir,'buckets'))).toEqual(['2024.json'])
    expect(read('buckets/2024')[0].relations[0]).toMatchObject({format:'MOVIE',to_work_id:'z0'})
    expect(read('rankings/era-2020s')).toHaveLength(200)
  } finally {
    rmSync(dir,{recursive:true})
  }
})

it('retries 429 and continues image lookup after a missing Jikan entry', async () => {
  const mock = vi.fn()
    .mockResolvedValueOnce(new Response(null, {status:429, headers:{'Retry-After':'1'}}))
    .mockResolvedValueOnce(Response.json(api.themes))
    .mockResolvedValueOnce(Response.json(api.images))
    .mockResolvedValueOnce(new Response(null, {status:404}))
  vi.stubGlobal('fetch', mock)
  vi.stubEnv('TMDB_ACCESS_TOKEN', 'fixture')
  const request = client(1000)
  const start = Date.now()
  expect(await request('https://example.invalid/test')).toEqual(api.themes)
  expect(Date.now()-start).toBeGreaterThanOrEqual(1900)
  const work = normalize(api.row)!
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  try {
    await enrichImagesAndThemes(work,Date.now())
    expect(warn).toHaveBeenCalledOnce()
    expect(work.poster_source).toBe('TMDB')
    expect(work.synced_at).toBeUndefined()
  } finally {
    warn.mockRestore()
  }
},10000)
