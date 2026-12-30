import { best, searches } from './title-search.ts'
import { client } from './http.ts'
import type { Work } from './work.ts'

const request = client(2100)
type Name = { native?: string; full: string }
interface Media {
  id: number
  idMal?: number
  source?: string
  seasonYear?: number
  startDate?: {year?:number}
  title: {english?: string; native?:string; romaji?:string}
  description?: string
  genres: string[]
  coverImage?: {extraLarge?:string; large?: string}
  bannerImage?: string
  relations: {edges: {relationType: string; node: {
    id: number; type: string; format: string; title: {native?: string; romaji: string}
  }}[]}
  characters: {edges: {node: {name: Name}; voiceActors: {name: Name}[]}[]}
  staff: {edges: {role: string; node: {name: Name}}[]}
}

const name = (n: Name) => n.native || n.full

export function applyMedia(work: Work, media: Media) {
  work.anilist_id = media.id
  work.mal_id = media.idMal ?? work.mal_id
  work.title_en = media.title.english ?? work.title_en
  work.genres = media.genres
  if (media.source) work.source_type = media.source
  work.synopsis = media.description?.replace(/<[^>]*>/g, '').trim()
  const cover = media.coverImage?.extraLarge || media.coverImage?.large
  if (
    cover &&
    work.poster_source !== 'TMDB' &&
    work.poster_source !== 'MAL' &&
    work.poster_source !== 'JIKAN'
  ) {
    work.poster_url = cover
    work.poster_source = 'ANILIST'
  }
  if (media.bannerImage && !work.banner_url?.startsWith('https://image.tmdb.org/')) {
    work.banner_url = media.bannerImage
  }
  work.relations = media.relations.edges.filter(e => e.node.type === 'ANIME').map(({node, relationType}) => ({
    anilist_id: node.id, relation_type: relationType, format: node.format,
    title: node.title.native || node.title.romaji,
  }))
  work.credits = [
    ...media.characters.edges.flatMap(({node, voiceActors}) => voiceActors.map(actor => ({
      role_type: 'CAST', character_name: name(node.name), person_name: name(actor.name),
    }))),
    ...media.staff.edges.map(({node, role}) => ({role_type: role, person_name: name(node.name)})),
  ]
}

const fields = `id idMal source seasonYear startDate { year } title { native romaji english } description(asHtml:false) genres coverImage { extraLarge large } bannerImage
          relations { edges { relationType node { id type format title { native romaji } } } }
          characters(sort:ROLE, perPage:10) { edges {
            node { name { native full } } voiceActors(language:JAPANESE) { name { native full } }
          } }
          staff(perPage:15) { edges { role node { name { native full } } } }`

async function lookup(filter:string, variables:{ids?:number[];search?:string}) {
  const arg = variables.ids ? '$ids:[Int]' : '$search:String'
  const query = `query(${arg}, $page:Int) {
    Page(page:$page, perPage:10) {
      pageInfo { hasNextPage }
      media(type:ANIME, ${filter}) { ${fields} }
    }
  }`
  type Result = {data:{Page:{pageInfo:{hasNextPage:boolean};media:Media[]}};errors?:unknown[]}
  const rows: Media[] = []
  for (let page = 1; ; page++) {
    const result = await request<Result>('https://graphql.anilist.co',{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({query,variables:{...variables,page}}),
    })
    if (result.errors?.length) throw new Error('AniList GraphQL error')
    rows.push(...result.data.Page.media)
    if (!variables.ids || !result.data.Page.pageInfo.hasNextPage) return rows
  }
}

export async function batchAnilist(works: Work[]) {
  const matched = new Set<Work>()
  for (const key of ['anilist_id','mal_id'] as const) {
    const group = works.filter(w => w[key] && !matched.has(w))
    if (!group.length) continue
    const field = key === 'anilist_id' ? 'id' : 'idMal'
    const rows = await lookup(field + '_in:$ids',{ids:group.map(w => w[key]!)})
    for (const w of group) {
      const hit = rows.find(m => m[field] === w[key])
      if (hit) {
        applyMedia(w,hit)
        matched.add(w)
      }
    }
  }
  return matched
}

export async function searchAnilist(w:Work) {
  for (const search of searches(w)) {
    const rows = await lookup('search:$search',{search})
    const hit = best(w,rows,m => m.seasonYear ?? m.startDate?.year ?? 0,
      m => [m.title.native || '',m.title.romaji || '',m.title.english || ''])
    if (hit) applyMedia(w,hit)
    if (hit && w.poster_url) break
  }
}
