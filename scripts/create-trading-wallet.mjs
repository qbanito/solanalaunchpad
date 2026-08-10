import fs from 'node:fs'
import path from 'node:path'
import { Keypair } from '@solana/web3.js'

const file = process.env.TRADING_WALLET_KEYPAIR_PATH || path.resolve('config/wallet/trading-wallet.json')

if (fs.existsSync(file)) {
  const existing = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(file, 'utf8'))))
  console.log(`Trading wallet already exists at ${file}`)
  console.log(`Public address: ${existing.publicKey.toBase58()}`)
  process.exit(0)
}

const kp = Keypair.generate()
fs.mkdirSync(path.dirname(file), { recursive: true })
fs.writeFileSync(file, JSON.stringify(Array.from(kp.secretKey)))
fs.chmodSync(file, 0o600)

console.log('Dedicated trading wallet created.')
console.log(`File: ${file} (permissions 600, excluded from git)`)
console.log(`Public address (fund this one, and only this one, with the capital you want the bot to risk):`)
console.log(kp.publicKey.toBase58())
