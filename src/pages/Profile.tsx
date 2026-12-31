import { useContext, useState, useEffect, useRef } from 'react'
import { Account, api, localRows } from '../lib/entries'
import { avatarColors, wanted, statuses, type Profile, type Row } from '../lib/record'
import { STREAMING_PLATFORMS, getPlatform, type PlatformId } from '../lib/platforms'
import { buildMuseDailyPrompt } from '../lib/muse-match'
import type { Item } from '../lib/catalog'
import { Poster } from '../components/Card'

export function Avatar({
  user,
  size = 'md',
}: {
  user: Pick<Profile, 'name' | 'color'>
  size?: 'sm' | 'md' | 'lg'
}) {
  const letter = Array.from(user.name.trim())[0]?.toUpperCase() || 'A'
  return (
    <span
      className={'avatar avatar-' + size}
      style={{ background: user.color || '#E50914' }}
      aria-hidden="true"
    >
      {letter}
    </span>
  )
}

function AuthForm({ onDone, compact = false }: { onDone: () => void; compact?: boolean }) {
  const { google, refresh, maybeShowTutorial } = useContext(Account)!
  const [mode, setMode] = useState<'login' | 'register' | 'guest'>('login')
  const [error, fail] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    fail('')
    const data = new FormData(e.currentTarget)
    try {
      let createdHandle: string | undefined
      if (mode === 'login') {
        await api('/auth/login', 'POST', {
          handle: data.get('handle'),
          password: data.get('password'),
        })
      } else if (mode === 'register') {
        const res = (await api('/auth/register', 'POST', {
          displayName: data.get('name'),
          handle: data.get('handle'),
          password: data.get('password'),
        })) as { handle?: string }
        createdHandle = res?.handle
      } else {
        const res = (await api('/auth/guest', 'POST', {
          displayName: data.get('name'),
          handle: data.get('handle') || undefined,
        })) as { handle?: string }
        createdHandle = res?.handle
      }
      await refresh()
      onDone()
      if (createdHandle) maybeShowTutorial(createdHandle)
    } catch (err) {
      fail(err instanceof Error ? err.message : '通信に失敗しました')
    } finally {
      setBusy(false)
    }
  }
  return (
    <form className="auth-form" onSubmit={submit}>
      {!compact && <h2>アカウント</h2>}
      <div className="segments auth-tabs" role="tablist" aria-label="ログイン方法">
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'login'}
          aria-pressed={mode === 'login'}
          onClick={() => {
            setMode('login')
            fail('')
          }}
        >
          ログイン
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'register'}
          aria-pressed={mode === 'register'}
          onClick={() => {
            setMode('register')
            fail('')
          }}
        >
          新規登録
        </button>
      </div>
      {google && (
        <a className="google-btn" target="_self" href="/api/auth/google">
          Google でログイン
        </a>
      )}
      {mode !== 'login' && (
        <input
          required
          name="name"
          maxLength={40}
          autoComplete="nickname"
          placeholder="表示名（例：きざ）"
          aria-label="表示名"
        />
      )}
      <input
        required={mode !== 'guest'}
        name="handle"
        pattern="@?[A-Za-z0-9_]{3,24}"
        autoComplete="username"
        placeholder={mode === 'guest' ? 'ユーザーID（任意）' : 'ユーザーID（英数字と _ ）'}
        aria-label="ユーザーID"
      />
      {mode !== 'guest' && (
        <input
          required
          type="password"
          name="password"
          minLength={6}
          maxLength={128}
          autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
          placeholder={mode === 'register' ? 'パスワード（6文字以上）' : 'パスワード'}
          aria-label="パスワード"
        />
      )}
      {error && <p role="alert">{error}</p>}
      <button className="primary" disabled={busy}>
        {busy
          ? '処理中…'
          : mode === 'login'
            ? 'ログイン'
            : mode === 'register'
              ? 'アカウントを作成'
              : 'ゲストで試す'}
      </button>
      {mode !== 'guest' ? (
        <button
          type="button"
          className="text-link"
          onClick={() => {
            setMode('guest')
            fail('')
          }}
        >
          ゲストで試す
        </button>
      ) : (
        <button
          type="button"
          className="text-link"
          onClick={() => {
            setMode('register')
            fail('')
          }}
        >
          パスワード登録に戻る
        </button>
      )}
    </form>
  )
}

