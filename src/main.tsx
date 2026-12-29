import { createRoot } from 'react-dom/client'
import './index.css'

createRoot(document.getElementById('root')!).render(
  <main className="grid min-h-dvh place-content-center bg-[#F4F6F9] p-6 text-center text-slate-900">
    <h1 className="text-4xl font-bold"><span className="text-[#EAB308]" aria-hidden="true">★ </span>AniMark</h1>
    <p className="mt-3 text-slate-600">歴代アニメデータベースを準備中です。</p>
  </main>,
)
