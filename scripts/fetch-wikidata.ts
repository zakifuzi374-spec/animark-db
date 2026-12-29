import { client } from './http.ts'
import type { Work } from './work.ts'

const request = client(1050)
type Binding = Record<string, { value: string } | undefined>

export function normalize(row: Binding): Work | undefined {
  const value = (key: string) => row[key]?.value.trim()
  const qid = value('item')?.split('/').pop()
  const title = value('title') || value('articleTitle')
  const start = value('start')?.slice(0, 10)
  const type = value('type')
  if (!qid || !/^Q\d+$/.test(qid) || !title || !start ||
      !/^\d{4}-\d\d-\d\d$/.test(start) || !['TV','OVA','MOVIE'].includes(type ?? '')) return
  function number(key: string) {
    const n = Number(value(key))
    return Number.isSafeInteger(n) && n > 0 ? n : undefined
  }
  return {
    id: qid, wikidata_id: qid, title_ja: title.replace(/\s+/g, ' '),
    wikipedia_title: value('articleTitle'), media_type: type as Work['media_type'],
    start_date: start, end_date: value('end')?.slice(0, 10),
    season_year: Number(start.slice(0, 4)),
    season_cour: ['WINTER','SPRING','SUMMER','AUTUMN'][Math.floor((Number(start.slice(5,7))-1)/3)],
    studio: value('studio'), episodes: number('episodes') ?? (type === 'MOVIE' ? 1 : undefined),
    mal_id: number('mal'), anilist_id: number('ani'), tmdb_id: number('tmdb'),
    score_sum: 0, vote_count: 0, credits: [], themes: [], relations: [], streaming_links: [],
  }
}

export async function wikipedia(works: Work[]) {
  const titles = works.flatMap(w => w.wikipedia_title ? [w.wikipedia_title] : [])
  if (!titles.length) return
  const params = new URLSearchParams({ action: 'query', prop: 'pageprops', ppprop: 'wikibase_item',
    format: 'json', formatversion: '2', redirects: '1', titles: titles.join('|') })
  type Page = { title: string; pageprops?: { wikibase_item?: string } }
  const result = await request<{query: {pages: Page[]}}>('https://ja.wikipedia.org/w/api.php?' + params)
  for (const page of result.query.pages) {
    const work = works.find(w => w.id === page.pageprops?.wikibase_item)
    if (work) work.wikipedia_title = page.title
  }
}

// First release only. Restrict the date index before traversing the class hierarchy.
function sparql(year: number, offset: number) {
  return `SELECT DISTINCT ?item ?title ?articleTitle ?start ?end ?type ?episodes ?studio ?mal ?ani ?tmdb WHERE {
    { ?item wdt:P577 ?start } UNION { ?item wdt:P580 ?start }
    FILTER(?start >= "${year}-01-01T00:00:00Z"^^xsd:dateTime &&
           ?start < "${year+1}-01-01T00:00:00Z"^^xsd:dateTime)
    ?item wdt:P495 wd:Q17 .
    FILTER NOT EXISTS { ?item wdt:P577|wdt:P580 ?earlier . FILTER(?earlier < ?start) }
    OPTIONAL { ?item wdt:P4086 ?mal }
    OPTIONAL { ?item wdt:P8729 ?ani }
    { ?item wdt:P31/wdt:P279* wd:Q202866 . BIND("MOVIE" AS ?type) }
    UNION { ?item wdt:P31/wdt:P279* ?ova . <https://en.wikipedia.org/wiki/Original_video_animation> schema:about ?ova . BIND("OVA" AS ?type) }
    UNION { ?item wdt:P31/wdt:P279* ?series . <https://en.wikipedia.org/wiki/Animated_series> schema:about ?series . BIND("TV" AS ?type) }
    UNION { ?item wdt:P31 wd:Q5398426 . FILTER EXISTS { ?item wdt:P4086|wdt:P8729|wdt:P136/wdt:P279* wd:Q1107 }
            BIND("TV" AS ?type) }
    OPTIONAL { ?item rdfs:label ?title FILTER(lang(?title)="ja") }
    OPTIONAL { ?article schema:about ?item ; schema:isPartOf <https://ja.wikipedia.org/> ; schema:name ?articleTitle }
    OPTIONAL { ?item wdt:P582 ?end }
    OPTIONAL { ?item wdt:P1113 ?episodes }
    OPTIONAL { ?item wdt:P272/rdfs:label ?studio FILTER(lang(?studio)="ja") }
    OPTIONAL { ?item wdt:P4947 ?movie }
    OPTIONAL { ?item wdt:P4983 ?tv }
    BIND(IF(?type="MOVIE", ?movie, ?tv) AS ?tmdb)
  } ORDER BY ?item ?type ?studio ?mal ?ani ?tmdb ?end ?episodes LIMIT 500 OFFSET ${offset}`
}

export async function discover(first: number, last: number, limit: number) {
  const found = new Map<string, Work>()
  for (let year = last; year >= first && found.size < limit; year--) {
    for (let offset = 0; ; offset += 500) {
      const params = new URLSearchParams({ query: sparql(year, offset), format: 'json' })
      const { results } = await request<{results: {bindings: Binding[]}}>(
        'https://query.wikidata.org/sparql?' + params, {headers: {Accept: 'application/sparql-results+json'}})
      for (const row of results.bindings) {
        const work = normalize(row)
        if (work && !found.has(work.id)) found.set(work.id, work)
        if (found.size >= limit) break
      }
      if (found.size >= limit || results.bindings.length < 500) break
    }
  }
  return [...found.values()]
}
