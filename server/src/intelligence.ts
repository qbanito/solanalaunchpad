import { Connection, ParsedTransactionWithMeta, PublicKey } from '@solana/web3.js'
import type { CurveIntelligence, TokenIntelligence } from './types.js'

const EMPTY_TOKEN: TokenIntelligence = {
  creator: null, creatorSol: null, supply: null, decimals: null,
  mintAuthority: null, freezeAuthority: null, top1Pct: null, top5Pct: null,
  recentTx60s: 0, uniqueSigners60s: 0
}

export class IntelligenceService {
  constructor(
    private connection: Connection,
    private launchProgramId: PublicKey
  ) {}

  async inspect(tx: ParsedTransactionWithMeta | null, mint: string | null, creatorHint: string | null = null) {
    const [token, launchId] = await Promise.all([
      this.inspectToken(tx, mint, creatorHint),
      this.findLaunchState(tx)
    ])
    return { token, launchId }
  }

  private async inspectToken(tx: ParsedTransactionWithMeta | null, mint: string | null, creator: string | null): Promise<TokenIntelligence> {
    if (!mint) return { ...EMPTY_TOKEN, creator }

    const pk = new PublicKey(mint)
    const now = Math.floor(Date.now() / 1000)

    const [mintInfo, largest, signatures, creatorBalance] = await Promise.allSettled([
      this.connection.getParsedAccountInfo(pk, 'confirmed'),
      this.connection.getTokenLargestAccounts(pk, 'confirmed'),
      this.connection.getSignaturesForAddress(pk, { limit: 50 }, 'confirmed'),
      creator ? this.connection.getBalance(new PublicKey(creator), 'confirmed') : Promise.resolve(null)
    ])

    let supply: number | null = null
    let decimals: number | null = null
    let mintAuthority: string | null = null
    let freezeAuthority: string | null = null

    if (mintInfo.status === 'fulfilled') {
      const data: any = mintInfo.value.value?.data
      if (data && typeof data === 'object' && 'parsed' in data) {
        const info = data.parsed?.info
        decimals = info?.decimals ?? null
        supply = info?.supply != null && decimals != null ? Number(info.supply) / 10 ** decimals : null
        mintAuthority = info?.mintAuthority ?? null
        freezeAuthority = info?.freezeAuthority ?? null
      }
    }

    let top1Pct: number | null = null
    let top5Pct: number | null = null
    if (largest.status === 'fulfilled' && supply && supply > 0) {
      const amounts = largest.value.value.map(x => Number(x.uiAmountString ?? 0))
      top1Pct = amounts.length ? (amounts[0] / supply) * 100 : 0
      top5Pct = (amounts.slice(0, 5).reduce((a,b)=>a+b,0) / supply) * 100
    }

    let recentTx60s = 0
    let uniqueSigners60s = 0
    if (signatures.status === 'fulfilled') {
      const recent = signatures.value.filter(s => (s.blockTime ?? 0) >= now - 60)
      recentTx60s = recent.length
      // Signature list does not expose signers, so count distinct signatures as a conservative activity proxy.
      uniqueSigners60s = new Set(recent.map(s => s.signature)).size
    }

    return {
      creator,
      creatorSol: creatorBalance.status === 'fulfilled' && creatorBalance.value != null
        ? creatorBalance.value / 1e9 : null,
      supply, decimals, mintAuthority, freezeAuthority,
      top1Pct, top5Pct, recentTx60s, uniqueSigners60s
    }
  }

  private async findLaunchState(tx: ParsedTransactionWithMeta | null): Promise<string | null> {
    if (!tx) return null
    const candidates = tx.transaction.message.accountKeys
      .filter(k => !k.signer && k.writable)
      .map(k => k.pubkey)

    if (!candidates.length) return null
    const infos = await this.connection.getMultipleAccountsInfo(candidates, 'confirmed')
    for (let i = 0; i < infos.length; i++) {
      if (infos[i]?.owner.equals(this.launchProgramId)) return candidates[i].toBase58()
    }
    return null
  }
}

export const emptyCurve = (): CurveIntelligence => ({
  launchId: null, status: 'UNKNOWN', baseSold: null, baseSupplyMax: null,
  quoteReserveReal: null, quoteReserveTarget: null, progressPct: null,
  numBuys: null, cpmmPoolState: null
})
