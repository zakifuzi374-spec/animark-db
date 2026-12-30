import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Work } from '../../scripts/work'
import { japaneseDate, period, label, load, type Item } from '../lib/catalog'
import { statuses } from '../lib/record'
import { api, useEntry } from '../lib/entries'
import { getPlatform, platformWatchUrl } from '../lib/platforms'
import { Artwork, Poster, Score } from '../components/Card'

export function Review({
  name,
  score,
  body,
  spoiler,
}: {
  name: string
  score: number | null
  body: string
  spoiler: boolean
}) {
  const [open, set] = useState(false)
  return (
    <article className="review">
      <b>
        {name} {score ? '★ ' + score.toFixed(1) : ''}
      </b>
      {spoiler ? (
        <button aria-expanded={open} onClick={() => set(!open)}>
          {open ? 'ネタバレを隠す' : 'ネタバレを表示'}
          <span aria-hidden={!open}>{body}</span>
        </button>
      ) : (
        <p>{body}</p>
      )}
    </article>
  )
}
function External({ url, title }: { url?: string; title: string }) {
  return url && /^https?:\/\//i.test(url) && !url.includes('example.invalid') ? (
    <a className="external" href={url} target="_blank" rel="noreferrer">
      {title} ↗
    </a>
  ) : null
}
export function RecordForm({
  state,
  featured = false,
}: {
  featured?: boolean
  state: ReturnType<typeof useEntry>
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const { entry, save } = state
  const [score, rate] = useState(entry.score ?? 0)
  const [status, choose] = useState(entry.status ?? 'COMPLETED')
  const modal = (
    <dialog
      onCancel={(e) => e.currentTarget.querySelector('form')?.reset()}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          dialog.current?.close()
          dialog.current?.querySelector('form')?.reset()
        }
      }}
      ref={dialog}
      aria-label="評価とレビュー"
    >
      <form
        key={JSON.stringify(entry)}
        onSubmit={async (e) => {
          e.preventDefault()
          const data = new FormData(e.currentTarget)
          const saved = await save({
            status,
            episodes:
              status === 'WATCHING' ? Number(data.get('episodes')) : (entry.episodes ?? 0),
            mark: status === 'COMPLETED',
            score: score || null,
            body: String(data.get('body')).trim(),
            spoiler: data.has('spoiler'),
          })
          if (saved) dialog.current?.close()
        }}
      >
        <div className="stars" role="group" aria-label="評価">
          {[1, 2, 3, 4, 5].map((n) => (
            <span key={n}>
              {[n - 0.5, n].map((v) => (
                <button
                  key={v}
                  type="button"
                  aria-label={'★ ' + v.toFixed(1)}
                  aria-pressed={score === v}
                  className={score >= v ? 'lit' : ''}
                  onClick={() => rate(score === v ? 0 : v)}
                >
                  <span aria-hidden="true">★</span>
                </button>
              ))}
            </span>
          ))}
        </div>
        <small>
          {state.account?.user ? '評価とレビューは公開されます' : 'この端末にのみ保存されます'}
        </small>
        <div className="chips" role="group" aria-label="視聴状況">
          {Object.entries(statuses).map(([k, v]) => (
            <button
              type="button"
              key={k}
              aria-pressed={status === k}
              onClick={() => choose(k as keyof typeof statuses)}
            >
              {v}
            </button>
          ))}
        </div>
        {status === 'WATCHING' && (
          <label>
            視聴話数
            <input
              type="number"
              required
              name="episodes"
              min="0"
              max="99999"
              defaultValue={entry.episodes ?? 0}
            />
          </label>
        )}
        <textarea
          name="body"
          maxLength={4000}
          aria-label="レビュー"
          placeholder="感想を書く（任意）"
          rows={5}
          defaultValue={entry.body}
        />
        <label>
          <input name="spoiler" type="checkbox" defaultChecked={entry.spoiler} /> ネタバレあり
        </label>
        {state.error && <p role="alert">保存できませんでした</p>}
        <button className="primary" type="submit">
          保存
        </button>
        <button
          type="button"
          onClick={() => {
            dialog.current?.close()
            dialog.current?.querySelector('form')?.reset()
          }}
        >
          キャンセル
        </button>
      </form>
    </dialog>
  )
  return (
    <>
      <button
        type="button"
        className="primary"
        onClick={(e) => {
          e.stopPropagation()
          rate(entry.score ?? 0)
          choose(entry.status ?? 'COMPLETED')
          dialog.current?.showModal()
        }}
      >
        {entry.score
          ? '★ ' + entry.score.toFixed(1) + ' 編集'
          : featured
            ? '★ 評価する'
            : '★ 評価・記録する'}
      </button>
      {typeof document !== 'undefined' ? createPortal(modal, document.body) : modal}
    </>
  )
}
export function Detail({ works, work: w }: { works: Item[]; work: Item }) {
  const state = useEntry(w.id)
  const { entry, account } = state
  type Live = {
    score: number
    votes: number
    clip_count: number
    mark_count: number
    histogram: number[]
    reviews: {
      name: string
      score: number | null
      body: string
      spoiler: boolean
      handle: string
    }[]
  }
  const [live, update] = useState<Live>()
  const persisted = account?.user ? JSON.stringify(entry) : ''
  useEffect(() => {
    let active = true
    api<Live>('/works/' + encodeURIComponent(w.id) + '/live')
      .then((data) => {
        if (active) update(data)
      })
      .catch(() => {
        if (active) update(undefined)
      })
    return () => {
      active = false
    }
  }, [w.id, persisted])
  const [detail, set] = useState<Work>()
  const [failed, fail] = useState(false)
  useEffect(() => {
    load<Work[]>('buckets/' + w.bucket)
      .then((rows) => {
        const row = rows.find((x) => x.id === w.id)
        if (row) set(row)
        else fail(true)
      })
      .catch(() => fail(true))
  }, [w])
  const d = detail
  const stats = live ? { ...w, ...live } : w
  const streams =
    d?.streaming_links.filter(
      (s) => /^https?:\/\//i.test(s.url) && !s.url.includes('example.invalid'),
    ) ?? []
  const [tab, select] = useState('作品情報')
  const tabs = ['作品情報', '主題歌', 'キャスト', '関連作', 'レビュー']
  const empty =
    d &&
    ((tab === '主題歌' && !d.themes.length) ||
      (tab === 'キャスト' && !d.credits.length) ||
      (tab === '関連作' && !d.relations.length) ||
      (tab === 'レビュー' &&
        !(live ? live.reviews : d.reviews)?.length &&
        !(!account?.user && entry.body)))
  const studio = '/explore?studio=' + encodeURIComponent(w.studio ?? '')
  const season = '/explore?year=' + w.year + (w.cour ? '&cour=' + w.cour : '')
  const selectedPlatforms = (account?.platforms ?? [])
    .map((id) => getPlatform(id))
    .filter((p): p is NonNullable<typeof p> => !!p)
  const primaryPlatform = selectedPlatforms[0]
  const primaryUrl = primaryPlatform
    ? platformWatchUrl(primaryPlatform.id, w.title_ja, streams)
    : ''
  return (
    <div className="detail">
      <div className="hero">
        <Artwork work={w} />
        {primaryPlatform && (
          <a
            className="hero-watch-layer"
            href={primaryUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`${w.title_ja} を ${primaryPlatform.name} で見る`}
          >
            <span className="hero-watch-pill">
              <span className="plat-dot" style={{ background: primaryPlatform.color }} />
              ▶ {primaryPlatform.shortName} で見る ↗
            </span>
          </a>
        )}
        <button
          className="back"
          aria-label="戻る"
          onClick={() => (history.state?.from ? history.back() : location.assign('/'))}
        >
          ←
        </button>
        <div className="copy">
          {stats.votes > 0 && w.votes > 0 && <small>歴代 {works.indexOf(w) + 1} 位</small>}
          <h1>{w.title_ja}</h1>
          <div className="meta">
            <Score work={stats} />
            <a href={season}>{period(w)}</a>
            {!!d?.episodes && <span>全{d.episodes}話</span>}
            {w.studio && <a href={studio}>{w.studio} ▸</a>}
          </div>
          <div className="actions">
            <RecordForm state={state} />
            <button aria-pressed={!!entry.clip} onClick={() => state.save({ clip: !entry.clip })}>
              {entry.clip ? '✓' : '＋'} マイリスト
            </button>
            <button
              aria-pressed={!!entry.mark}
              onClick={() =>
                state.save({
                  mark: !entry.mark,
                  status: entry.mark ? 'PLAN_TO_WATCH' : 'COMPLETED',
                })
              }
            >
              ✓ 視聴済
            </button>
          </div>
          <div className="watch-links" aria-label="配信プラットフォーム">
            {selectedPlatforms.length > 0 ? (
              <>
                {selectedPlatforms.map((plat) => (
                  <a
                    key={plat.id}
                    className="watch-pill"
                    href={platformWatchUrl(plat.id, w.title_ja, streams)}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <span className="plat-dot" style={{ background: plat.color }} />
                    {plat.name} ↗
                  </a>
                ))}
                <a className="watch-edit" href="/me#platforms">
                  設定
                </a>
              </>
            ) : (
              <a className="watch-setup" href="/me#platforms">
                ▶ 視聴プラットフォームを設定（Prime Video / Netflix 等）›
              </a>
            )}
          </div>
          {state.error && <small role="alert">保存できませんでした</small>}
        </div>
      </div>
      {d && hasJapaneseSynopsis(d.synopsis) && <Synopsis text={d.synopsis} />}
      <div className="tabs">
        {tabs.map((t) => (
          <button key={t} aria-pressed={tab === t} onClick={() => select(t)}>
            {t}
          </button>
        ))}
      </div>
      <div className="info">
        <div key={tab} className="tab-panel">
        {failed ? (
          <p role="alert">詳細を読み込めませんでした。再読み込みしてください。</p>
        ) : empty ? (
          <p>{tab}はまだありません。</p>
        ) : !d ? (
          '読み込み中…'
        ) : (
          <>
            {tab === '関連作' && (
              <section>
                <h2>関連作品</h2>
                <div className="related">
                  {d.relations.map((r, i) => {
                    const other = works.find((x) => x.id === r.to_work_id)
                    return other ? (
                      <a key={i} href={'/works/' + encodeURIComponent(other.id)}>
                        {label(r.relation_type)} →<Poster work={other} />
                        {other.title_ja}
                      </a>
                    ) : (
                      <span key={i}>
                        {label(r.relation_type)} {r.title}
                      </span>
                    )
                  })}
                </div>
              </section>
            )}
            {tab === '主題歌' && (
              <section>
                <h2>OP / ED 主題歌</h2>

                {d.themes.map((t, i) => (
                  <div className="song" key={i}>
                    <b>{t.theme_type}</b>
                    <div>
                      {t.title}
                      <small>
                        {t.artist} {t.episodes_note}
                      </small>
                    </div>
                    <External title="MV" url={t.mv_url} />
                  </div>
                ))}
              </section>
            )}
            {tab === '作品情報' && (
              <section>
                {w.genres.length > 0 && (
                  <div className="detail-genres">
                    {w.genres.map((g) => (
                      <a key={g} href={'/explore?genre=' + encodeURIComponent(g)}>
                        {label(g)}
                      </a>
                    ))}
                  </div>
                )}
                <div className="props">
                  <a href={season}>
                    <small>放送・公開</small>
                    {d.start_date ? japaneseDate(d.start_date) : period(w)}
                    {d.end_date && ' 〜 ' + japaneseDate(d.end_date)} ▸
                  </a>
                  {d.source_type && (
                    <a href={'/explore?source=' + d.source_type}>
                      <small>原作</small>
                      {label(d.source_type)} ▸
                    </a>
                  )}
                </div>
                {streams.length > 0 && (
                  <>
                    <h2>国内配信</h2>
                    {streams.map((s, i) => (
                      <External key={i} title={s.service_name} url={s.url} />
                    ))}
                  </>
                )}
              </section>
            )}
            {tab === 'キャスト' && (
              <section>
                {' '}
                {d.credits.map((c, i) => (
                  <dl key={i}>
                    <dt>{label(c.role_type)}</dt>
                    <dd>
                      {c.person_name} {c.character_name && '（' + c.character_name + '）'}
                    </dd>
                  </dl>
                ))}
              </section>
            )}
            {tab === '作品情報' &&
              stats.votes > 0 &&
              (live?.histogram ?? d.histogram)?.some(Boolean) && (
                <section>
                  <h2>評価分布</h2>

                  {(live ? [5, 4.5, 4, 3.5, 3, 2.5, 2, 1.5, 1, 0.5] : [5, 4, 3, 2, 1]).map((n) => {
                    const count = live
                      ? live.histogram[n * 2 - 1]
                      : (d.histogram?.[n - 1] ?? 0) + Number(Math.ceil(entry.score ?? 0) === n)
                    return (
                      <div className="bar" key={n}>
                        ★ {n}
                        <progress
                          aria-label={'星' + n}
                          value={count}
                          max={Math.max(
                            1,
                            live ? live.votes : (d.histogram ? w.votes : 0) + Number(!!entry.score),
                          )}
                        />
                        {count}
                      </div>
                    )
                  })}
                </section>
              )}
            {tab === 'レビュー' && (
              <section>
                <h2>レビュー</h2>
                {!account?.user && entry.body && (
                  <Review
                    key={entry.body + entry.spoiler}
                    name="自分（端末内）"
                    score={entry.score ?? null}
                    body={entry.body}
                    spoiler={!!entry.spoiler}
                  />
                )}
                {live
                  ? live.reviews.map((r) => (
                      <div key={r.handle + r.body + r.spoiler}>
                        <a href={'/u/' + r.handle}>@{r.handle}</a>
                        <Review {...r} />
                      </div>
                    ))
                  : d.reviews?.map((r, i) => <Review key={i} {...r} />)}
              </section>
            )}
          </>
        )}
        </div>
      </div>
    </div>
  )
}

function Synopsis({ text }: { text: string }) {
  const [full, toggle] = useState(false)
  return (
    <p>
      {full ? text : text.slice(0, 220)}
      {text.length > 220 && (
        <button aria-expanded={full} onClick={() => toggle(!full)}>
          {full ? '閉じる' : '… 続きを読む'}
        </button>
      )}
    </p>
  )
}

export function hasJapaneseSynopsis(text?: string | null): text is string {
  return !!text && /[ぁ-んァ-ヶ]/.test(text)
}
