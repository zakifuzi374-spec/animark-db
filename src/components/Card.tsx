import { useState } from 'react'
import { period, label, type Item } from '../lib/catalog'

export function Poster({ work: w }: { work: Item }) {
  const [failed, setFailed] = useState(false)
  const seed = Array.from(w.id).reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 0)
  return (
    <div
      className="poster"
      style={{
        backgroundImage:
          'radial-gradient(ellipse at ' +
          (seed % 100) +
          '% 0%, #36535a, transparent 76%),linear-gradient(145deg,#202539,#10121b)',
      }}
    >
      {w.poster_url && !failed ? (
        <img loading="lazy" alt={w.title_ja} src={w.poster_url} onError={() => setFailed(true)} />
      ) : (
        <strong aria-hidden="true">
          <small>{w.year}年</small>
          {w.title_ja}
        </strong>
      )}
    </div>
  )
}
export function Artwork({ work }: { work: Item }) {
  return (
    <div className="art" aria-hidden="true">
      {work.poster_url && (
        <div style={{ backgroundImage: 'url(' + JSON.stringify(work.poster_url) + ')' }} />
      )}
      <Poster key={work.id} work={work} />
    </div>
  )
}
export function Score({ work: w }: { work: Item }) {
  if (!w.votes) return null
  return (
    <div className="score">
      <b>★</b> {w.score.toFixed(2)} <small>({w.votes.toLocaleString('ja-JP')})</small>
    </div>
  )
}
export function Card({
  work: w,
  position,
  hint,
}: {
  hint?: string
  work: Item
  position?: number
}) {
  return (
    <article className="card">
      <a
        aria-label={position ? position + '位 ' + w.title_ja : undefined}
        href={'/works/' + encodeURIComponent(w.id)}
      >
        <div className="cover">
          <Poster work={w} />
          {position && (
            <b className="rank" data-rank={position}>
              {position}
            </b>
          )}
        </div>
        <div className="caption">
          <h3>{w.title_ja}</h3>
          <small>
            {period(w)} ・ {w.studio || label(w.media_type)}
          </small>
          {hint && <small className="hint">{hint}</small>}
          <Score work={w} />
        </div>
      </a>
    </article>
  )
}
