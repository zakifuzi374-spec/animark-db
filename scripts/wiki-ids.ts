import { wiki, endpoint } from './fetch-wikipedia-list.ts'
import { client } from './http.ts'
import type { Work } from './work.ts'

const entities = client(500)
type Alias = {from:string; to:string}
type Entity = {
  labels?: {en?: {value:string}}
  claims?: Record<string,{rank:string; mainsnak:{datavalue?:{value:unknown}}}[]>
}

export async function resolveIds(group: Work[]) {
  const title = (w: Work) => w.wikipedia_title || w.title_ja
  const titles = [...new Set(group.filter(w => !w.wikidata_id).map(title))]
  if (titles.length) {
    const params = new URLSearchParams({action:'query',prop:'pageprops',ppprop:'wikibase_item',
      format:'json',formatversion:'2',redirects:'1',titles:titles.join('|')})
    const {query} = await wiki<{query:{
      normalized?:Alias[]; redirects?:Alias[]
      pages:{title:string; pageprops?:{wikibase_item?:string}}[]
    }}>(endpoint + params)
    const ids = new Map(query.pages.map(p => [p.title,p.pageprops?.wikibase_item]))
    for (const alias of [...query.normalized ?? [],...query.redirects ?? []].reverse()) {
      ids.set(alias.from,ids.get(alias.to))
    }
    for (const w of group) w.wikidata_id ??= ids.get(title(w))
  }
  const ids = [...new Set(group.flatMap(w => w.wikidata_id || []))]
  if (!ids.length) return
  const params = new URLSearchParams({action:'wbgetentities',format:'json',languages:'en',
    props:'labels|claims',ids:ids.join('|')})
  const result = await entities<{entities:Record<string,Entity>}>('https://www.wikidata.org/w/api.php?' + params)
  for (const work of group) {
    const entity = result.entities[work.wikidata_id ?? '']
    if (!entity) continue
    const claim = (key:string) => entity.claims?.[key]?.find(c => c.rank !== 'deprecated')?.mainsnak.datavalue?.value
    for (const [key,property] of [['anilist_id','P8729'],['mal_id','P4086'],['tmdb_id','P4983']] as const) {
      const id = Number(claim(property))
      if (Number.isSafeInteger(id) && id > 0) work[key] ??= id
    }
    work.title_en ??= entity.labels?.en?.value
    const url = claim('P856')
    if (typeof url === 'string' && /^https?:\/\//.test(url)) work.official_url = url
  }
}