export function Login() {
  const { dialog } = useContext(Account)!
  return (
    <dialog
      ref={dialog}
      className="auth-dialog"
      aria-label="アカウント"
      onClick={(e) => {
        if (e.target === e.currentTarget) dialog.current?.close()
      }}
    >
      <div className="dialog-top">
        <h2>アカウント</h2>
        <button
          type="button"
          className="close-btn"
          aria-label="閉じる"
          onClick={() => dialog.current?.close()}
        >
          ×
        </button>
      </div>
      <AuthForm compact onDone={() => dialog.current?.close()} />
    </dialog>
  )
}

function EditProfileDialog({
  openRef,
}: {
  openRef: React.RefObject<HTMLDialogElement | null>
}) {
  const a = useContext(Account)!
  const user = a.user!
  const [name, setName] = useState(user.name)
  const [handle, setHandle] = useState(user.handle)
  const [bio, setBio] = useState(user.bio ?? '')
  const [color, setColor] = useState(user.color ?? '#E50914')
  const [curPw, setCurPw] = useState('')
  const [newPw, setNewPw] = useState('')
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    setName(user.name)
    setHandle(user.handle)
    setBio(user.bio ?? '')
    setColor(user.color ?? '#E50914')
  }, [user.name, user.handle, user.bio, user.color])

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    setErr('')
    setMsg('')
    try {
      const updated = (await api('/me', 'PATCH', {
        displayName: name,
        handle,
        bio,
        color,
      })) as Profile & { provider: string }
      a.setUser(updated)
      setMsg('保存しました')
    } catch (e) {
      setErr(e instanceof Error ? e.message : '保存できませんでした')
    } finally {
      setSaving(false)
    }
  }
  async function savePassword(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    setErr('')
    setMsg('')
    try {
      await api('/me/password', 'POST', {
        currentPassword: curPw || undefined,
        newPassword: newPw,
      })
      await a.refresh()
      setCurPw('')
      setNewPw('')
      setMsg(user.provider === 'guest' ? '本登録が完了しました' : 'パスワードを変更しました')
    } catch (e) {
      setErr(e instanceof Error ? e.message : '変更できませんでした')
    } finally {
      setSaving(false)
    }
  }

  return (
    <dialog
      ref={openRef}
      className="auth-dialog"
      aria-label="プロフィール編集"
      onClick={(e) => {
        if (e.target === e.currentTarget) openRef.current?.close()
      }}
    >
      <div className="dialog-top">
        <h2>プロフィール編集</h2>
        <button
          type="button"
          className="close-btn"
          aria-label="閉じる"
          onClick={() => openRef.current?.close()}
        >
          ×
        </button>
      </div>
      <form className="auth-form" onSubmit={saveProfile}>
        <div className="swatches" role="radiogroup" aria-label="アバターカラー">
          {avatarColors.map((c) => (
            <button
              key={c}
              type="button"
              className="swatch"
              style={{ background: c }}
              aria-label={c}
              aria-pressed={color === c}
              onClick={() => setColor(c)}
            />
          ))}
        </div>
        <input
          required
          maxLength={40}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="表示名"
          aria-label="表示名"
        />
        <input
          required
          pattern="[A-Za-z0-9_]{3,24}"
          value={handle}
          onChange={(e) => setHandle(e.target.value)}
          placeholder="ユーザーID"
          aria-label="ユーザーID"
        />
        <textarea
          rows={2}
          maxLength={160}
          value={bio}
          onChange={(e) => setBio(e.target.value)}
          placeholder="ひとこと"
          aria-label="自己紹介"
        />
        <button className="primary" disabled={saving}>
          保存
        </button>
      </form>
      <hr className="divider" />
      <form className="auth-form" onSubmit={savePassword}>
        <h3>{user.provider === 'guest' ? 'パスワード設定（本登録）' : 'パスワード変更'}</h3>
        {user.provider === 'password' && (
          <input
            required
            type="password"
            value={curPw}
            onChange={(e) => setCurPw(e.target.value)}
            autoComplete="current-password"
            placeholder="現在のパスワード"
            aria-label="現在のパスワード"
          />
        )}
        <input
          required
          type="password"
          minLength={6}
          maxLength={128}
          value={newPw}
          onChange={(e) => setNewPw(e.target.value)}
          autoComplete="new-password"
          placeholder="新しいパスワード（6文字以上）"
          aria-label="新しいパスワード"
        />
        <button disabled={saving}>
          {user.provider === 'guest' ? '本登録する' : '変更する'}
        </button>
      </form>
      {msg && <p className="ok-msg">{msg}</p>}
      {err && <p role="alert">{err}</p>}
    </dialog>
  )
}

