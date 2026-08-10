
export type AdaptiveFeatureWeight = {
  feature: string
  weight: number
  expansionLiftPct: number
  reversalLiftPct: number
  median: number
  sampleSize: number
}

export type AdaptiveScoring = {
  enabled: boolean
  trainingSamples: number
  modelConfidence: number
  adaptiveScore: number
  scoreAdjustment: number
  modelVersion: string
  strongestPositiveFeatures: string[]
  strongestNegativeFeatures: string[]
  weights: AdaptiveFeatureWeight[]
}

export type StrategyRule = {
  minHunterScore?: number
  minTrajectoryScore?: number
  momentumStates?: string[]
  minSmartWallets?: number
  minAvgSmartScore?: number
  minOrganicScore?: number
  maxCoordinationRisk?: number
  maxReversalRisk?: number
  maxExhaustionRisk?: number
  minBuyPressurePct?: number
  minUniqueBuyers?: number
  minNetSol?: number
  minPatternExpansionPct?: number
  maxPatternReversalPct?: number
  requireCreatorClean?: boolean
}

export type StrategyDefinition = {
  id: string
  name: string
  description: string
  rules: StrategyRule
}

export type StrategySimulation = {
  strategy: StrategyDefinition
  totalHistoricalSamples: number
  matchedSamples: number
  coveragePct: number
  expansionHitRatePct: number
  strongExpansionRatePct: number
  reversalRatePct: number
  fadeRatePct: number
  flatRatePct: number
  avgScoreDrawdownPct: number
  avgActivitySurvivalScore: number
  expectancyIndex: number
  confidence: number
  verdict: 'INSUFFICIENT_DATA' | 'WEAK' | 'PROMISING' | 'STRONG'
}


export type OutcomeLabel = 'PENDING' | 'STRONG_EXPANSION' | 'EXPANSION' | 'FLAT' | 'FADE' | 'REVERSAL'

export type OutcomeCheckpoint = {
  minute: 1 | 5 | 15 | 60
  capturedAt: number
  hunterScore: number
  trajectoryScore: number
  momentumState: string
  curveProgressPct: number | null
  netSol60s: number
  buyPressurePct: number
  uniqueBuyers60s: number
  trades60s: number
  creatorSold: boolean
  organicScore: number
  coordinationRisk: number
}

export type OutcomeLearning = {
  label: OutcomeLabel
  finalized: boolean
  checkpointsCompleted: number
  nextCheckpointMinute: number | null
  maxHunterScore: number
  maxTrajectoryScore: number
  maxCurveProgressPct: number | null
  maxNetSol60s: number
  minBuyPressurePct: number
  activitySurvivalScore: number
  scoreDrawdownPct: number
  curveExpansionPct: number
  creatorSoldAtAnyPoint: boolean
  checkpoints: OutcomeCheckpoint[]
  learnedWeight: number
}


export type PatternNeighbor = {
  mint: string
  similarityPct: number
  historicalHunterScore: number
  historicalTrajectoryScore: number
  historicalState: string
  outcome: 'EXPANDED' | 'REVERSED' | 'NEUTRAL'
}

export type PatternMemory = {
  fingerprint: string
  sampleSize: number
  similarityConfidence: number
  expansionProbabilityPct: number
  reversalProbabilityPct: number
  neutralProbabilityPct: number
  avgNeighborHunterScore: number
  avgNeighborTrajectoryScore: number
  bestSimilarityPct: number
  dominantHistoricalState: string | null
  nearestNeighbors: PatternNeighbor[]
}


export type WalletProfile = {
  wallet: string
  firstSeenAt: number
  launchesSeen: number
  earlyEntries: number
  highMomentumEntries: number
  creatorAssociations: number
  avgEntrySecond: number
  bestLaunchScore: number
  hitRatePct: number
  ageClass: 'NEW' | 'RECENT' | 'ESTABLISHED'
  smartScore: number
}

export type WalletCluster = {
  clusterId: string
  wallets: string[]
  size: number
  overlapScore: number
  coordinationRisk: number
  repeatedTogether: number
}

