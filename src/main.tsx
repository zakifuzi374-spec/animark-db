import { Logo } from './components/Logo'
import { Onboarding } from './components/Onboarding'
import { Account, useAccount } from './lib/entries'
import { Avatar, Login, MyPage } from './pages/Profile'
import { createRoot } from 'react-dom/client'
import { useState, useEffect } from 'react'
import { rank, load, type Item } from './lib/catalog'
import { Catalog } from './pages/Catalog'
import { Detail } from './pages/Detail'
import './index.css'

function App() {
  const account = useAccount()
  const [works, set] = useState<Item[]>()
  const [failed, fail] = useState(false)
  useEffect(() => {
    load<Item[]>('index-lite')
      .then((rows) => set(rows.sort(rank)))
      .catch(() => fail(true))
  }, [])
  const [searchLink, remember] = useState('/explore')
  const [pathname, navigate] = useState(location.pathname)
  useEffect(() => {
    function back() {
      navigate(location.pathname)
    }
    function follow(event: MouseEvent) {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      )
        return
      const link = event.target instanceof Element ? event.target.closest('a') : null
      if (!link || link.target || link.origin !== location.origin) return
      event.preventDefault()
      if (link.href === location.href && link.closest('nav')) {
        window.scrollTo(0, 0)
        return
      }
      history.pushState({ from: location.pathname + location.search }, '', link.href)
      navigate(location.pathname)
      window.dispatchEvent(new Event('catalogchange'))
      window.scrollTo(0, 0)
    }
    document.addEventListener('click', follow)
    window.addEventListener('popstate', back)
    return () => {
      document.removeEventListener('click', follow)
      window.removeEventListener('popstate', back)
    }
  }, [])
  const path = pathname.replace(/\/$/, '')
  const explore = path === '/explore'
  const work = works?.find((w) => '/works/' + encodeURIComponent(w.id) === path)
  const links = [
    ['/', 'ホーム', 'M3 10L12 3L21 10V21H15V14H9V21H3Z'],
    [searchLink, 'さがす', 'M17 17L22 22M19 11A8 8 0 1 1 3 11A8 8 0 1 1 19 11'],
    ['/me', 'マイリスト', 'M16 7A4 4 0 1 1 8 7A4 4 0 1 1 16 7M4 21Q4 14 12 14T20 21Z'],
  ].map(([url, name, icon], i) => (
    <a
      key={name}
      href={url}
      aria-label={name}
      aria-current={(!path ? 0 : explore ? 1 : path === '/me' ? 2 : -1) === i ? 'page' : undefined}
    >
      <svg
        width="22"
        height="22"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      >
        <path d={icon} />
      </svg>
      <span>{name}</span>
    </a>
  ))
  return (
    <Account.Provider value={account}>
      {!work && (
        <header>
          <Logo />
          <nav>{links}</nav>
          <div className="header-right">
            <div className="tools">{links.slice(1, 2)}</div>
            {account.user ? (
              <a className="account-chip" href="/me" aria-label="マイページ">
                <Avatar user={account.user} size="sm" />
              </a>
            ) : (
              <button
                className="login-pill"
                onClick={() => account.dialog.current?.showModal()}
              >
                ログイン
              </button>
            )}
          </div>
        </header>
      )}
      <Login />
      <Onboarding
        onGoMuse={() => {
          if (location.pathname !== '/me') {
            history.pushState({}, '', '/me#muse')
            navigate('/me')
            window.dispatchEvent(new Event('catalogchange'))
          }
          setTimeout(() => {
            document.getElementById('muse-sync')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
          }, 80)
        }}
      />
      <main>
        {account.error && (
          <p role="alert">
            {account.error} <button onClick={() => account.setError('')}>閉じる</button>
          </p>
        )}
        {failed ? (
          <button onClick={() => location.reload()}>読み込み失敗・再試行</button>
        ) : !works ? (
          '読み込み中…'
        ) : path === '/me' || path.startsWith('/u/') ? (
          <MyPage key={path} works={works} handle={path === '/me' ? undefined : path.slice(3)} />
        ) : work ? (
          <Detail key={path} works={works} work={work} />
        ) : !path || explore ? (
          <Catalog key={path} works={works} explore={explore} remember={remember} />
        ) : (
          <a href="/" aria-current={!path ? 'page' : undefined}>
            作品が見つかりません。ホームへ戻る
          </a>
        )}
      </main>
      <footer>
        <details className="credit">
          <summary>出典・権利表記</summary>
          <p>
            Wikidata / Wikipedia (
            <a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a>) / AniList /
            Jikan ・{' '}
            <a className="tmdb" href="https://www.themoviedb.org/">
              TMDB
            </a>{' '}
            This product uses the TMDB API but is not endorsed or certified by TMDB. ・{' '}
            <a href="https://github.com/zakifuzi374-spec/animark-db/issues/new">削除要請</a>
          </p>
        </details>
      </footer>
      <nav className="bottom">{links}</nav>{' '}
    </Account.Provider>
  )
}
createRoot(document.getElementById('root')!).render(<App />)

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {})
}
