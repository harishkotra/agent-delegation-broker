import { Hono } from 'hono'
import { serveStatic } from '@hono/node-server/serve-static'
import type { Context } from 'hono'
import {
  mintToken,
  verifyToken,
  revokeToken,
  checkPolicy,
  getToken,
  listTokens,
  getAudits,
  getPublicKey,
} from './services/delegation.js'

const app = new Hono()

// Static demo UI (showcase page) — served from ./demo
app.use('/demo/*', serveStatic({ root: './' }))
app.get('/demo', serveStatic({ path: './demo/index.html' }))

app.get('/health', (c: Context) =>
  c.json({ status: 'ok', timestamp: new Date().toISOString(), version: '0.1.0' })
)

// Mint a delegation token
app.post('/delegate', async (c: Context) => {
  const body = await c.req.json()
  const { mainAgentId, subAgentId, policy } = body

  if (!mainAgentId || !subAgentId || !policy) {
    return c.json({ code: 'invalid_request', detail: 'Missing mainAgentId, subAgentId, or policy' }, 400)
  }

  const token = mintToken(mainAgentId, subAgentId, policy)
  return c.json({ token }, 201)
})

// Verify a delegation token
app.get('/verify/:tokenId', async (c: Context) => {
  const tokenId = c.req.param('tokenId') as string
  const chain = verifyToken(tokenId)
  if (!chain) {
    return c.json({ code: 'invalid_token', detail: 'Token is invalid, expired, or revoked' }, 401)
  }
  return c.json({ chain })
})

// Check policy (endpoint + amount)
app.post('/check', async (c: Context) => {
  const body = await c.req.json()
  const { tokenId, endpoint, amount } = body

  if (!tokenId) {
    return c.json({ code: 'invalid_request', detail: 'Missing tokenId' }, 400)
  }

  const result = checkPolicy(tokenId, endpoint || '/', amount || 0)
  return c.json(result)
})

// Revoke a token
app.post('/revoke/:tokenId', async (c: Context) => {
  const tokenId = c.req.param('tokenId') as string
  const success = revokeToken(tokenId)
  if (!success) {
    return c.json({ code: 'not_found', detail: `Token ${tokenId} not found` }, 404)
  }
  return c.json({ revoked: true, tokenId })
})

// Get token details
app.get('/tokens/:tokenId', async (c: Context) => {
  const tokenId = c.req.param('tokenId') as string
  const token = getToken(tokenId)
  if (!token) {
    return c.json({ code: 'not_found', detail: `Token ${tokenId} not found` }, 404)
  }
  return c.json({ token })
})

// List tokens
app.get('/tokens', async (c: Context) => {
  const mainAgentId = c.req.query('mainAgentId')
  const tokens = listTokens(mainAgentId)
  return c.json({ tokens, total: tokens.length })
})

// Get audit log
app.get('/audit', async (c: Context) => {
  const tokenId = c.req.query('tokenId')
  const audits = getAudits(tokenId)
  return c.json({ audits, total: audits.length })
})

// Get public key
app.get('/public-key', async (c: Context) => {
  return c.json({ publicKey: getPublicKey() })
})

export default app