import { Account, useAccount } from './lib/entries'
import { Login, MyPage } from './pages/Profile'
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
      if (link.pathname === location.pathname && link.closest('nav')) {
        window.scrollTo(0, 0)
        return
      }
      history.pushState(null, '', link.href)
      navigate(location.pathname)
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
  return (
    <Account.Provider value={account}>
      <header>
        <nav>
          <a href="/" className="logo">
            <img src="/icon.svg" alt="" />
            AniMark
          </a>
          <a href="/" aria-current={!path ? 'page' : undefined}>
            ランキング
          </a>
          <a href={searchLink} aria-current={explore ? 'page' : undefined}>
            作品検索
          </a>
          <a href="/me" aria-current={path === '/me' ? 'page' : undefined}>
            マイページ
          </a>
        </nav>
      </header>
      <Login />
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
            作品が見つかりません。ランキングへ戻る
          </a>
        )}
      </main>
      <footer>
        作品データ Wikidata / Wikipedia (
        <a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a>) / AniList /
        Jikan
        <p>
          <a className="tmdb" href="https://www.themoviedb.org/">
            TMDB
          </a>{' '}
          This product uses the TMDB API but is not endorsed or certified by TMDB.
        </p>
        <a href="https://github.com/zakifuzi374-spec/animark-db/issues/new">
          権利者の方へ・削除要請
        </a>
      </footer>
      <nav className="bottom">
        <a href="/" aria-current={!path ? 'page' : undefined}>
          ランキング
        </a>
        <a href={searchLink} aria-current={explore ? 'page' : undefined}>
          作品検索
        </a>
        <a href="/me" aria-current={path === '/me' ? 'page' : undefined}>
          マイページ
        </a>
      </nav>
    </Account.Provider>
  )
}
createRoot(document.getElementById('root')!).render(<App />)

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {})
}
