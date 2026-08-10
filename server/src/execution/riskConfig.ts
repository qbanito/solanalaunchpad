import type { TradingMode } from './types.js'

export type RiskConfig = {
  enabled: boolean
  mode: TradingMode
  adminToken: string
  maxSolPerTradePct: number
  maxSolPerTradeAbs: number
  minSolPerTradeAbs: number
  minWalletReserveSol: number
  maxConcurrentPositions: number
  maxDailyLossSol: number
  slippageBps: number
  priorityFeeMicroLamports: number
  takeProfitLadder: Array<{ gainPct: number; sellPct: number }>
  stopLossPct: number
  maxHoldMinutes: number
  minScoreToBuy: number
  paperStartingBalanceSol: number
}

function num(name: string, fallback: number): number {
  const raw = process.env[name]
  const n = raw === undefined ? NaN : Number(raw)
  return Number.isFinite(n) ? n : fallback
}

function parseLadder(raw: string | undefined): Array<{ gainPct: number; sellPct: number }> {
  const src = raw ?? '50:30,100:30,200:40'
  return src
    .split(',')
    .map(part => {
      const [gain, sell] = part.split(':').map(Number)
      return { gainPct: gain, sellPct: sell }
    })
    .filter(r => Number.isFinite(r.gainPct) && Number.isFinite(r.sellPct) && r.gainPct > 0 && r.sellPct > 0)
    .sort((a, b) => a.gainPct - b.gainPct)
}

export function loadRiskConfig(): RiskConfig {
  return {
    enabled: (process.env.TRADING_ENABLED || 'false').toLowerCase() === 'true',
    mode: (process.env.TRADING_MODE || 'paper').toLowerCase() === 'live' ? 'LIVE' : 'PAPER',
    adminToken: process.env.EXECUTION_ADMIN_TOKEN || '',
    maxSolPerTradePct: num('MAX_SOL_PER_TRADE_PCT', 5) / 100,
    maxSolPerTradeAbs: num('MAX_SOL_PER_TRADE_ABS', 0.15),
    minSolPerTradeAbs: num('MIN_SOL_PER_TRADE_ABS', 0.02),
    minWalletReserveSol: num('MIN_WALLET_RESERVE_SOL', 0.05),
    maxConcurrentPositions: Math.max(1, Math.round(num('MAX_CONCURRENT_POSITIONS', 3))),
    maxDailyLossSol: num('MAX_DAILY_LOSS_SOL', 0.3),
    slippageBps: Math.max(1, Math.round(num('SLIPPAGE_BPS', 500))),
    priorityFeeMicroLamports: Math.max(0, Math.round(num('PRIORITY_FEE_MICRO_LAMPORTS', 200000))),
    takeProfitLadder: parseLadder(process.env.TAKE_PROFIT_LADDER),
    stopLossPct: num('STOP_LOSS_PCT', 25),
    maxHoldMinutes: num('MAX_HOLD_MINUTES', 45),
    minScoreToBuy: num('MIN_HUNTER_SCORE_TO_BUY', 80),
    paperStartingBalanceSol: num('PAPER_STARTING_BALANCE_SOL', 5),
  }
}
