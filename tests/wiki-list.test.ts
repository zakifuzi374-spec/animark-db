import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { afterEach,expect,it,vi } from 'vitest'
import fixture from '../scripts/fixtures/wiki-list.json'
import api from '../scripts/fixtures/api.json'
import { fetchLists,pages,parseList } from '../scripts/fetch-wikipedia-list.ts'
import { batchFor,catalog,options,synchronize,save } from '../scripts/sync.ts'
import { searchAnilist } from '../scripts/enrich-anilist.ts'
import { enrichKitsu } from '../scripts/title-search.ts'
import { resolveIds } from '../scripts/wiki-ids.ts'

vi.mock('node:timers/promises', () => ({setTimeout: async () => {}}))
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

it('parses both layouts, row spans, references, rollover and the year cutoff', () => {
  const single = parseList(fixture.single)
  expect(single).toHaveLength(1)
  expect(single[0]).toMatchObject({season_year:2000,season_cour:'AUTUMN',title_ja:'作品',
    wikipedia_title:'作品 (アニメ)',studio:'スタジオ',episodes:24,start_date:'2000-10-01',end_date:'2001-03-03'})
  const multi = parseList(fixture.multi)
  expect(multi.map(w => w.title_ja)).toEqual(['新作','別作品'])
  expect(multi[1]).toMatchObject({season_cour:'SPRING',start_date:'2025-04-01',episodes:13})
  const previous = {...single[0],id:'Q111',wikidata_id:'Q111',vote_count:7}
  const repeat = {...single[0],season_year:2001,start_date:'2001-01-01',id:'repeat'}
  expect(catalog([previous],[...single,...single,repeat,...multi],2000,2026)).toEqual([previous,...multi])
})

it('loads all six pages with zero budget and advances past failed poster searches', async () => {
  const fetch = vi.fn()
  for (let i=0;i<6;i++) fetch.mockResolvedValueOnce(Response.json({parse:{
    wikitext:fixture.single.replaceAll('2000',String(2000+i*5)).replaceAll('作品','作品'+i),
  }}))
  vi.stubGlobal('fetch',fetch)
  vi.stubEnv('TMDB_ACCESS_TOKEN','')
  const rows = await fetchLists()
  expect(fetch.mock.calls.map(([url]) => new URL(url).searchParams.get('page'))).toEqual(pages)
  const config = options({ENRICH_LIMIT:'0',END_YEAR:'2026'})
  const all = await synchronize([{...rows[0],season_year:1999}],rows,config)
  expect(all).toHaveLength(6)
  expect(fetch).toHaveBeenCalledTimes(6)
  fetch.mockResolvedValueOnce(Response.json({query:{pages:[]}}))
    .mockResolvedValueOnce(Response.json({data:{Page:{media:[]}}}))
    .mockResolvedValueOnce(Response.json({data:[]}))
  const next = await synchronize(all,rows,{...config,limit:1})
  expect(next).toHaveLength(6)
  expect(next.filter(w => w.attempted_at).map(w => w.season_year)).toEqual([2025])
  expect(batchFor(catalog(next,rows,2000,2026),1)[0].season_year).toBe(2020)
})

it('maps redirected Wikipedia pages and claims',async () => {
  const [work] = parseList(fixture.multi)
  vi.stubGlobal('fetch',vi.fn().mockResolvedValueOnce(Response.json({query:{
    redirects:[{from:'新作',to:api.wiki.query.pages[0].title}],pages:api.wiki.query.pages,
  }})).mockResolvedValueOnce(Response.json(fixture.entity)))
  await resolveIds([work])
  expect(work).toMatchObject({wikidata_id:'Q111',anilist_id:34,mal_id:12,tmdb_id:56,
    title_en:'Test',official_url:'https://example.invalid/'})
})

it('searches original, stripped then English and rejects distant years',async () => {
  const work = {...parseList(fixture.multi)[0],title_ja:'新作（TV） 第2期',title_en:'Test'}
  const result = (year:number) => Response.json({data:{Page:{media:[{...api.media,seasonYear:year,
    coverImage:{extraLarge:'https://example.invalid/xl'}}]}}})
  const fetch = vi.fn().mockResolvedValueOnce(result(1999)).mockResolvedValueOnce(result(2010))
    .mockResolvedValueOnce(result(2024))
  vi.stubGlobal('fetch',fetch)
  await searchAnilist(work)
  expect(fetch.mock.calls.map(([,init]) => JSON.parse(init.body).variables.search))
    .toEqual([work.title_ja,'新作','Test'])
  expect(work.poster_url).toBe('https://example.invalid/xl')
})

it('falls back to Kitsu and stops after three consecutive network failures',async () => {
  const [work] = parseList(fixture.multi)
  const fetch = vi.fn().mockResolvedValueOnce(Response.json(fixture.kitsu)).mockRejectedValue(new TypeError())
  vi.stubGlobal('fetch',fetch)
  await enrichKitsu(work)
  expect(work).toMatchObject({poster_url:'https://example.invalid/kitsu',poster_source:'KITSU'})
  for (let i=0;i<2;i++) await expect(enrichKitsu(parseList(fixture.multi)[0])).rejects.toThrow()
  expect(fetch).toHaveBeenCalledTimes(4)
})

it('persists 5001 unprocessed titles in the source, index and details',async () => {
  const root = mkdtempSync(tmpdir() + '/wiki-')
  try {
    const [work] = parseList(fixture.single)
    const rows = Array.from({length:5001},(_,i) => ({...work,id:'wiki-'+i,title_ja:'作品'+i}))
    const works = await synchronize([],rows,options({ENRICH_LIMIT:'0'}))
    save(works,root)
    const expected = rows.map(w => w.id).sort()
    for (const file of ['data/works','public/data/index-lite','public/data/buckets/2000s']) {
      const stored: {id:string}[] = JSON.parse(readFileSync(root+'/'+file+'.json','utf8'))
      expect(stored.map(w => w.id).sort()).toEqual(expected)
    }
  } finally {
    rmSync(root,{recursive:true})
  }
})
