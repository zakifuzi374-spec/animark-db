import { useContext, useState } from 'react'
import { Account } from '../lib/entries'
import { STREAMING_PLATFORMS, type PlatformId } from '../lib/platforms'

export function Onboarding({ onGoMuse }: { onGoMuse?: () => void }) {
  const a = useContext(Account)
  const [step, setStep] = useState(0)
  if (!a) return null

  const selected = a.platforms
  function toggle(id: PlatformId) {
    const next = selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]
    a?.savePlatforms(next)
  }

  function finish(goMuse = false) {
    a?.markTutorialSeen(a.user?.handle)
    a?.tutorial.current?.close()
    setStep(0)
    if (goMuse) onGoMuse?.()
  }

  return (
    <dialog
      ref={a.tutorial}
      className="onboarding-dialog"
      aria-label="AniMark ガイド"
      onCancel={() => {
        a.markTutorialSeen(a.user?.handle)
        setStep(0)
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) finish(false)
      }}
    >
      <div className="onb-head">
        <div className="onb-dots" aria-hidden="true">
          {[0, 1, 2].map((i) => (
            <span key={i} className={step === i ? 'is-on' : ''} />
          ))}
        </div>
        <button type="button" className="onb-skip" onClick={() => finish(false)}>
          スキップ
        </button>
      </div>

      {step === 0 && (
        <div className="onb-stage">
          <div className="onb-hero-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="32" height="32" fill="currentColor">
              <path d="M8 5v14l11-7z" />
            </svg>
          </div>
          <h2>使う配信サービスを選ぶ</h2>
          <p className="onb-sub">先頭が ★ メインになります</p>
          <div className="onb-plat-grid" role="group" aria-label="配信サービス">
            {STREAMING_PLATFORMS.map((p) => {
              const idx = selected.indexOf(p.id)
              const active = idx >= 0
              return (
                <button
                  key={p.id}
                  type="button"
                  className={'plat-tile' + (active ? ' is-active' : '')}
                  aria-pressed={active}
                  onClick={() => toggle(p.id)}
                >
                  <span className="plat-icon" style={{ background: p.color }}>
                    {p.badge}
                  </span>
                  <span className="plat-name">{p.shortName}</span>
                  {idx === 0 && <span className="plat-star" aria-label="メイン">★</span>}
                </button>
              )
            })}
          </div>
        </div>
      )}

      {step === 1 && (
        <div className="onb-stage">
          <div className="onb-hero-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="32" height="32" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M12 2l3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21 7 14.2 2 9.3l6.9-1z" />
            </svg>
          </div>
          <h2>かんたん3ステップ</h2>
          <div className="onb-cards">
            <div className="onb-mini">
              <span className="onb-badge red">▶</span>
              <div>
                <strong>画像タップで直行</strong>
                <small>作品詳細のKVから即再生</small>
              </div>
            </div>
            <div className="onb-mini">
              <span className="onb-badge gold">★</span>
              <div>
                <strong>0.5刻みで評価</strong>
                <small>自分だけのランキング作成</small>
              </div>
            </div>
            <div className="onb-mini">
              <span className="onb-badge blue">＋</span>
              <div>
                <strong>見たいをストック</strong>
                <small>今期・歴代をワンタップ管理</small>
              </div>
            </div>
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="onb-stage">
          <div className="onb-hero-icon muse" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="32" height="32" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M12 3v3m0 12v3M3 12h3m12 0h3M5.6 5.6l2.1 2.1m8.6 8.6 2.1 2.1m0-12.8-2.1 2.1m-8.6 8.6-2.1 2.1" />
            </svg>
          </div>
          <h2>Muse で毎日自動まとめ</h2>
          <div className="onb-flow" aria-hidden="true">
            <span>📺 配信履歴</span>
            <i>→</i>
            <span>✦ Muse</span>
            <i>→</i>
            <span>🅰 AniMark</span>
          </div>
          <div className="onb-pills">
            <span>🔒 削除なし・追加のみ</span>
            <span>⏰ 毎日自動で反映</span>
          </div>
        </div>
      )}

      <div className="onb-foot">
        {step > 0 ? (
          <button type="button" className="onb-back" onClick={() => setStep(step - 1)}>
            戻る
          </button>
        ) : (
          <span />
        )}
        {step < 2 ? (
          <button type="button" className="primary onb-next" onClick={() => setStep(step + 1)}>
            次へ →
          </button>
        ) : (
          <div className="onb-done-group">
            <button type="button" className="onb-muse-go" onClick={() => finish(true)}>
              ✦ Muse連携へ
            </button>
            <button type="button" className="primary onb-next" onClick={() => finish(false)}>
              はじめる
            </button>
          </div>
        )}
      </div>
    </dialog>
  )
}
