import { Hono } from 'hono'
import { handle } from 'hono/cloudflare-pages'

const app = new Hono<{ Bindings: { DB: D1Database } }>().basePath('/api')

app.get('/health', async (c) => {
  try {
    await c.env.DB.prepare('SELECT 1').first()
    return c.json({ ok: true })
  } catch {
    return c.json({ ok: false }, 503)
  }
})

export const onRequest = handle(app)