export function PlatformPicker() {
  const a = useContext(Account)!
  const selected = a.platforms
  function toggle(id: PlatformId) {
    const next = selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]
    a.savePlatforms(next)
  }
  function makeMain(id: PlatformId) {
    const rest = selected.filter((x) => x !== id)
    a.savePlatforms([id, ...rest])
  }
  return (
    <section id="platforms" className="platform-card" aria-label="視聴プラットフォーム設定">
      <div className="platform-head">
        <h2 className="icon-title">
          <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true">
            <path d="M8 5v14l11-7z" />
          </svg>
          <span>配信サービス</span>
        </h2>
        <span className="plat-hint">★ メイン</span>
      </div>
      <div className="platform-tiles" role="group" aria-label="配信サービスを選択">
        {STREAMING_PLATFORMS.map((p) => {
          const idx = selected.indexOf(p.id)
          const active = idx >= 0
          const isMain = idx === 0
          return (
            <div
              key={p.id}
              className={'plat-tile-wrap' + (active ? ' is-active' : '') + (isMain ? ' is-main' : '')}
            >
              <button
                type="button"
                className="plat-tile-btn"
                aria-pressed={active}
                onClick={() => toggle(p.id)}
              >
                <span className="plat-icon" style={{ background: p.color }}>
                  {p.badge}
                </span>
                <span className="plat-name">{p.shortName}</span>
              </button>
              {active && (
                <button
                  type="button"
                  className={'plat-star-btn' + (isMain ? ' is-main' : '')}
                  aria-label={isMain ? p.name + '（メイン）' : p.name + 'をメインにする'}
                  title={isMain ? 'メイン' : 'メインにする'}
                  onClick={() => makeMain(p.id)}
                >
                  ★
                </button>
              )}
            </div>
          )
        })}
      </div>
    </section>
  )
}

type SyncState = {
  policy: string
  token: {
    id: string
    label: string
    prefix: string
    scope: string
    lastUsedAt: string | null
    createdAt: string
  } | null
  runs: Array<{
    id: string
    source: string
    added: number
    updated: number
    skipped: number
    unmatched: string[]
    syncedAt: string
  }>
  totals: { added: number; updated: number; runs: number }
}

