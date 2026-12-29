import { useState } from 'react'
import { label, type Item } from '../lib/catalog'
import { useEntry } from '../lib/entries'

export function Poster({ work: w }: { work: Item }) {
  const [failed, setFailed] = useState(false)
  const seed = Array.from(w.id).reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 0)
  const hue = [211, 163, 19, 242, 337, 194, 267, 220, 174, 350, 201][seed % 11]
  return (
    <div
      className="poster"
      style={{
        background: `linear-gradient(155deg,hsl(${hue} 37% 21%),hsl(${hue + 18} 36% 48%) 58%,hsl(${hue + 45} 65% 81%))`,
      }}
    >
      {w.poster_url && !failed ? (
        <img loading="lazy" alt={w.title_ja} src={w.poster_url} onError={() => setFailed(true)} />
      ) : (
        <>
          <svg viewBox="0 0 150 200" aria-hidden="true">
            {Array.from({ length: 22 }, (_, i) => (
              <circle
                key={i}
                cx={(seed + i * 107) % 150}
                cy={(seed + i * i * 13) % 100}
                r={i % 3 === 0 ? 0.8 : 0.4}
                fill="#fff9"
              />
            ))}
            <g transform={seed % 2 ? 'translate(150 0) scale(-1 1)' : ''}>
              <circle cx={95 + (seed % 20)} cy="134" r={16 + (seed % 22)} fill="#fff6ddbb" />
              <path d={`M0 155 L42 ${112 + (seed % 38)} 95 162 150 128 V200H0Z`} fill="#14233644" />
              <path d="M0 145 Q60 184 150 151V200H0Z" fill="#101f3566" />
              <path d="M0 190 Q90 185 150 153V200H0Z" fill="#0a172b99" />
            </g>
          </svg>
          <strong>{w.title_ja}</strong>
          <small>
            {label(w.media_type)} / {w.year}
          </small>
        </>
      )}
    </div>
  )
}
export function Actions({ state: { entry, save, error } }: { state: ReturnType<typeof useEntry> }) {
  return (
    <div className="actions">
      <button aria-pressed={!!entry.clip} onClick={() => save({ clip: !entry.clip })}>
        {entry.clip ? '✓' : '＋'} Clip!
      </button>
      <button
        aria-pressed={!!entry.mark}
        onClick={() =>
          save({ mark: !entry.mark, status: entry.mark ? 'PLAN_TO_WATCH' : 'COMPLETED' })
        }
      >
        ✓ Mark!
      </button>
      {error && <small role="alert">保存できませんでした</small>}
    </div>
  )
}
export function Score({ work: w }: { work: Item }) {
  return (
    <div className="score">
      <b>★</b> {w.votes ? w.score.toFixed(2) : '—'}{' '}
      <small>({w.votes.toLocaleString('ja-JP')})</small>
    </div>
  )
}
export function Card({ work: w, position }: { work: Item; position?: number }) {
  const state = useEntry(w.id)
  return (
    <article className="card">
      <a href={'/works/' + encodeURIComponent(w.id)}>
        <Poster work={w} />
        {position && (
          <b className="rank" data-rank={position}>
            {position}
          </b>
        )}
        <div className="caption">
          <h3>{w.title_ja}</h3>
          <Score work={w} />
        </div>
      </a>
      <Actions state={state} />
    </article>
  )
}
