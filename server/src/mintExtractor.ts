import type { ParsedTransactionWithMeta } from '@solana/web3.js'

const SYSTEM_PROGRAMS = new Set([
  '11111111111111111111111111111111',
  'ComputeBudget111111111111111111111111111111',
  'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',
  'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'
])

export function extractCandidateMint(tx: ParsedTransactionWithMeta | null): string | null {
  if (!tx) return null

  const post = tx.meta?.postTokenBalances ?? []
  const pre = new Set((tx.meta?.preTokenBalances ?? []).map(x => x.mint))
  const newlySeen = post.map(x => x.mint).find(m => !pre.has(m))
  if (newlySeen) return newlySeen

  const keys = tx.transaction.message.accountKeys
    .map(k => k.pubkey.toBase58())
    .filter(k => !SYSTEM_PROGRAMS.has(k))

  return keys.at(-1) ?? null
}
