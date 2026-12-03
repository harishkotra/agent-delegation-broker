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

export interface DelegationChain {
  mainAgentId: string
  subAgentId: string
  tokenId: string
  verified: boolean
  policy: DelegationPolicy
}

export interface DelegationAudit {
  id: string
  tokenId: string
  action: 'mint' | 'verify' | 'revoke' | 'expire' | 'policy_violation'
  agentId: string
  details: string
  timestamp: string
}