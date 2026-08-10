import type { Connection } from '@solana/web3.js'
import crypto from 'node:crypto'
import type { LaunchEvent } from '../types.js'
import { database } from '../database.js'
import { TradeExecutor } from './tradeExecutor.js'
import { loadRiskConfig, type RiskConfig } from './riskConfig.js'
import { tradingWalletExists } from './wallet.js'
import type { Position, TradingMode, ExecutionStatus } from './types.js'

const dayKey = (t = Date.now()) => new Date(t).toISOString().slice(0, 10)
const CLOSE_DUST_RATIO = 0.001

function confidenceMultiplier(event: LaunchEvent): number {
  let m = 0.6 + Math.min(1, Math.max(0, (event.score - 80) / 20)) * 0.4
  if ((event.walletIntelligence?.coordinationRisk ?? 0) >= 40) m *= 0.7
  if ((event.patternMemory?.sampleSize ?? 0) >= 5 && (event.patternMemory?.reversalProbabilityPct ?? 0) >= 50) m *= 0.7
  return Math.max(0.3, Math.min(1, m))
}

export class RiskManager {
  private cfg: RiskConfig
  private executor: TradeExecutor
  private busyMints = new Set<string>()

  constructor(connection: Connection) {
    this.cfg = loadRiskConfig()
    this.executor = new TradeExecutor(connection)
  }

  setEnabled(enabled: boolean) {
    this.cfg.enabled = enabled
  }

  setMode(mode: TradingMode) {
    this.cfg.mode = mode
  }

  killSwitch() {
    this.cfg.enabled = false
    database.setDailyHalted(dayKey(), true)
  }

  private paperBalance(): number {
    const realized = database
      .recentPositions(2000)
      .filter(p => p.mode === 'PAPER' && p.status === 'CLOSED')
      .reduce((a, p) => a + p.realizedPnlSol, 0)
    return this.cfg.paperStartingBalanceSol + realized
  }

  async getStatus(): Promise<ExecutionStatus> {
    const day = dayKey()
    const stats = database.dailyStats(day)
    const walletPublicKey = tradingWalletExists() ? this.executor.publicKey() : null
    const balanceSol =
      this.cfg.mode === 'LIVE'
        ? walletPublicKey
          ? await this.executor.getBalanceSol().catch(() => null)
          : null
        : this.paperBalance()
    return {
      enabled: this.cfg.enabled,
      mode: this.cfg.mode,
      walletPublicKey,
      balanceSol,
      openPositions: database.openPositionsCount(),
      maxConcurrentPositions: this.cfg.maxConcurrentPositions,
      dailyPnlSol: stats.realizedPnlSol,
      dailyHalted: stats.halted,
      maxDailyLossSol: this.cfg.maxDailyLossSol,
    }
  }

  async onLaunchEvent(event: LaunchEvent) {
    if (!event.mint) return
    if (this.busyMints.has(event.mint)) return
    this.busyMints.add(event.mint)
    try {
      const open = database.openPositionByMint(event.mint)
      if (open) await this.evaluateExit(open, event)
      else await this.evaluateEntry(event)
    } catch (err) {
      console.error('[execution] onLaunchEvent failed for', event.mint, err)
    } finally {
      this.busyMints.delete(event.mint)
    }
  }

