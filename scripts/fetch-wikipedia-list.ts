import { createHash } from 'node:crypto'
import { client } from './http.ts'
import type { Work } from './work.ts'

export const pages = [2000,2010,2020].flatMap(year =>
  ['前半','後半'].map(part => `日本のテレビアニメ作品一覧 (${year}年代 ${part})`))
export const wiki = client(500)
export const endpoint = 'https://ja.wikipedia.org/w/api.php?'

function plain(cell: string) {
  return cell.replace(/\[\[([^\]|]+)(?:\|([^\]]*))?\]\]/g, (_, target, label) => label || target)
    .replace(/<br\s*\/?>/gi,' ').replace(/<[^>]+>|'{2,}|\[\d+\]/g,'')
    .replace(/&amp;/g,'&').replace(/&nbsp;|\s+/g,' ').trim()
}

function dates(value: string, year: number) {
  const matches = [...value.normalize('NFKC').matchAll(/(?:(\d{4})年\s*)?(\d{1,2})月\s*(\d{1,2})日/g)]
  const format = (m: RegExpMatchArray, fallback: number) =>
    [m[1] || fallback,m[2].padStart(2,'0'),m[3].padStart(2,'0')].join('-')
  const [start,end] = matches
  return {
    start_date: start && format(start,year),
    end_date: end && format(end,Number(start[1] || year) + Number(+end[2] < +start[2])),
  }
}

export function parseList(source: string): Work[] {
  const works: Work[] = []
  let year = 0, month = 0, inTable = false
  const cells: string[] = []
  let spans = new Map<number,{value:string; left:number}>()
  function flush() {
    if (!cells.length) return
    const row: string[] = []
    for (let i = 0; cells.length || spans.has(i); i++) {
      const span = spans.get(i)
      if (span) {
        row.push(span.value)
        if (!--span.left) spans.delete(i)
        continue
      }
      const raw = cells.shift()!.trim()
      const attrs = raw.match(/^([\w-]+\s*=[^|]*)\|/)
      const value = raw.slice(attrs?.[0].length ?? 0).trim()
      const count = Number(attrs?.[1].match(/rowspan\s*=\s*["']?(\d+)/i)?.[1])
      if (count > 1) spans.set(i,{value,left:count-1})
      row.push(value)
    }
    const [period,title,studio,,episodes] = row
    if (!title || year < 2000 || !/月|未定/.test(plain(period))) return
    const title_ja = plain(title)
    if (!title_ja) return
    const wikipedia_title = title.match(/\[\[([^|#\]]+)/)?.[1].trim().replaceAll('_',' ')
    const time = dates(plain(period),year)
    const season_year = Number(time.start_date?.slice(0,4) ?? year)
    if (season_year < 2000) return
    const firstMonth = month || Number(period.match(/(\d+)月/)?.[1])
    const key = [wikipedia_title || '',title_ja,season_year].join('|').normalize('NFKC')
    works.push({
      id:'wiki-' + createHash('sha256').update(key).digest('hex').slice(0,20),
      title_ja,wikipedia_title,season_year,media_type:'TV',...time,
      season_cour:['WINTER','SPRING','SUMMER','AUTUMN'][Math.floor((firstMonth-1)/3)],
      studio:plain(studio || '') || undefined,
      episodes:Number(plain(episodes || '').normalize('NFKC').match(/\d+/)?.[0]) || undefined,
      vote_count:0,score_sum:0,themes:[],relations:[],credits:[],streaming_links:[],
    })
  }
  const clean = source.replace(/<!--[\s\S]*?-->|<ref\b[^>]*?\/>|<ref\b[^>]*>[\s\S]*?<\/ref>/gi,'')
    .replace(/\{\{(?:efn|refn|脚注|注釈|要出典)[^{}]*\}\}/gi,'')
  for (const raw of clean.split('\n')) {
    const line = raw.trim()
    if (/^==/.test(line)) {
      flush()
      inTable = false
      const heading = line.match(/^=+\s*(\d{4})年\s*(?:(\d+)月)?/)
      year = Number(heading?.[1] || 0)
      month = Number(heading?.[2] || 0)
    } else if (line.startsWith('{|')) {
      inTable = true
      spans = new Map()
    } else if (inTable) {
      if (/^\|[-}]/.test(line)) {
        flush()
        if (line.startsWith('|}')) inTable = false
      } else if (line.startsWith('|') && !line.startsWith('|+')) {
        cells.push(...line.slice(1).split('||'))
      } else if (cells.length && !line.startsWith('!')) cells[cells.length-1] += ' ' + line
    }
  }
  flush()
  return works
}

export async function fetchLists() {
  const rows: Work[] = []
  for (const page of pages) {
    const params = new URLSearchParams({action:'parse',prop:'wikitext',format:'json',formatversion:'2',page})
    const response = await wiki<{parse:{wikitext:string}}>(endpoint + params)
    const items = parseList(response.parse.wikitext)
    if (!items.length) throw new Error('Empty Wikipedia list: ' + page)
    console.log(page,items.length)
    rows.push(...items)
  }
  return rows
}
