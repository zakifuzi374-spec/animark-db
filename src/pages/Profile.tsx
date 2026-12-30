import { useContext, useState, useEffect, useRef } from 'react'
import { Account, api, localRows } from '../lib/entries'
import { avatarColors, wanted, statuses, type Profile, type Row } from '../lib/record'
import { STREAMING_PLATFORMS, type PlatformId } from '../lib/platforms'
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
  const { google, refresh } = useContext(Account)!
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
      if (mode === 'login') {
        await api('/auth/login', 'POST', {
          handle: data.get('handle'),
          password: data.get('password'),
        })
      } else if (mode === 'register') {
        await api('/auth/register', 'POST', {
          displayName: data.get('name'),
          handle: data.get('handle'),
          password: data.get('password'),
        })
      } else {
        await api('/auth/guest', 'POST', {
          displayName: data.get('name'),
          handle: data.get('handle') || undefined,
        })
      }
      await refresh()
      onDone()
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
        placeholder={
          mode === 'guest'
            ? 'ユーザーID（任意・英数字と _ ）'
            : 'ユーザーID（英数字と _ で3〜24文字）'
        }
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
      {mode === 'guest' && (
        <small>ゲストはログアウト後に再ログインできません（後から本登録できます）。</small>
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
          パスワードなしでゲスト参加する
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
          パスワード付きアカウントに戻る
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
      setMsg('プロフィールを保存しました')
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
      setMsg(
        user.provider === 'guest'
          ? '本登録が完了しました（ID＋パスワードで再ログインできます）'
          : 'パスワードを変更しました',
      )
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
          rows={3}
          maxLength={160}
          value={bio}
          onChange={(e) => setBio(e.target.value)}
          placeholder="ひとこと自己紹介（好きなジャンル・推し作品など）"
          aria-label="自己紹介"
        />
        <button className="primary" disabled={saving}>
          プロフィールを保存
        </button>
      </form>
      <hr className="divider" />
      <form className="auth-form" onSubmit={savePassword}>
        <h3>{user.provider === 'guest' ? 'パスワード設定（本登録へ）' : 'パスワード変更'}</h3>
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
          {user.provider === 'guest' ? '本登録する' : 'パスワードを変更'}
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
    const next = selected.includes(id)
      ? selected.filter((x) => x !== id)
      : [...selected, id]
    a.savePlatforms(next)
  }
  return (
    <section id="platforms" className="platform-card" aria-label="視聴プラットフォーム設定">
      <div className="platform-head">
        <h2>視聴プラットフォーム</h2>
        {selected.length > 0 && <small>{selected.length}件選択中</small>}
      </div>
      <p className="platform-note">
        利用中のサービスを選ぶと作品ページに視聴リンクが表示され、先頭のサービスは作品キービジュアルのタップで直接開けます。
      </p>
      <div className="platform-grid" role="group" aria-label="配信サービスを選択">
        {STREAMING_PLATFORMS.map((p) => {
          const idx = selected.indexOf(p.id)
          const active = idx >= 0
          return (
            <button
              key={p.id}
              type="button"
              className={'platform-chip' + (active ? ' is-active' : '')}
              aria-pressed={active}
              onClick={() => toggle(p.id)}
            >
              <span className="plat-dot" style={{ background: p.color }} />
              <span>{p.name}</span>
              {idx === 0 && <em className="platform-main-badge">メイン</em>}
            </button>
          )
        })}
      </div>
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
    ? (rated.reduce((sum, r) => sum + (r.score ?? 0), 0) / rated.length).toFixed(2)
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
          <h1>AniMark アカウント</h1>
          <p>視聴記録・マイランキングをどの端末からも同期して共有できます。</p>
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
          <div className="profile-head">
            <Avatar user={user ?? { name: 'G', color: '#334155' }} size="lg" />
            <div className="profile-meta">
              <h1>{user ? user.name : '端末内の記録'}</h1>
              <p className="profile-handle">
                {user ? '@' + user.handle : '未ログイン（この端末に保存中）'}
              </p>
              {user?.bio && <p className="profile-bio">{user.bio}</p>}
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

          <div className="profile-stats">
            <div>
              <b>{completedCount}</b>
              <small>視聴済</small>
            </div>
            <div>
              <b>{wantedCount}</b>
              <small>見たい</small>
            </div>
            <div>
              <b>{rated.length}</b>
              <small>評価</small>
            </div>
            <div>
              <b>{avg}</b>
              <small>平均★</small>
            </div>
          </div>

          <div className="profile-actions">
            {isOwner && a.user ? (
              <>
                <button className="primary" onClick={() => editRef.current?.showModal()}>
                  プロフィール編集
                </button>
                <button onClick={copyShare}>{copied ? 'コピーしました ✓' : '公開リンクを共有'}</button>
                <button
                  onClick={async () => {
                    if (
                      a.user?.provider === 'guest' &&
                      !confirm(
                        'ゲストはパスワードを設定するまで再ログインできません。ログアウトしますか？',
                      )
                    )
                      return
                    try {
                      await api('/auth/logout', 'POST')
                      await a.refresh()
                    } catch {
                      a.setError('ログアウトできませんでした')
                    }
                  }}
                >
                  ログアウト
                </button>
              </>
            ) : !handle ? (
              <button className="primary" onClick={() => a.dialog.current?.showModal()}>
                ログイン・新規登録して同期
              </button>
            ) : (
              <>
                <button
                  className={profile?.user.isFollowing ? '' : 'primary'}
                  disabled={followingBusy}
                  onClick={toggleFollow}
                >
                  {profile?.user.isFollowing ? 'フォロー中 ✓' : '＋ フォローする'}
                </button>
                <button onClick={copyShare}>{copied ? 'コピーしました ✓' : 'リンクをコピー'}</button>
              </>
            )}
          </div>

          {local.length > 0 && (
            <div className="sync-banner">
              <span>未同期の端末記録が {local.length} 件あります</span>
              <button
                className="primary"
                disabled={syncing}
                onClick={async () => {
                  if (!confirm('未登録の作品をアカウントへ同期します。評価とレビューは公開されます。'))
                    return
                  sync(true)
                  for (const { id, ...entry } of local) {
                    if (!(await a.write(id, entry))) break
                    localStorage.removeItem('animark:' + id)
                  }
                  sync(false)
                }}
              >
                {syncing ? '同期中…' : 'アカウントへ同期'}
              </button>
            </div>
          )}
        </div>

        {!handle && <PlatformPicker />}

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
                  <button onClick={() => confirm('この記録を削除しますか？') && a.write(r.id)}>
                    削除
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