  private async evaluateEntry(event: LaunchEvent) {
    if (!this.cfg.enabled) return
    if (event.signal !== 'PRIORITY' || event.score < this.cfg.minScoreToBuy) return

    const day = dayKey()
    const stats = database.dailyStats(day)
    if (stats.halted || stats.realizedPnlSol <= -this.cfg.maxDailyLossSol) {
      if (!stats.halted) database.setDailyHalted(day, true)
      return
    }
    if (database.openPositionsCount() >= this.cfg.maxConcurrentPositions) return

    const mint = event.mint as string
    const balance = this.cfg.mode === 'LIVE' ? await this.executor.getBalanceSol() : this.paperBalance()
    const committed = database.openPositions().reduce((a, p) => a + p.entrySol, 0)
    const free = balance - this.cfg.minWalletReserveSol - committed
    if (free < this.cfg.minSolPerTradeAbs) return

    const confidence = confidenceMultiplier(event)
    let size = free * this.cfg.maxSolPerTradePct * confidence
    size = Math.max(this.cfg.minSolPerTradeAbs, Math.min(this.cfg.maxSolPerTradeAbs, size))
    if (size > free) return

    try {
      const result =
        this.cfg.mode === 'LIVE'
          ? await this.executor.buy(mint, size, { slippageBps: this.cfg.slippageBps, priorityFeeMicroLamports: this.cfg.priorityFeeMicroLamports })
          : await this.executor.paperBuy(mint, size)

      const position: Position = {
        id: crypto.randomUUID(),
        mint,
        status: 'OPEN',
        mode: this.cfg.mode,
        openedAt: Date.now(),
        closedAt: null,
        entrySol: size,
        entryTokens: result.tokensOut,
        entryPrice: result.priceSol,
        remainingTokens: result.tokensOut,
        realizedPnlSol: 0,
        hunterScoreAtEntry: event.score,
        exitReason: null,
        fills: [
          {
            side: 'BUY',
            solAmount: size,
            tokenAmount: result.tokensOut,
            priceSol: result.priceSol,
            signature: result.signature,
            reason: 'entry-priority-signal',
            at: Date.now(),
          },
        ],
      }
      database.savePosition(position)
      database.bumpDailyStats({ day, openedDelta: 1 })
      console.log(`[execution] ${this.cfg.mode} BUY ${mint} size=${size.toFixed(4)} SOL score=${event.score}`)
    } catch (err) {
      console.error('[execution] buy failed', mint, err)
    }
  }

  private async evaluateExit(position: Position, event: LaunchEvent) {
    const mark = await this.executor.getMarkPrice(position.mint)
    if (!mark || mark.priceSol <= 0 || position.entryPrice <= 0) return
    const pnlPct = ((mark.priceSol - position.entryPrice) / position.entryPrice) * 100

    let sellTokens = 0
    let reason = ''
    if (pnlPct <= -this.cfg.stopLossPct) {
      sellTokens = position.remainingTokens
      reason = 'stop-loss'
    } else {
      const nextRung = this.cfg.takeProfitLadder.find(
        r => pnlPct >= r.gainPct && !position.fills.some(f => f.reason === `take-profit-${r.gainPct}`)
      )
      if (nextRung) {
        sellTokens = Math.min(position.remainingTokens, position.entryTokens * (nextRung.sellPct / 100))
        reason = `take-profit-${nextRung.gainPct}`
      } else if (['FADING', 'REVERSING'].includes(event.prediction.state) || event.prediction.reversalRisk >= 70 || event.prediction.exhaustionRisk >= 75) {
        sellTokens = position.remainingTokens
        reason = 'momentum-exit'
      } else if (Date.now() - position.openedAt >= this.cfg.maxHoldMinutes * 60_000) {
        sellTokens = position.remainingTokens
        reason = 'max-hold-timeout'
      }
    }

    sellTokens = Math.min(sellTokens, position.remainingTokens)
    if (sellTokens <= 0) return

    try {
      const result =
        position.mode === 'LIVE'
          ? await this.executor.sell(position.mint, sellTokens, { slippageBps: this.cfg.slippageBps, priorityFeeMicroLamports: this.cfg.priorityFeeMicroLamports })
          : await this.executor.paperSell(position.mint, sellTokens)

      position.fills.push({
        side: 'SELL',
        solAmount: result.solOut,
        tokenAmount: sellTokens,
        priceSol: result.priceSol,
        signature: result.signature,
        reason,
        at: Date.now(),
      })
      const costBasis = (sellTokens / position.entryTokens) * position.entrySol
      const fillPnl = result.solOut - costBasis
      position.remainingTokens -= sellTokens
      position.realizedPnlSol += fillPnl

      const day = dayKey()
      const closing = position.remainingTokens <= position.entryTokens * CLOSE_DUST_RATIO
      if (closing) {
        position.status = 'CLOSED'
        position.closedAt = Date.now()
        position.exitReason = reason
      }
      database.savePosition(position)
      database.bumpDailyStats({ day, pnlDelta: fillPnl, closedDelta: closing ? 1 : 0 })

      const stats = database.dailyStats(day)
      if (!stats.halted && stats.realizedPnlSol <= -this.cfg.maxDailyLossSol) {
        database.setDailyHalted(day, true)
        console.warn('[execution] daily loss limit reached, halting new entries for', day)
      }
      console.log(
        `[execution] ${position.mode} SELL ${position.mint} reason=${reason} tokens=${sellTokens.toFixed(2)} sol=${result.solOut.toFixed(4)} pnl=${fillPnl.toFixed(4)}`
      )
    } catch (err) {
      console.error('[execution] sell failed', position.mint, err)
    }
  }
}
