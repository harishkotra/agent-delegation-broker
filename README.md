# Agent Delegation Broker

A policy broker for agent-to-agent delegation with scoped signing authority. Main agents mint delegation tokens for sub-agents with spend caps, endpoint allow-lists, TTL, and rate limits — the broker signs each token with Ed25519, verifies signatures, enforces policy, revokes on demand, and records everything in an audit trail.

It also ships with an **interactive browser demo** so you can click through the whole lifecycle instead of guessing from curl commands.

> **Status:** MVP / reference implementation. Signing keys are generated in memory on every start, and all tokens + audits are lost on restart. No real funds move. See [Roadmap](#roadmap--ideas-for-contributors) before considering production use.

<img width="2912" height="3412" alt="screencapture-localhost-3100-demo-2026-12-03-23_31_27" src="https://github.com/user-attachments/assets/cc8a0b2c-9168-4bcd-8170-5e3a00ff050b" />

https://github.com/user-attachments/assets/4e823ef7-f242-42d9-a570-edb7b577e52f

---

## Table of contents

- [Quick start](#quick-start)
- [Interactive demo](#interactive-demo)
- [The problem](#the-problem)
- [Architecture](#architecture)
- [Project structure](#project-structure)
- [Technologies](#technologies)
- [API reference](#api-reference)
- [Code walkthrough](#code-walkthrough)
- [How the signing works](#how-the-signing-works)
- [Docker](#docker)
- [Testing & quality checks](#testing--quality-checks)
- [Forking & contributing](#forking--contributing)
- [Roadmap & ideas for contributors](#roadmap--ideas-for-contributors)
- [Links](#links)

---

## Quick start

Requirements: **Node.js 22+** and npm.

```bash
cd agent-delegation-broker
npm install
npm run dev          # tsx watch src/index.ts — hot reload
```

The API starts on `http://localhost:3000`:

```bash
curl http://localhost:3000/health
# {"status":"ok","timestamp":"...","version":"0.1.0"}
```

> If port 3000 is occupied: `PORT=3100 npm run dev`

### Production build

```bash
npm run build        # tsc → dist/
npm start            # node dist/index.js
```

### Environment

`.env.example` is present; the only variable used by the entry point is `PORT` (default `3000`). `src/db.ts` also reads `DATABASE_URL` but is currently unused scaffolding — no database is required.

---

## Interactive demo

A browser page that calls the **real API** and displays live JSON responses — useful for understanding the flow, screenshots, and screen recordings.

```bash
PORT=3100 npm run dev
```

Open **http://127.0.0.1:3100/demo** (or `http://localhost:3000/demo` if 3000 is free). The page provides:

1. **Mint form** — main agent, sub-agent, spend cap, TTL, rate limit, allowed endpoints → `POST /delegate`.
2. **Token card** — token ID, scope, cap, expiry, active/revoked status, signature preview.
3. **Verify / Check / Revoke** — each with a step tracker; verify calls `GET /verify/:id`, check calls `POST /check` with endpoint + amount, revoke calls `POST /revoke/:id`.
4. **"▶ Run full flow automatically"** — one click chains all four steps.
5. **Live audit trail** — refreshes after every action; color-coded by event type.
6. **Service public key** — loaded on page load via `GET /public-key`; a green health badge polls `GET /health`.

![Demo UI](demo/screenshot.png)

The demo is plain HTML/CSS/JS in `demo/index.html`, served by the same Hono process via `serveStatic` — no second server, no CORS config, no build step. Design: solid layered surfaces (no gradients), translucent sticky header with `backdrop-filter`, iOS system colors, size-specific type tracking, instant `:active` press feedback, and `prefers-reduced-motion` / `prefers-reduced-transparency` / `prefers-contrast` support.

> Because the keypair is in-memory, **restarting the server changes the public key and clears all tokens and audit events.** The demo notes this on screen.

---

## The problem

Every app in the TAP ecosystem gets its own agent. But there's no delegation primitive: a main agent can't spawn sub-agents with scoped permissions. Without delegation, every sub-agent would need its own card step and its own key. The Agent Delegation Broker fills that gap with a standard flow:

1. Main agent mints a token for a sub-agent, embedding a policy.
2. Token is signed by the broker's Ed25519 key.
3. Sub-agent presents the token; the broker verifies the signature.
4. Policy checks gate the endpoint and amount on each request.
5. Main agent can revoke at any time.
6. Every event is audit-logged.

---

## Architecture

```
┌─────────────────────┐      fetch() JSON       ┌──────────────────────────────┐
│  Browser (demo UI)  │ ───────────────────────► │  Hono app (src/server.ts)    │
│  demo/index.html    │ ◄─────────────────────── │  REST routes + serveStatic   │
└─────────────────────┘      JSON responses      └──────────────┬───────────────┘
                                                                 │ imports
                                                                 ▼
                                                  ┌──────────────────────────────┐
                                                  │ Service layer                │
                                                  │ src/services/delegation.ts   │
                                                  │ Ed25519 sign/verify, Maps,   │
                                                  │ policy logic, audit log      │
                                                  └──────────────┬───────────────┘
                                                                 ▼
                                                  ┌──────────────────────────────┐
                                                  │ tweetnacl / tweetnacl-util   │
                                                  │ Types (src/types.ts)         │
                                                  └──────────────────────────────┘
```

Full delegation lifecycle:

```
Main agent                Broker routes                Service layer (Maps)
     │                         │                              │
     │── POST /delegate ──────►│                              │
     │                         │── mintToken() ──────────────►│  sign(JSON(token))
     │◄── { token + signature }│◄─────────────────────────────│  tokens.set(id,…)
     │                         │                              │  audits.push(mint)
     │  Sub-agent presents token                              │
     │── GET /verify/:id ─────►│── verifyToken() ────────────►│  verify(signature)
     │◄── { chain, verified } ─│◄─────────────────────────────│  audits.push(verify)
     │── POST /check ─────────►│── checkPolicy() ────────────►│  endpoint + spendCap
     │◄── { allowed } ─────────│◄─────────────────────────────│  audits.push(violation?)
     │── POST /revoke/:id ────►│── revokeToken() ────────────►│  revoked = true
     │◄── { revoked } ─────────│◄─────────────────────────────│  audits.push(revoke)
```

Design notes:

- **Routes stay thin.** `server.ts` validates presence of fields and delegates; logic is testable without HTTP.
- **Crypto lives in one place** — `services/delegation.ts` owns the keypair and all sign/verify calls.
- **Types are shared** between routes and services via `src/types.ts`.
- **`src/db.ts` is unused scaffolding** for a future Postgres/Drizzle persistence layer.

---

## Project structure

```
agent-delegation-broker/
├── .env.example             # PORT template
├── .gitignore               # node_modules, dist, .env, logs, OS/editor junk
├── Dockerfile               # multi-stage Node 22; copies dist/ AND demo/
├── README.md                # this file
├── BLOG.md                  # developer write-up
├── PLAN.md                  # original build plan
├── LINKEDIN_POST.md         # <300-char LinkedIn copy
├── X_THREAD.md              # 2-tweet X thread
├── package.json             # scripts + dependencies
├── tsconfig.json            # strict TS, NodeNext, ESM, esModuleInterop
├── demo/
│   ├── index.html           # interactive Apple-style showcase UI
│   └── screenshot.png       # ready-to-use showcase screenshot
├── dist/                    # generated by npm run build (git-ignored)
└── src/
    ├── index.ts             # serve() on PORT
    ├── server.ts            # Hono routes + serveStatic for /demo
    ├── db.ts                # unused Postgres/Drizzle scaffold
    ├── types.ts             # shared interfaces
    └── services/
        └── delegation.ts    # Ed25519 signing, Maps, policy, audit log
```

---

## Technologies

| Layer | Choice | Why |
|-------|--------|-----|
| Runtime | **Node.js 22** | LTS, native `crypto.randomUUID` |
| Language | **TypeScript 5.5** (strict, NodeNext, ESM) | Type-safe service layer |
| HTTP framework | **Hono 4** + **@hono/node-server** | Tiny, fast, `serveStatic` for the demo |
| Crypto | **tweetnacl** (Ed25519), **tweetnacl-util** (base64) | Small, audited, dependency-light signing |
| Validation / logging / persistence | **Zod**, **pino**, **Drizzle + postgres.js** | Installed, ready to wire in |
| Dev tooling | **tsx**, **Vitest**, **ESLint**, **drizzle-kit** | Hot reload, tests, lint, migrations |
| Demo UI | **Vanilla HTML/CSS/JS** | No build step, same-origin via `serveStatic` |
| Packaging | **Multi-stage Docker** (`node:22-alpine`) | Slim runtime image with `dist/` + `demo/` |

---

## API reference

All responses are JSON. Base URL defaults to `http://localhost:3000`.

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/health` | Health check — `{ status, timestamp, version }` |
| `POST` | `/delegate` | Mint a signed delegation token (body: `mainAgentId`, `subAgentId`, `policy`) |
| `GET` | `/verify/:tokenId` | Verify signature + validity (401 if invalid/expired/revoked) |
| `POST` | `/check` | Check policy (body: `tokenId`, `endpoint`, `amount`) |
| `POST` | `/revoke/:tokenId` | Revoke a token |
| `GET` | `/tokens/:tokenId` | Get token details |
| `GET` | `/tokens` | List tokens (optional `?mainAgentId=`) |
| `GET` | `/audit` | Get audit log (optional `?tokenId=`) |
| `GET` | `/public-key` | Get the service Ed25519 public key |
| `GET` | `/demo` | Interactive demo UI (static HTML) |

### Example requests

```bash
# Mint a delegation token
curl -X POST http://localhost:3000/delegate \
  -H 'Content-Type: application/json' \
  -d '{
    "mainAgentId": "main-agent-1",
    "subAgentId": "shopping-agent",
    "policy": {
      "spendCap": 100,
      "allowedEndpoints": ["/pay", "/cart"],
      "ttlSeconds": 3600,
      "rateLimitPerMinute": 30
    }
  }'
```

```bash
# Verify (use the id from the response)
curl http://localhost:3000/verify/<tokenId>

# Enforce policy
curl -X POST http://localhost:3000/check \
  -H 'Content-Type: application/json' \
  -d '{"tokenId":"<tokenId>","endpoint":"/pay","amount":50}'
# {"allowed":true}

# Revoke
curl -X POST http://localhost:3000/revoke/<tokenId>

# Inspect
curl http://localhost:3000/audit
curl http://localhost:3000/public-key
```

Example mint response:

```json
{
  "token": {
    "id": "61d20c95-f10b-...",
    "mainAgentId": "main-agent-1",
    "subAgentId": "shopping-agent",
    "policy": {
      "spendCap": 100,
      "allowedEndpoints": ["/pay", "/cart"],
      "ttlSeconds": 3600,
      "rateLimitPerMinute": 30
    },
    "issuedAt": "2026-12-03T17:55:23.107Z",
    "expiresAt": "2026-12-03T18:55:23.107Z",
    "revoked": false,
    "signature": "y1yRApwztq..."
  }
}
```

---

## Code walkthrough

### Entry point — `src/index.ts`

```ts
import { serve } from '@hono/node-server'
import app from './server.js'

const PORT = Number(process.env.PORT) || 3000

serve({ fetch: app.fetch, port: PORT }, (info) => {
  console.log(`Agent Delegation Broker listening on :${info.port}`)
})
```

### Serving the demo + a route — `src/server.ts`

```ts
const app = new Hono()

// Static demo UI (showcase page) — served from ./demo
app.use('/demo/*', serveStatic({ root: './' }))
app.get('/demo', serveStatic({ path: './demo/index.html' }))

app.post('/delegate', async (c: Context) => {
  const body = await c.req.json()
  const { mainAgentId, subAgentId, policy } = body
  if (!mainAgentId || !subAgentId || !policy) {
    return c.json({ code: 'invalid_request', detail: 'Missing …' }, 400)
  }
  const token = mintToken(mainAgentId, subAgentId, policy)
  return c.json({ token }, 201)
})
```

### Signing & verification — `src/services/delegation.ts`

```ts
import nacl from 'tweetnacl'
import naclUtil from 'tweetnacl-util'

// tweetnacl-util is CommonJS (`export = util`); Node's ESM loader cannot
// provide named exports, so use the default (namespace) import instead.
const { encodeBase64, decodeBase64 } = naclUtil

const keyPair = nacl.sign.keyPair()

function signToken(token: Omit<DelegationToken, 'signature'>): string {
  const msgBytes = new TextEncoder().encode(JSON.stringify(token))
  return encodeBase64(nacl.sign.detached(msgBytes, keyPair.secretKey))
}

function verifyTokenSignature(token: DelegationToken): boolean {
  const { signature, ...rest } = token
  const msgBytes = new TextEncoder().encode(JSON.stringify(rest))
  return nacl.sign.detached.verify(msgBytes, decodeBase64(signature), keyPair.publicKey)
}
```

> This default-import pattern is the fix for the common ESM error
> `SyntaxError: The requested module 'tweetnacl-util' does not provide an export named 'decodeBase64'`.

### Policy enforcement

```ts
export function checkPolicy(tokenId: string, endpoint: string, amount: number) {
  const chain = verifyToken(tokenId)
  if (!chain) return { allowed: false, reason: 'Invalid or expired token' }
  const { policy } = chain

  if (policy.allowedEndpoints.length > 0 &&
      !policy.allowedEndpoints.includes(endpoint)) {
    return { allowed: false, reason: `Endpoint ${endpoint} not allowed` }
  }
  if (amount > policy.spendCap) {
    return { allowed: false, reason: `Amount ${amount} exceeds spend cap ${policy.spendCap}` }
  }
  return { allowed: true }
}
```

### Shared types — `src/types.ts`

```ts
export interface DelegationPolicy {
  spendCap: number
  allowedEndpoints: string[]
  ttlSeconds: number
  rateLimitPerMinute: number
}

export interface DelegationToken {
  id: string
  mainAgentId: string
  subAgentId: string
  policy: DelegationPolicy
  issuedAt: string
  expiresAt: string
  revoked: boolean
  signature: string
}
```

### Demo UI — `demo/index.html`

```js
async function call(method, path, body) {
  const res = await fetch(base() + path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  })
  const data = await res.json()
  setResp(method + ' ' + path, res.status, data, !res.ok)
  return { ok: res.ok, data }
}
```

---

## How the signing works

- On startup, a fresh **Ed25519 keypair** is generated in memory (`nacl.sign.keyPair()`).
- Minting serializes the token **without** its signature to JSON, signs those bytes, and stores the base64 signature in the token.
- Verification removes the `signature` field, re-serializes the *same* object, and checks the detached signature against the public key.
- Because the object key order is preserved by `JSON.stringify`, verification succeeds reliably.
- `GET /public-key` exposes the key so external systems can verify tokens independently.
- **Restarting the server invalidates every previously minted token** — there is no persisted key.

Security notes: this is a reference implementation. Before production you'd need key persistence/rotation, authentication on mint/check endpoints, replay protection, and enforcement of `rateLimitPerMinute` (currently stored but not checked).

---

## Docker

```bash
docker build -t agent-delegation-broker .
docker run -p 3000:3000 agent-delegation-broker
# demo → http://localhost:3000/demo
```

The multi-stage Dockerfile builds with `npm ci && npm run build`, then a slim runtime stage copies `package*.json`, `dist/`, **and `demo/`** (so the demo route works in the container), installs production dependencies only, and runs `node dist/index.js`.

---

## Testing & quality checks

```bash
npm run build   # tsc — passes
npm run lint    # eslint src --ext .ts
npm test        # vitest run — currently exits 1: no test files yet
```

`npm test` reporting "No test files found" is expected in the MVP — see the roadmap for the first tests worth adding.

---

## Forking & contributing

1. **Fork** on GitHub, then clone your fork:
   ```bash
   git clone https://github.com/<your-user>/agent-delegation-broker.git
   cd agent-delegation-broker
   ```
2. **Install & run:**
   ```bash
   npm install
   PORT=3100 npm run dev   # demo at http://127.0.0.1:3100/demo
   ```
3. **Branch:** `git checkout -b feature/my-change`.
4. **Make a change.** Good first contributions:
   - Add Vitest tests for `mintToken`, `verifyToken`, `checkPolicy`, and `revokeToken` so `npm test` passes.
   - Enforce `rateLimitPerMinute` (currently stored but not used).
   - Add Zod validation for `/delegate` and `/check` bodies.
5. **Verify:** `npm run build && npm run lint && npm test`.
6. **Commit & push:** `git commit -am "Add …" && git push origin feature/my-change`.
7. **Open a PR** describing the change and how you tested it.

Conventions: keep routes thin, put logic in `src/services/`, extend `src/types.ts` for new shapes, and update this README + the API table when adding endpoints. The demo is dependency-free HTML/CSS/JS — keep it that way.

---

## Roadmap & ideas for contributors

- [ ] **Vitest coverage** for the service layer (signing, verify, expiry, revocation, policy) so `npm test` is green.
- [ ] **Rate limiting** — actually enforce `rateLimitPerMinute`.
- [ ] **Persistence** — import `src/db.ts`, replace `Map`s with Drizzle tables, add migrations and persist the signing key.
- [ ] **Key rotation** with a key ID baked into tokens.
- [ ] **Auth** on `/delegate` and `/revoke` so only the owning main agent can act.
- [ ] **Replay protection** — nonce/jti tracking on `/check`.
- [ ] **Zod validation** of all request bodies.
- [ ] **Structured logging** with the already-installed pino.
- [ ] **Full state machine** — sessions moving `created → verified → spent`, linking tokens to TRIDs/agent IDs.
- [ ] **Demo UI polish** — copy-as-cURL buttons, light/dark toggle, keyboard navigation.
- [ ] **CI** — GitHub Actions running build + lint + tests on PRs.

---

## Links

- [Visa CLI Docs](https://app.visacli.sh/docs)
- [Agent identity](https://app.visacli.sh/docs/agent-identity.md)
- [Message signing](https://app.visacli.sh/docs/message-signing.md)

---

Built by [Harish Kotra](https://harishkotra.me) · [Checkout my other builds](https://dailybuild.xyz)
