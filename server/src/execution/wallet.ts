import fs from 'node:fs'
import path from 'node:path'
import { Keypair } from '@solana/web3.js'

function keypairPath(): string {
  return process.env.TRADING_WALLET_KEYPAIR_PATH || path.resolve('config/wallet/trading-wallet.json')
}

export function tradingWalletExists(): boolean {
  return fs.existsSync(keypairPath())
}

let cached: Keypair | null = null

export function loadTradingKeypair(): Keypair {
  if (cached) return cached
  const file = keypairPath()
  if (!fs.existsSync(file)) {
    throw new Error(`[execution] no trading wallet at ${file}. Run: node scripts/create-trading-wallet.mjs`)
  }
  const secret = JSON.parse(fs.readFileSync(file, 'utf8'))
  cached = Keypair.fromSecretKey(Uint8Array.from(secret))
  return cached
}
