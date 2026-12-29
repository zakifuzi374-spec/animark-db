import { client } from './http.ts'
import type { Work } from './work.ts'

const request = client(500)

export async function enrichTmdb(work: Work) {
  const token = process.env.TMDB_ACCESS_TOKEN?.trim()
  if (!token || !work.tmdb_id) return
  const type = work.media_type === 'MOVIE' ? 'movie' : 'tv'
  const image = await request<{poster_path?: string; backdrop_path?: string}>(
    'https://api.themoviedb.org/3/' + type + '/' + work.tmdb_id + '?language=ja-JP',
    { headers: { Authorization: 'Bearer ' + token } })
  if (image.poster_path) {
    work.poster_url = 'https://image.tmdb.org/t/p/w500' + image.poster_path
    work.poster_source = 'TMDB'
  }
  if (image.backdrop_path) work.banner_url = 'https://image.tmdb.org/t/p/w1280' + image.backdrop_path
}