export type WalletIntelligence = {
  uniqueEarlyBuyers: number
  smartWalletsPresent: number
  smartWalletSharePct: number
  avgSmartScore: number
  strongestWalletScore: number
  newWalletSharePct: number
  coordinationRisk: number
  organicScore: number
  clusterCount: number
  repeatedWallets: string[]
  topWallets: WalletProfile[]
  clusters: WalletCluster[]
}


export type MomentumState = 'EXPLODING' | 'ACCELERATING' | 'STABLE' | 'FADING' | 'REVERSING' | 'FORMING'

export type MomentumSnapshot = {
  atSecond: 1 | 3 | 5 | 10 | 20 | 30
  capturedAt: number
  trades: number
  buys: number
  sells: number
  uniqueBuyers: number
  uniqueSellers: number
  buyPressurePct: number
  netSol: number
  buySol: number
  sellSol: number
  avgBuySol: number
  tradesPerSecond: number
  acceleration: number
  curveProgressPct: number | null
}

export type MomentumPrediction = {
  state: MomentumState
  trajectoryScore: number
  confidence: number
  ageSeconds: number
  latestSnapshotSecond: number | null
  buyerAcceleration: number
  capitalAcceleration: number
  tradeAcceleration: number
  avgBuySol: number
  buyPressureTrend: number
  netSolTrend: number
  exhaustionRisk: number
  reversalRisk: number
  reasons: string[]
  snapshots: MomentumSnapshot[]
}

export type LaunchSource = 'raydium-launchlab' | 'mock'
export type TradeSide = 'BUY' | 'SELL' | 'UNKNOWN'

export type TradeTick = {
  signature: string
  ts: number
  slot: number
  wallet: string | null
  side: TradeSide
  tokenAmount: number | null
  solAmount: number | null
  txOk: boolean
}

export type FlowMetrics = {
  trades5s: number
  trades15s: number
  trades60s: number
  buys5s: number
  buys15s: number
  buys60s: number
  sells5s: number
  sells15s: number
  sells60s: number
  uniqueBuyers60s: number
  uniqueSellers60s: number
  buySellRatio60s: number | null
  buyPressurePct: number
  netSol60s: number
  buySol60s: number
  sellSol60s: number
  tradesPerSecond5s: number
  tradesPerSecond15s: number
  acceleration: number
  creatorBuys60s: number
  creatorSells60s: number
  creatorNetSol60s: number
}

export type TokenIntelligence = {
  creator: string | null
  creatorSol: number | null
  supply: number | null
  decimals: number | null
  mintAuthority: string | null
  freezeAuthority: string | null
  top1Pct: number | null
  top5Pct: number | null
  recentTx60s: number
  uniqueSigners60s: number
}

export type CurveIntelligence = {
  launchId: string | null
  status: 'ACTIVE' | 'GRADUATED' | 'CANCELLED' | 'UNKNOWN'
  baseSold: string | null
  baseSupplyMax: string | null
  quoteReserveReal: string | null
  quoteReserveTarget: string | null
  progressPct: number | null
  numBuys: number | null
  cpmmPoolState: string | null
}

export type CreatorProfile = {
  wallet: string | null
  launchesObserved: number
  launchesWithCreatorSell: number
  currentLaunchSold: boolean
  sellRatePct: number
  bestHistoricalScore: number
}

export type LaunchEvent = {
  id: string
  firstSeenAt: number
  detectedAt: number
  updatedAt: number
  slot: number
  signature: string
  mint: string | null
  source: LaunchSource
  score: number
  risk: 'LOW' | 'MEDIUM' | 'HIGH'
  momentum: 'COLD' | 'WARM' | 'HOT' | 'SURGING'
  signal: 'IGNORE' | 'WATCH' | 'PRIORITY'
  latencyMs: number
  activitySignals: number
  txOk: boolean
  logs: string[]
  token: TokenIntelligence
  curve: CurveIntelligence
  flow: FlowMetrics
  lastTrade: TradeTick | null
  creatorProfile: CreatorProfile
  decodedInstruction: { name: string | null; exact: boolean }
  prediction: MomentumPrediction
  walletIntelligence: WalletIntelligence
  patternMemory: PatternMemory
  outcomeLearning: OutcomeLearning
  adaptiveScoring: AdaptiveScoring
  poolAccounts?: Record<string, string>
}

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

export type Position = {
  id: string
  mint: string
  status: 'OPEN' | 'CLOSED'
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