function formatSyncTime(iso?: string | null) {
  if (!iso) return '未実行'
  const d = new Date(iso.endsWith('Z') ? iso : iso.replace(' ', 'T') + 'Z')
  if (Number.isNaN(d.getTime())) return iso.slice(0, 16)
  return d.toLocaleString('ja-JP', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function MuseSyncCard() {
  const a = useContext(Account)!
  const [state, setState] = useState<SyncState | null>(null)
  const [issuedToken, setIssuedToken] = useState<string>('')
  const [busy, setBusy] = useState(false)
  const [copiedKey, setCopiedKey] = useState(false)
  const [copiedPrompt, setCopiedPrompt] = useState(false)
  const [err, setErr] = useState('')

  useEffect(() => {
    if (!a.user) return
    api<SyncState>('/me/sync')
      .then(setState)
      .catch(() => {})
  }, [a.user])

  if (!a.user) return null

  const platformNames = a.platforms
    .map((id) => getPlatform(id)?.name)
    .filter((v): v is string => !!v)

  async function issueToken() {
    setBusy(true)
    setErr('')
    try {
      const res = (await api('/me/sync/token', 'POST', {})) as { token: string }
      setIssuedToken(res.token)
      const next = await api<SyncState>('/me/sync')
      setState(next)
    } catch (e) {
      setErr(e instanceof Error ? e.message : '発行できませんでした')
    } finally {
      setBusy(false)
    }
  }

  async function revokeToken() {
    if (!state?.token) return
    if (!confirm('Muse 連携キーを解除しますか？（既存の記録は消えません）')) return
    setBusy(true)
    setErr('')
    try {
      await api('/me/sync/token/' + encodeURIComponent(state.token.id), 'DELETE')
      setIssuedToken('')
      setState(await api<SyncState>('/me/sync'))
    } catch (e) {
      setErr(e instanceof Error ? e.message : '解除できませんでした')
    } finally {
      setBusy(false)
    }
  }

  async function copy(text: string, which: 'key' | 'prompt') {
    try {
      await navigator.clipboard.writeText(text)
      if (which === 'key') {
        setCopiedKey(true)
        setTimeout(() => setCopiedKey(false), 2000)
      } else {
        setCopiedPrompt(true)
        setTimeout(() => setCopiedPrompt(false), 2000)
      }
    } catch {
      /* Clipboard may be unavailable */
    }
  }

  const origin = typeof location === 'undefined' ? 'https://animark-db.pages.dev' : location.origin
  const promptText = buildMuseDailyPrompt(origin, platformNames)
  const linked = !!state?.token

  return (
    <section id="muse-sync" className="muse-card" aria-label="Muse 自動同期">
      <div className="muse-head">
        <h2 className="icon-title">
          <span className="muse-spark" aria-hidden="true">✦</span>
          <span>Muse 自動同期</span>
        </h2>
        <div className="muse-badges">
          <span className="safe-pill">🔒 削除なし</span>
          <span className={'status-pill' + (linked ? ' is-on' : '')}>
            {linked ? '● 連携中' : '未連携'}
          </span>
        </div>
      </div>

      <div className="muse-visual" aria-hidden="true">
        <span>📺 履歴・お気に入り</span>
        <i>→</i>
        <span>✦ Muse 毎日監視</span>
        <i>→</i>
        <span>🅰 自動反映</span>
      </div>

      {!linked ? (
        <button type="button" className="primary muse-cta" disabled={busy} onClick={issueToken}>
          {busy ? '発行中…' : '🔑 連携キーを発行'}
        </button>
      ) : (
        <div className="muse-body">
          {issuedToken && (
            <div className="muse-token-box">
              <code>{issuedToken.slice(0, 14)}••••••{issuedToken.slice(-4)}</code>
              <button
                type="button"
                className="primary"
                onClick={() => copy(issuedToken, 'key')}
              >
                {copiedKey ? 'コピー済 ✓' : 'キーをコピー'}
              </button>
            </div>
          )}

          <div className="muse-actions">
            <button
              type="button"
              className="primary muse-copy-prompt"
              onClick={() => copy(promptText, 'prompt')}
            >
              {copiedPrompt ? '✓ 毎日監視プロンプトをコピー済' : '📋 Muse 毎日監視プロンプトをコピー'}
            </button>
            <div className="muse-sub-actions">
              <button
                type="button"
                className="icon-chip"
                disabled={busy}
                title="キーを再発行"
                aria-label="キーを再発行"
                onClick={issueToken}
              >
                ↻ 再発行
              </button>
              <button
                type="button"
                className="icon-chip danger"
                disabled={busy}
                title="連携を解除"
                aria-label="連携を解除"
                onClick={revokeToken}
              >
                解除
              </button>
            </div>
          </div>

          <div className="muse-meta-row">
            <span>最終: {formatSyncTime(state?.token?.lastUsedAt)}</span>
            <span>累計: +{state?.totals.added ?? 0} / ↻{state?.totals.updated ?? 0}</span>
          </div>

          {!!state?.runs.length && (
            <div className="muse-runs">
              {state.runs.slice(0, 4).map((r) => (
                <div key={r.id} className="muse-run">
                  <span className="muse-run-src">{r.source}</span>
                  <span className="muse-run-nums">
                    +{r.added} / ↻{r.updated}
                  </span>
                  <small>{formatSyncTime(r.syncedAt)}</small>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      {err && <p role="alert">{err}</p>}
    </section>
  )
}

export function MyPage({ works, handle }: { works: Item[]; handle?: string }) {
  const a = useContext(Account)!
  const editRef = useRef<HTMLDialogElement>(null)
  const [profile, set] = useState<{ user: Profile; entries: Row[] }>()
  const [failed, fail] = useState(false)
  const [tab, select] = useState(handle ? 'ランキング' : 'すべて')
  const [syncing, sync] = useState(false)
  const [copied, setCopied] = useState(false)
  const [followingBusy, setFollowingBusy] = useState(false)
  useEffect(() => {
    if (handle)
      api<NonNullable<typeof profile>>('/users/' + encodeURIComponent(handle))
        .then(set)
        .catch(() => fail(true))
  }, [handle, a.user?.handle])
  if (handle && !profile) return failed ? 'プロフィールを取得できませんでした' : '読み込み中…'
  const user = handle ? profile?.user : a.user
  const isOwner = !handle || (!!a.user && a.user.handle === profile?.user.handle)
  const rows = handle ? (profile?.entries ?? []) : a.rows
  const filters: Record<string, (r: Row) => boolean> = {
    すべて: () => true,
    見たい: wanted,
    視聴中: (r) => r.status === 'WATCHING',
    視聴済: (r) => r.status === 'COMPLETED' || (!r.status && !!r.mark),
    ランキング: (r) => !!r.score,
  }
  const list = rows.filter(filters[tab])
  if (tab === 'ランキング') list.sort((x, y) => y.score! - x.score!)
  const local =
    a.ready && !handle && a.user ? localRows().filter((r) => !rows.some((s) => s.id === r.id)) : []
  const rated = rows.filter((r) => typeof r.score === 'number')
  const avg = rated.length
    ? (rated.reduce((sum, r) => sum + (r.score ?? 0), 0) / rated.length).toFixed(1)
    : '—'
  const completedCount = rows.filter(filters['視聴済']).length
  const wantedCount = rows.filter(filters['見たい']).length
  const catalog = new Map(works.map((w) => [w.id, w]))

  async function toggleFollow() {
    if (!profile) return
    if (!a.user) {
      a.dialog.current?.showModal()
      return
    }
    setFollowingBusy(true)
    try {
      const next = (await api(
        '/users/' + encodeURIComponent(profile.user.handle) + '/follow',
        profile.user.isFollowing ? 'DELETE' : 'PUT',
      )) as { following: boolean; followers: number }
      set({
        ...profile,
        user: { ...profile.user, isFollowing: next.following, followers: next.followers },
      })
    } finally {
      setFollowingBusy(false)
    }
  }

  async function copyShare() {
    if (!user) return
    const url = location.origin + '/u/' + encodeURIComponent(user.handle)
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      /* Clipboard may be unavailable */
    }
  }

  if (!handle && !a.user && !rows.length) {
    return (
      <section className="account-gate">
        <div className="gate-card">
          <h1>AniMark</h1>
          <AuthForm compact onDone={() => {}} />
        </div>
        <PlatformPicker />
      </section>
    )
  }

  return (
    <>
      {a.user && <EditProfileDialog openRef={editRef} />}
      <section className="profile">
        <div className="profile-card">
          <div className="profile-top">
            <div className="profile-head">
              <Avatar user={user ?? { name: 'G', color: '#334155' }} size="lg" />
              <div className="profile-meta">
                <h1>{user ? user.name : '端末内'}</h1>
                <p className="profile-handle">{user ? '@' + user.handle : '未ログイン'}</p>
                {user && (
                  <div className="follow-counts">
                    <span>
                      <b>{user.following ?? 0}</b> フォロー
                    </span>
                    <span>
                      <b>{user.followers ?? 0}</b> フォロワー
                    </span>
                  </div>
                )}
              </div>
            </div>

            {isOwner && a.user ? (
              <div className="profile-icon-bar">
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="プロフィール編集"
                  title="編集"
                  onClick={() => editRef.current?.showModal()}
                >
                  <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
                  </svg>
                </button>
                <button
                  type="button"
                  className={'icon-btn' + (copied ? ' is-ok' : '')}
                  aria-label="公開リンクを共有"
                  title="共有"
                  onClick={copyShare}
                >
                  {copied ? (
                    <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2.4">
                      <path d="M20 6L9 17l-5-5" />
                    </svg>
                  ) : (
                    <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2">
                      <path d="M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7M16 6l-4-4-4 4M12 2v13" />
                    </svg>
                  )}
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="使い方ガイド"
                  title="ガイド"
                  onClick={() => a.openTutorial()}
                >
                  <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2">
                    <circle cx="12" cy="12" r="9" />
                    <path d="M9.5 9a2.5 2.5 0 1 1 3.7 2.2c-.8.4-1.2 1-1.2 1.8m0 3.5h.01" />
                  </svg>
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="ログアウト"
                  title="ログアウト"
                  onClick={async () => {
                    if (
                      a.user?.provider === 'guest' &&
                      !confirm('ゲストはパスワード設定まで再ログインできません。ログアウトしますか？')
                    )
                      return
                    if (a.user?.provider !== 'guest' && !confirm('ログアウトしますか？')) return
                    try {
                      await api('/auth/logout', 'POST')
                      await a.refresh()
                    } catch {
                      a.setError('ログアウトできませんでした')
                    }
                  }}
                >
                  <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" />
                  </svg>
                </button>
              </div>
            ) : !handle ? (
              <button className="primary compact-login" onClick={() => a.dialog.current?.showModal()}>
                ログイン
              </button>
            ) : (
              <div className="profile-icon-bar">
                <button
                  type="button"
                  className={profile?.user.isFollowing ? 'icon-chip' : 'primary compact-follow'}
                  disabled={followingBusy}
                  onClick={toggleFollow}
                >
                  {profile?.user.isFollowing ? '✓' : '＋ フォロー'}
                </button>
                <button
                  type="button"
                  className={'icon-btn' + (copied ? ' is-ok' : '')}
                  aria-label="リンクをコピー"
                  onClick={copyShare}
                >
                  {copied ? '✓' : '↗'}
                </button>
              </div>
            )}
          </div>

          {user?.bio && <p className="profile-bio">{user.bio}</p>}

          <div className="profile-stats">
            <div className="stat-cell">
              <span className="stat-ic done" aria-hidden="true">✓</span>
              <b>{completedCount}</b>
              <small>視聴済</small>
            </div>
            <div className="stat-cell">
              <span className="stat-ic want" aria-hidden="true">＋</span>
              <b>{wantedCount}</b>
              <small>見たい</small>
            </div>
            <div className="stat-cell">
              <span className="stat-ic rate" aria-hidden="true">★</span>
              <b>{rated.length}</b>
              <small>評価</small>
            </div>
            <div className="stat-cell">
              <span className="stat-ic avg" aria-hidden="true">◎</span>
              <b>{avg}</b>
              <small>平均★</small>
            </div>
          </div>

          {local.length > 0 && (
            <div className="sync-banner">
              <span>📱 {local.length}件</span>
              <button
                className="primary"
                disabled={syncing}
                onClick={async () => {
                  sync(true)
                  for (const { id, ...entry } of local) {
                    if (!(await a.write(id, entry))) break
                    localStorage.removeItem('animark:' + id)
                  }
                  sync(false)
                }}
              >
                {syncing ? '同期中…' : '同期'}
              </button>
            </div>
          )}
        </div>

        {!handle && <PlatformPicker />}
        {!handle && a.user && <MuseSyncCard />}

        {!handle && (
          <div className="tabs profile-tabs">
            {Object.keys(filters).map((t) => (
              <button key={t} aria-pressed={tab === t} onClick={() => select(t)}>
                {t} {rows.filter(filters[t]).length || null}
              </button>
            ))}
          </div>
        )}
        {!list.length && <p className="empty-records">まだ記録がありません</p>}
        <div className="record-list">
          {list.map((r, i) => {
            const w = catalog.get(r.id)
            return (
              <div className="record" key={r.id}>
                {tab === 'ランキング' && <b className="record-rank">{i + 1}</b>}
                <a href={'/works/' + encodeURIComponent(r.id)}>
                  {w && <Poster work={w} />}
                  <div>
                    <strong>{w?.title_ja ?? r.id}</strong>
                    <small>
                      {r.score ? <b>★ {r.score.toFixed(1)}</b> : ''}{' '}
                      {!handle && statuses[r.status ?? (r.mark ? 'COMPLETED' : 'PLAN_TO_WATCH')]}{' '}
                      {r.episodes ? r.episodes + '話' : ''}
                    </small>
                  </div>
                </a>
                {!handle && (
                  <button
                    className="icon-btn record-del"
                    aria-label="削除"
                    title="削除"
                    onClick={() => confirm('この記録を削除しますか？') && a.write(r.id)}
                  >
                    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2">
                      <path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" />
                    </svg>
                  </button>
                )}
              </div>
            )
          })}
        </div>
      </section>
    </>
  )
}
