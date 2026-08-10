export type TradingMode = 'PAPER' | 'LIVE'

export type PositionFill = {
  side: 'BUY' | 'SELL'
  solAmount: number
  tokenAmount: number
  priceSol: number
  signature: string | null
  reason: string
  at: number
}

export type PositionStatus = 'OPEN' | 'CLOSED'

export type Position = {
  id: string
  mint: string
  status: PositionStatus
  mode: TradingMode
  openedAt: number
  closedAt: number | null
  entrySol: number
  entryTokens: number
  entryPrice: number
  remainingTokens: number
  realizedPnlSol: number
  hunterScoreAtEntry: number
  exitReason: string | null
  fills: PositionFill[]
}

export type DailyStats = {
  day: string
  realizedPnlSol: number
  tradesOpened: number
  tradesClosed: number
  halted: boolean
}

export type ExecutionStatus = {
  enabled: boolean
  mode: TradingMode
  walletPublicKey: string | null
  balanceSol: number | null
  openPositions: number
  maxConcurrentPositions: number
  dailyPnlSol: number
  dailyHalted: boolean
  maxDailyLossSol: number
}
