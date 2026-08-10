import type { ParsedTransactionWithMeta } from '@solana/web3.js'
import type { TradeTick, TradeSide } from './types.js'

function uiAmount(balance: any): number {
  if (balance?.uiTokenAmount?.uiAmount != null) return Number(balance.uiTokenAmount.uiAmount)
  const raw = Number(balance?.uiTokenAmount?.amount ?? 0)
  const decimals = Number(balance?.uiTokenAmount?.decimals ?? 0)
  return raw / 10 ** decimals
}

export function decodeTrade(
  tx: ParsedTransactionWithMeta | null,
  mint: string | null,
  signature: string,
  slot: number,
  txOk: boolean,
  exactSide?: TradeSide
): TradeTick {
  const ts = Date.now()
  if (!tx || !mint) return { signature, ts, slot, wallet:null, side:'UNKNOWN', tokenAmount:null, solAmount:null, txOk }

  const keys = tx.transaction.message.accountKeys
  const signerIndex = keys.findIndex(k => k.signer)
  const wallet = signerIndex >= 0 ? keys[signerIndex].pubkey.toBase58() : null
  const preToken = tx.meta?.preTokenBalances ?? []
  const postToken = tx.meta?.postTokenBalances ?? []

  const ownerMatches = (x:any) => x.mint === mint && (!wallet || x.owner === wallet)
  const pre = preToken.filter(ownerMatches).reduce((a:any,b:any)=>a+uiAmount(b),0)
  const post = postToken.filter(ownerMatches).reduce((a:any,b:any)=>a+uiAmount(b),0)
  const tokenDelta = post - pre

  let solDelta = 0
  if (signerIndex >= 0 && tx.meta?.preBalances && tx.meta?.postBalances) {
    solDelta = (tx.meta.postBalances[signerIndex] - tx.meta.preBalances[signerIndex]) / 1e9
  }

  let side: TradeSide = exactSide ?? 'UNKNOWN'
  // Token deltas are the strongest generic signal. SOL includes fees, so only use its absolute size for flow.
  if (!exactSide && tokenDelta > 0) side = 'BUY'
  if (!exactSide && tokenDelta < 0) side = 'SELL'

  return {
    signature, ts, slot, wallet, side,
    tokenAmount: Math.abs(tokenDelta) || null,
    solAmount: Math.abs(solDelta) || null,
    txOk
  }
}
