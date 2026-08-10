import type { CreatorProfile, FlowMetrics } from './types.js'
import { database } from './database.js'

export function creatorProfile(creator:string|null,_key:string,flow:FlowMetrics):CreatorProfile{
  const hist=database.creatorStats(creator)
  return {
    wallet:creator,
    launchesObserved:hist.launchesObserved,
    launchesWithCreatorSell:hist.launchesWithCreatorSell,
    currentLaunchSold:flow.creatorSells60s>0,
    sellRatePct:hist.sellRatePct,
    bestHistoricalScore:hist.bestScore
  }
}
