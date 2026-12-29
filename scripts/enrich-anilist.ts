import { client } from './http.ts'
import type { Work } from './work.ts'

const request = client(1100)
type Name = { native?: string; full: string }
interface Media {
  id: number
  idMal?: number
  source?: string
  title: {english?: string}
  description?: string
  genres: string[]
  coverImage?: {large?: string}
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
  work.title_en = media.title.english
  work.genres = media.genres
  if (media.source) work.source_type = media.source
  work.synopsis = media.description?.replace(/<[^>]*>/g, '').trim()
  if (media.coverImage?.large && work.poster_source !== 'TMDB') {
    work.poster_url = media.coverImage.large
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

export async function enrichAnilist(works: Work[]) {
  for (const key of ['anilist_id','mal_id'] as const) {
    const group = works.filter(w => w[key] && (key === 'anilist_id' || !w.anilist_id))
    if (!group.length) continue
    const field = key === 'anilist_id' ? 'id' : 'idMal'
    const query = `query($ids:[Int], $page:Int) {
      Page(page:$page, perPage:10) {
        pageInfo { hasNextPage }
        media(type:ANIME, ${field}_in:$ids) {
          id idMal source title { english } description(asHtml:false) genres coverImage { large } bannerImage
          relations { edges { relationType node { id type format title { native romaji } } } }
          characters(sort:ROLE, perPage:10) { edges {
            node { name { native full } } voiceActors(language:JAPANESE) { name { native full } }
          } }
          staff(perPage:15) { edges { role node { name { native full } } } }
        }
      }
    }`
    type Result = {data: {Page: {pageInfo: {hasNextPage: boolean}; media: Media[]}}; errors?: unknown[]}
    for (let page = 1; ; page++) {
      const result = await request<Result>('https://graphql.anilist.co', {
        method: 'POST', headers: {'Content-Type':'application/json'},
        body: JSON.stringify({query, variables: {ids: group.map(w => w[key]), page}}),
      })
      if (result.errors?.length) throw new Error('AniList GraphQL error')
      for (const media of result.data.Page.media) {
        for (const work of group) if (work[key] === media[field]) applyMedia(work, media)
      }
      if (!result.data.Page.pageInfo.hasNextPage) break
    }
  }
}
