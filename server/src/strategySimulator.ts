import type { StrategyDefinition, StrategyRule, StrategySimulation } from './types.js'
import { database } from './database.js'

const FEATURES=[
 'trades5s','trades15s','trades60s','buys5s','sells5s','buyPressurePct',
 'netSol60s','tradesPerSecond5s','acceleration','trajectoryScore',
 'buyerAcceleration','capitalAcceleration','tradeAcceleration','avgBuySol',
 'exhaustionRisk','reversalRisk','smartWalletSharePct','avgSmartScore',
 'newWalletSharePct','coordinationRisk','organicScore','curveProgressPct',
 'curveBuyCount','top1HolderPct','top5HolderPct','freezeAuthority',
 'mintAuthority','creatorSold'
]
const clamp=(n:number,min=0,max=100)=>Math.max(min,Math.min(max,n))

export const DEFAULT_STRATEGIES:StrategyDefinition[]=[
 {
  id:'quality-momentum',
  name:'Quality Momentum',
  description:'High Hunter/Trajectory scores with organic wallet flow and controlled reversal risk.',
  rules:{minHunterScore:80,minTrajectoryScore:78,minOrganicScore:70,maxCoordinationRisk:40,maxReversalRisk:30,minBuyPressurePct:70,minUniqueBuyers:8,requireCreatorClean:true}
 },
 {
  id:'smart-wallet-breakout',
  name:'Smart Wallet Breakout',
  description:'Requires strong wallet intelligence plus early momentum.',
  rules:{minHunterScore:75,minTrajectoryScore:72,minAvgSmartScore:62,minSmartWallets:2,maxCoordinationRisk:35,maxReversalRisk:35,minBuyPressurePct:68,requireCreatorClean:true}
 },
 {
  id:'pattern-confirmed',
  name:'Pattern Confirmed',
  description:'Conservative template intended for later live-event simulation when Pattern Memory is populated.',
  rules:{minHunterScore:82,minTrajectoryScore:80,minOrganicScore:72,maxCoordinationRisk:35,maxReversalRisk:25,minBuyPressurePct:72,minUniqueBuyers:10,requireCreatorClean:true}
 }
]

function vecMap(vector:number[]){
 const m:Record<string,number>={}
 FEATURES.forEach((f,i)=>m[f]=Number(vector[i]||0))
 return m
}

function matches(row:any,r:StrategyRule){
 let v:number[]=[];try{v=JSON.parse(row.vector)}catch{}
 const f=vecMap(v)
 const outcome=JSON.parse(row.outcome_payload||'{}')
 let launch:any={};try{launch=JSON.parse(row.launch_payload||'{}')}catch{}
 const checkpoints=outcome.checkpoints||[]
 const cp1=checkpoints[0]||{}
 const unique=Number(launch.flow?.uniqueBuyers60s ?? cp1.uniqueBuyers60s ?? 0)
 const smartWallets=Number(launch.walletIntelligence?.smartWalletsPresent||0)
 const patternExpansion=Number(launch.patternMemory?.expansionProbabilityPct||0)
 const patternReversal=Number(launch.patternMemory?.reversalProbabilityPct||0)

 if(r.minHunterScore!=null && Number(row.hunter_score||0)<r.minHunterScore)return false
 if(r.minTrajectoryScore!=null && Number(row.trajectory_score||0)<r.minTrajectoryScore)return false
 if(r.momentumStates?.length && !r.momentumStates.includes(String(row.momentum_state)))return false
 if(r.minAvgSmartScore!=null && f.avgSmartScore<r.minAvgSmartScore)return false
 if(r.minOrganicScore!=null && f.organicScore<r.minOrganicScore)return false
 if(r.maxCoordinationRisk!=null && f.coordinationRisk>r.maxCoordinationRisk)return false
 if(r.maxReversalRisk!=null && f.reversalRisk>r.maxReversalRisk)return false
 if(r.maxExhaustionRisk!=null && f.exhaustionRisk>r.maxExhaustionRisk)return false
 if(r.minBuyPressurePct!=null && f.buyPressurePct<r.minBuyPressurePct)return false
 if(r.minNetSol!=null && f.netSol60s<r.minNetSol)return false
 if(r.minUniqueBuyers!=null && unique<r.minUniqueBuyers)return false
 if(r.requireCreatorClean && f.creatorSold>=1)return false
 if(r.minSmartWallets!=null && smartWallets<r.minSmartWallets)return false
 if(r.minPatternExpansionPct!=null && patternExpansion<r.minPatternExpansionPct)return false
 if(r.maxPatternReversalPct!=null && patternReversal>r.maxPatternReversalPct)return false
 return true
}

export function simulateStrategy(strategy:StrategyDefinition):StrategySimulation{
 const all=database.trainingRows(3000)
 const matched=all.filter((r:any)=>matches(r,strategy.rules))
 const count=(label:string)=>matched.filter((r:any)=>String(r.label)===label).length
 const expansions=count('EXPANSION')+count('STRONG_EXPANSION')
 const strong=count('STRONG_EXPANSION'), reversals=count('REVERSAL'), fades=count('FADE'), flats=count('FLAT')
 const n=matched.length
 const pct=(x:number)=>n?x/n*100:0
 const outcomes=matched.map((r:any)=>{try{return JSON.parse(r.outcome_payload||'{}')}catch{return {}}})
 const avg=(field:string)=>outcomes.length?outcomes.reduce((a:any,o:any)=>a+Number(o[field]||0),0)/outcomes.length:0
 const expansion=pct(expansions), adverse=pct(reversals+fades), drawdown=avg('scoreDrawdownPct'), survival=avg('activitySurvivalScore')
 const expectancy=Number((expansion*1.0 + pct(strong)*0.45 - adverse*1.15 - Math.min(25,drawdown)*0.35).toFixed(1))
 const confidence=clamp(Math.round(Math.min(70,n*3)+Math.min(30,(all.length||0)/20)))
 let verdict:StrategySimulation['verdict']='INSUFFICIENT_DATA'
 if(n>=15){
  if(expansion>=70 && adverse<=20 && expectancy>=50)verdict='STRONG'
  else if(expansion>=55 && adverse<=35 && expectancy>=25)verdict='PROMISING'
  else verdict='WEAK'
 }
 return {
  strategy,totalHistoricalSamples:all.length,matchedSamples:n,
  coveragePct:Number((all.length?n/all.length*100:0).toFixed(1)),
  expansionHitRatePct:Number(expansion.toFixed(1)),
  strongExpansionRatePct:Number(pct(strong).toFixed(1)),
  reversalRatePct:Number(pct(reversals).toFixed(1)),
  fadeRatePct:Number(pct(fades).toFixed(1)),
  flatRatePct:Number(pct(flats).toFixed(1)),
  avgScoreDrawdownPct:Number(drawdown.toFixed(1)),
  avgActivitySurvivalScore:Number(survival.toFixed(1)),
  expectancyIndex:expectancy,confidence,verdict
 }
}

export function simulateDefaults(){
 return DEFAULT_STRATEGIES.map(simulateStrategy)
}
