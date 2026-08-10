import crypto from 'node:crypto'
import type { FlowMetrics, MomentumPrediction, PatternMemory, WalletIntelligence, CurveIntelligence, TokenIntelligence } from './types.js'
import { database } from './database.js'

const clamp=(n:number,min=0,max=100)=>Math.max(min,Math.min(max,n))
const safe=(n:number|null|undefined)=>Number.isFinite(Number(n))?Number(n):0

export function buildPatternVector(args:{
  flow:FlowMetrics
  prediction:MomentumPrediction
  wallets:WalletIntelligence
  curve:CurveIntelligence
  token:TokenIntelligence
  creatorSell:boolean
}){
  const f=args.flow,p=args.prediction,w=args.wallets,c=args.curve,t=args.token
  return [
    safe(f.trades5s), safe(f.trades15s), safe(f.trades60s),
    safe(f.buys5s), safe(f.sells5s), safe(f.buyPressurePct),
    safe(f.netSol60s), safe(f.tradesPerSecond5s), safe(f.acceleration),
    safe(p.trajectoryScore), safe(p.buyerAcceleration), safe(p.capitalAcceleration),
    safe(p.tradeAcceleration), safe(p.avgBuySol), safe(p.exhaustionRisk), safe(p.reversalRisk),
    safe(w.smartWalletSharePct), safe(w.avgSmartScore), safe(w.newWalletSharePct),
    safe(w.coordinationRisk), safe(w.organicScore),
    safe(c.progressPct), safe(c.numBuys),
    safe(t.top1Pct), safe(t.top5Pct),
    t.freezeAuthority?1:0, t.mintAuthority?1:0, args.creatorSell?1:0
  ]
}

function normalizePair(a:number[],b:number[]){
  const scales=[20,50,100,20,20,100,20,10,3,100,3,3,3,2,100,100,100,100,100,100,100,100,100,100,100,1,1,1]
  return [a.map((x,i)=>x/(scales[i]||1)),b.map((x,i)=>x/(scales[i]||1))]
}
function cosine(a:number[],b:number[]){
  const [x,y]=normalizePair(a,b)
  let dot=0,na=0,nb=0
  for(let i=0;i<Math.min(x.length,y.length);i++){dot+=x[i]*y[i];na+=x[i]*x[i];nb+=y[i]*y[i]}
  if(!na||!nb)return 0
  return dot/(Math.sqrt(na)*Math.sqrt(nb))
}
function fingerprint(v:number[]){
  return crypto.createHash('sha1').update(v.map(x=>Number(x).toFixed(3)).join('|')).digest('hex').slice(0,16)
}
function classifyOutcome(hunter:number,traj:number,state:string){
  if(state==='REVERSING' || traj<35 || hunter<40)return 'REVERSED'
  if(state==='EXPLODING' || traj>=75 || hunter>=80)return 'EXPANDED'
  return 'NEUTRAL'
}

export function analyzePattern(args:{
  mint:string
  vector:number[]
  currentHunterScore:number
  currentTrajectoryScore:number
  currentState:string
}):PatternMemory{
  const rows=database.patternRows(3000)
  const neighbors=rows
    .filter((r:any)=>r.mint!==args.mint)
    .map((r:any)=>{
      let vec:number[]=[]
      try{vec=JSON.parse(r.vector)}catch{}
      const sim=clamp(cosine(args.vector,vec)*100)
      return {
        mint:String(r.mint),
        similarityPct:Number(sim.toFixed(1)),
        historicalHunterScore:Number(r.hunter_score||0),
        historicalTrajectoryScore:Number(r.trajectory_score||0),
        historicalState:String(r.momentum_state||'UNKNOWN'),
        outcome:(r.outcome||'NEUTRAL') as 'EXPANDED'|'REVERSED'|'NEUTRAL'
      }
    })
    .filter((n:any)=>n.similarityPct>=55)
    .sort((a:any,b:any)=>b.similarityPct-a.similarityPct)
    .slice(0,25)

  const weighted={EXPANDED:0,REVERSED:0,NEUTRAL:0}
  let total=0
  for(const n of neighbors){
    const weight=Math.pow(n.similarityPct/100,3)
    weighted[n.outcome]+=weight
    total+=weight
  }
  const pct=(k:keyof typeof weighted)=>total?weighted[k]/total*100:0
  const avg=(k:'historicalHunterScore'|'historicalTrajectoryScore')=>neighbors.length?neighbors.reduce((a,n)=>a+n[k],0)/neighbors.length:0
  const stateCounts=new Map<string,number>()
  for(const n of neighbors)stateCounts.set(n.historicalState,(stateCounts.get(n.historicalState)||0)+1)
  const dominant=[...stateCounts.entries()].sort((a,b)=>b[1]-a[1])[0]?.[0]??null
  const best=neighbors[0]?.similarityPct??0
  const confidence=clamp(Math.round(Math.min(60,neighbors.length*4)+best*.4))

  database.savePattern({
    mint:args.mint,
    hunterScore:args.currentHunterScore,
    trajectoryScore:args.currentTrajectoryScore,
    momentumState:args.currentState,
    outcome:classifyOutcome(args.currentHunterScore,args.currentTrajectoryScore,args.currentState),
    vector:args.vector
  })

  return {
    fingerprint:fingerprint(args.vector),
    sampleSize:neighbors.length,
    similarityConfidence:confidence,
    expansionProbabilityPct:Number(pct('EXPANDED').toFixed(1)),
    reversalProbabilityPct:Number(pct('REVERSED').toFixed(1)),
    neutralProbabilityPct:Number(pct('NEUTRAL').toFixed(1)),
    avgNeighborHunterScore:Number(avg('historicalHunterScore').toFixed(1)),
    avgNeighborTrajectoryScore:Number(avg('historicalTrajectoryScore').toFixed(1)),
    bestSimilarityPct:best,
    dominantHistoricalState:dominant,
    nearestNeighbors:neighbors.slice(0,10)
  }
}

export function emptyPatternMemory(vector:number[]):PatternMemory{
  return {fingerprint:fingerprint(vector),sampleSize:0,similarityConfidence:0,expansionProbabilityPct:0,reversalProbabilityPct:0,neutralProbabilityPct:100,avgNeighborHunterScore:0,avgNeighborTrajectoryScore:0,bestSimilarityPct:0,dominantHistoricalState:null,nearestNeighbors:[]}
}
