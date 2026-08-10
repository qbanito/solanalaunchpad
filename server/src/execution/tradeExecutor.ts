import { Connection, PublicKey } from '@solana/web3.js'
import { Raydium, TxVersion, getPdaLaunchpadPoolId, LAUNCHPAD_PROGRAM, LaunchpadPool } from '@raydium-io/raydium-sdk-v2'
import { NATIVE_MINT, getMint } from '@solana/spl-token'
import BN from 'bn.js'
import { Decimal } from 'decimal.js'
import { loadTradingKeypair } from './wallet.js'

const LAMPORTS_PER_SOL = 1_000_000_000

export type MarkPrice = { priceSol: number; decimals: number }
export type BuyResult = { signature: string | null; tokensOut: number; priceSol: number }
export type SellResult = { signature: string | null; solOut: number; priceSol: number }
export type TradeOpts = { slippageBps: number; priorityFeeMicroLamports: number }

/**
 * Wraps @raydium-io/raydium-sdk-v2's Launchpad module. buyToken/sellToken derive the pool PDA,
 * wrap/unwrap SOL, create ATAs and compute slippage internally - verified against the SDK source
 * (node_modules/@raydium-io/raydium-sdk-v2/src/raydium/launchpad/launchpad.ts) rather than assumed.
 */
export class TradeExecutor {
  private raydiumPromise: Promise<Raydium> | null = null
  private decimalsCache = new Map<string, number>()

  constructor(private connection: Connection) {}

  private raydium(): Promise<Raydium> {
    if (!this.raydiumPromise) {
      const owner = loadTradingKeypair()
      this.raydiumPromise = Raydium.load({
        connection: this.connection,
        owner,
        cluster: 'mainnet',
        disableFeatureCheck: true,
        disableLoadToken: true,
      })
    }
    return this.raydiumPromise
  }

  publicKey(): string {
    return loadTradingKeypair().publicKey.toBase58()
  }

  async getBalanceSol(): Promise<number> {
    const kp = loadTradingKeypair()
    const lamports = await this.connection.getBalance(kp.publicKey, 'confirmed')
    return lamports / LAMPORTS_PER_SOL
  }

  private async getDecimals(mintA: PublicKey): Promise<number> {
    const key = mintA.toBase58()
    const cached = this.decimalsCache.get(key)
    if (cached !== undefined) return cached
    const info = await getMint(this.connection, mintA)
    this.decimalsCache.set(key, info.decimals)
    return info.decimals
  }

  /** Live reserve-ratio price read directly off the pool account. No signature/funds required. */
  async getMarkPrice(mint: string): Promise<MarkPrice | null> {
    try {
      const mintA = new PublicKey(mint)
      const { publicKey: poolId } = getPdaLaunchpadPoolId(LAUNCHPAD_PROGRAM, mintA, NATIVE_MINT)
      const info = await this.connection.getAccountInfo(poolId, 'processed')
      if (!info) return null
      const pool = LaunchpadPool.decode(info.data)
      const totalA = new BN(pool.virtualA).add(new BN(pool.realA))
      const totalB = new BN(pool.virtualB).add(new BN(pool.realB))
      if (totalA.isZero()) return null
      const priceSol = new Decimal(totalB.toString())
        .div(new Decimal(totalA.toString()))
        .mul(new Decimal(10).pow(pool.mintDecimalsA - pool.mintDecimalsB))
        .toNumber()
      if (!Number.isFinite(priceSol) || priceSol <= 0) return null
      return { priceSol, decimals: pool.mintDecimalsA }
    } catch {
      return null
    }
  }

  /** Real on-chain buy. Sends and confirms a transaction with real capital. */
  async buy(mint: string, solAmount: number, opts: TradeOpts): Promise<BuyResult> {
    const raydium = await this.raydium()
    const mintA = new PublicKey(mint)
    const decimals = await this.getDecimals(mintA)
    const lamports = new BN(Math.max(1, Math.round(solAmount * LAMPORTS_PER_SOL)))
    const { execute, extInfo } = await raydium.launchpad.buyToken({
      mintA,
      buyAmount: lamports,
      slippage: new BN(opts.slippageBps),
      txVersion: TxVersion.V0,
      computeBudgetConfig: { units: 300_000, microLamports: opts.priorityFeeMicroLamports },
    })
    const { txId } = await execute({ sendAndConfirm: true })
    const tokensOut = extInfo.decimalOutAmount.div(new Decimal(10).pow(decimals)).toNumber()
    const priceSol = tokensOut > 0 ? solAmount / tokensOut : 0
    return { signature: txId, tokensOut, priceSol }
  }

  /** Real on-chain sell. Sends and confirms a transaction with real capital. */
  async sell(mint: string, tokenAmount: number, opts: TradeOpts): Promise<SellResult> {
    const raydium = await this.raydium()
    const mintA = new PublicKey(mint)
    const decimals = await this.getDecimals(mintA)
    const sellAmountRaw = new BN(new Decimal(tokenAmount).mul(new Decimal(10).pow(decimals)).toFixed(0))
    const { execute, extInfo } = await raydium.launchpad.sellToken({
      mintA,
      sellAmount: sellAmountRaw,
      slippage: new BN(opts.slippageBps),
      txVersion: TxVersion.V0,
      computeBudgetConfig: { units: 300_000, microLamports: opts.priorityFeeMicroLamports },
    })
    const { txId } = await execute({ sendAndConfirm: true })
    const solOut = Number(extInfo.outAmount.toString()) / LAMPORTS_PER_SOL
    const priceSol = tokenAmount > 0 ? solOut / tokenAmount : 0
    return { signature: txId, solOut, priceSol }
  }

  /** Simulated fill using the live mark price. No transaction, no fees/slippage modeled. */
  async paperBuy(mint: string, solAmount: number): Promise<BuyResult> {
    const mark = await this.getMarkPrice(mint)
    if (!mark) throw new Error(`no live price available for ${mint}`)
    const tokensOut = solAmount / mark.priceSol
    return { signature: null, tokensOut, priceSol: mark.priceSol }
  }

  /** Simulated fill using the live mark price. No transaction, no fees/slippage modeled. */
  async paperSell(mint: string, tokenAmount: number): Promise<SellResult> {
    const mark = await this.getMarkPrice(mint)
    if (!mark) throw new Error(`no live price available for ${mint}`)
    const solOut = tokenAmount * mark.priceSol
    return { signature: null, solOut, priceSol: mark.priceSol }
  }
}
