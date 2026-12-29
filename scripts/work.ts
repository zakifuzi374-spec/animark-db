export interface Work {
  id: string
  title_ja: string
  title_kana?: string
  title_en?: string
  source_type?: string
  histogram?: number[]
  reviews?: {name:string; score:number; body:string; spoiler:boolean}[]
  season_year: number
  season_cour?: string
  media_type: 'TV' | 'MOVIE' | 'OVA' | 'ONA' | 'SPECIAL'
  studio?: string
  start_date?: string
  end_date?: string
  episodes?: number
  wikidata_id?: string
  wikipedia_title?: string
  anilist_id?: number
  mal_id?: number
  tmdb_id?: number
  genres?: string[]
  synopsis?: string
  poster_url?: string
  poster_source?: string
  banner_url?: string
  vote_count: number
  score_sum: number
  themes: {theme_type: string; title: string; artist?: string; mv_url?: string; episodes_note?: string; seq?: number}[]
  relations: {relation_type: string; to_work_id?: string; anilist_id?: number; title?: string; format?: string}[]
  credits: {role_type: string; character_name?: string; person_name: string}[]
  streaming_links: {service_name:string; url:string}[]
  attempted_at?: string
  official_url?: string
  synced_at?: string
}
