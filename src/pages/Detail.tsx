import { useEffect, useRef, useState } from 'react'
import type { Work } from '../../scripts/work'
import { label, load, type Item } from '../lib/catalog'
import { statuses } from '../lib/record'
import { api, useEntry } from '../lib/entries'
import { Actions, Poster, Score } from '../components/Card'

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
function RecordForm({ state }: { state: ReturnType<typeof useEntry> }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const { entry, save } = state
  const [score, rate] = useState(entry.score ?? 0)
  const [status, choose] = useState(entry.status ?? 'COMPLETED')
  return (
    <>
      <button
        className="primary"
        onClick={() => {
          rate(entry.score ?? 0)
          choose(entry.status ?? 'COMPLETED')
          dialog.current?.showModal()
        }}
      >
        {entry.score ? '★ ' + entry.score.toFixed(1) + ' 編集' : '評価・レビューを書く'}
      </button>
      <dialog
        onCancel={(e) => e.currentTarget.querySelector('form')?.reset()}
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
          <label>
            視聴状況{' '}
            <select
              name="status"
              value={status}
              onChange={(e) => choose(e.target.value as keyof typeof statuses)}
            >
              {Object.entries(statuses).map(([k, v]) => (
                <option value={k} key={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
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
          <button type="submit" className="primary">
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
  return (
    <div className="detail">
      <aside>
        <Poster work={w} />
        <Actions state={state} />
        <RecordForm state={state} />
      </aside>
      <div className="intro">
        <small>
          {stats.votes > 0 && w.votes > 0 && '歴代 ' + (works.indexOf(w) + 1) + ' 位 / '}
          {label(w.media_type)}・{w.year}年{label(w.cour)}
        </small>
        <h1>{w.title_ja}</h1>
        {w.title_en && w.title_en !== w.title_ja && <small>{w.title_en}</small>}
        <Score work={stats} />
        {live && stats.votes > 0 && live.clip_count + live.mark_count > 0 && (
          <small>
            Clip! {live.clip_count} ・ Mark! {live.mark_count}
          </small>
        )}
        {!account?.user && (
          <button className="login" onClick={() => account?.dialog.current?.showModal()}>
            ログイン・かんたん参加
          </button>
        )}
      </div>
      <div className="info">
        {failed ? (
          <p role="alert">詳細を読み込めませんでした。再読み込みしてください。</p>
        ) : !d ? (
          '読み込み中…'
        ) : (
          <>
            {d.synopsis && (
              <section>
                <h2>あらすじ</h2>
                {d.synopsis}
              </section>
            )}
            {d.relations.length > 0 && (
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
            {d.themes.length > 0 && (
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
            <section>
              <h2>作品情報</h2>
              <dl>
                <dt>制作会社</dt>
                <dd>{d.studio || '—'}</dd>
                <dt>原作</dt>
                <dd>{label(d.source_type) || '—'}</dd>
                <dt>ジャンル</dt>
                <dd>{w.genres.join('・') || '—'}</dd>
                <dt>放送・公開</dt>
                <dd>
                  {d.start_date || w.year + '年'}
                  {d.end_date && ' 〜 ' + d.end_date} {d.episodes && '全' + d.episodes + '話'}
                </dd>
              </dl>
              {d.credits.map((c, i) => (
                <dl key={i}>
                  <dt>{label(c.role_type)}</dt>
                  <dd>
                    {c.person_name} {c.character_name && '（' + c.character_name + '）'}
                  </dd>
                </dl>
              ))}
              {streams.length > 0 && (
                <>
                  <h2>国内配信</h2>
                  {streams.map((s, i) => (
                    <External key={i} title={s.service_name} url={s.url} />
                  ))}
                </>
              )}
            </section>
            {stats.votes > 0 && (live?.histogram ?? d.histogram)?.some(Boolean) && (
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
              {(account?.user || !entry.body) &&
                !(live ? live.reviews : d.reviews)?.length &&
                'レビューはまだありません'}
            </section>
          </>
        )}
      </div>
    </div>
  )
}
