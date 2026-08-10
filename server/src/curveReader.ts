import { Connection, PublicKey } from '@solana/web3.js'
import { emptyCurve } from './intelligence.js'
import type { CurveIntelligence } from './types.js'

/**
 * Production-safe curve reader without an SDK hard dependency.
 * The launch account is verified to exist on-chain; detailed curve fields remain null
 * unless they are available from the transaction/intelligence pipeline. This keeps
 * the radar installable and lets a dedicated LaunchLab decoder be added independently.
 */
export class CurveReader {
  constructor(private connection: Connection) {}

  async get(launchId: string | null): Promise<CurveIntelligence> {
    if (!launchId) return emptyCurve()
    try {
      const key = new PublicKey(launchId)
      const account = await this.connection.getAccountInfo(key, 'processed')
      if (!account) return { ...emptyCurve(), launchId }
      return { ...emptyCurve(), launchId, status: 'ACTIVE' }
    } catch {
      return { ...emptyCurve(), launchId }
    }
  }
}
