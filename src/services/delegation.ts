import { DelegationToken, DelegationPolicy, DelegationChain, DelegationAudit } from '../types.js'
import nacl from 'tweetnacl'
import naclUtil from 'tweetnacl-util'

// tweetnacl-util is a CommonJS module (`export = util`), so Node's ESM loader
// cannot provide named exports. Use the default (namespace) import instead.
const { encodeBase64, decodeBase64 } = naclUtil

const keyPair = nacl.sign.keyPair()

const tokens = new Map<string, DelegationToken>()
const audits: DelegationAudit[] = []

function signToken(token: Omit<DelegationToken, 'signature'>): string {
  const message = JSON.stringify(token)
  const msgBytes = new TextEncoder().encode(message)
  const sig = nacl.sign.detached(msgBytes, keyPair.secretKey)
  return encodeBase64(sig)
}

function verifyTokenSignature(token: DelegationToken): boolean {
  const { signature, ...rest } = token
  const message = JSON.stringify(rest)
  const msgBytes = new TextEncoder().encode(message)
  const sigBytes = decodeBase64(signature)
  return nacl.sign.detached.verify(msgBytes, sigBytes, keyPair.publicKey)
}

export function getPublicKey(): string {
  return encodeBase64(keyPair.publicKey)
}

export function mintToken(mainAgentId: string, subAgentId: string, policy: DelegationPolicy): DelegationToken {
  const now = new Date()
  const expiresAt = new Date(now.getTime() + policy.ttlSeconds * 1000)

  const tokenData: Omit<DelegationToken, 'signature'> = {
    id: crypto.randomUUID(),
    mainAgentId,
    subAgentId,
    policy,
    issuedAt: now.toISOString(),
    expiresAt: expiresAt.toISOString(),
    revoked: false,
  }

  const signature = signToken(tokenData)
  const token: DelegationToken = { ...tokenData, signature }

  tokens.set(token.id, token)

  audits.push({
    id: crypto.randomUUID(),
    tokenId: token.id,
    action: 'mint',
    agentId: mainAgentId,
    details: `Delegated to ${subAgentId} with spend cap ${policy.spendCap}`,
    timestamp: now.toISOString(),
  })

  return token
}

export function verifyToken(tokenId: string): DelegationChain | null {
  const token = tokens.get(tokenId)
  if (!token) return null

  // Check revoked
  if (token.revoked) {
    audits.push({
      id: crypto.randomUUID(),
      tokenId,
      action: 'revoke',
      agentId: token.subAgentId,
      details: 'Token is revoked',
      timestamp: new Date().toISOString(),
    })
    return null
  }

  // Check expired
  if (new Date() > new Date(token.expiresAt)) {
    audits.push({
      id: crypto.randomUUID(),
      tokenId,
      action: 'expire',
      agentId: token.subAgentId,
      details: 'Token has expired',
      timestamp: new Date().toISOString(),
    })
    return null
  }

  // Verify signature
  const sigValid = verifyTokenSignature(token)
  if (!sigValid) return null

  audits.push({
    id: crypto.randomUUID(),
    tokenId,
    action: 'verify',
    agentId: token.subAgentId,
    details: 'Token verified successfully',
    timestamp: new Date().toISOString(),
  })

  return {
    mainAgentId: token.mainAgentId,
    subAgentId: token.subAgentId,
    tokenId: token.id,
    verified: true,
    policy: token.policy,
  }
}

export function revokeToken(tokenId: string): boolean {
  const token = tokens.get(tokenId)
  if (!token) return false

  token.revoked = true
  tokens.set(tokenId, token)

  audits.push({
    id: crypto.randomUUID(),
    tokenId,
    action: 'revoke',
    agentId: token.mainAgentId,
    details: 'Token revoked by main agent',
    timestamp: new Date().toISOString(),
  })

  return true
}

export function checkPolicy(tokenId: string, endpoint: string, amount: number): { allowed: boolean; reason?: string } {
  const chain = verifyToken(tokenId)
  if (!chain) return { allowed: false, reason: 'Invalid or expired token' }

  const { policy } = chain

  // Check endpoint
  if (policy.allowedEndpoints.length > 0 && !policy.allowedEndpoints.includes(endpoint)) {
    audits.push({
      id: crypto.randomUUID(),
      tokenId,
      action: 'policy_violation',
      agentId: chain.subAgentId,
      details: `Endpoint ${endpoint} not in allowed list`,
      timestamp: new Date().toISOString(),
    })
    return { allowed: false, reason: `Endpoint ${endpoint} not allowed` }
  }

  // Check spend cap
  if (amount > policy.spendCap) {
    audits.push({
      id: crypto.randomUUID(),
      tokenId,
      action: 'policy_violation',
      agentId: chain.subAgentId,
      details: `Amount ${amount} exceeds spend cap ${policy.spendCap}`,
      timestamp: new Date().toISOString(),
    })
    return { allowed: false, reason: `Amount ${amount} exceeds spend cap ${policy.spendCap}` }
  }

  return { allowed: true }
}

export function getToken(tokenId: string): DelegationToken | undefined {
  return tokens.get(tokenId)
}

export function listTokens(mainAgentId?: string): DelegationToken[] {
  const all = Array.from(tokens.values())
  if (mainAgentId) return all.filter(t => t.mainAgentId === mainAgentId)
  return all
}

export function getAudits(tokenId?: string): DelegationAudit[] {
  if (tokenId) return audits.filter(a => a.tokenId === tokenId)
  return audits
}