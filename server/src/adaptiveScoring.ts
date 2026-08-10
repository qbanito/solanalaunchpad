import crypto from 'node:crypto'
import type { AdaptiveFeatureWeight, AdaptiveScoring, LaunchEvent } from './types.js'
import { database } from './database.js'
import { buildPatternVector } from './patternMemory.js'

const FEATURES=[
 'trades5s','trades15s','trades60s','buys5s','sells5s','buyPressurePct',
 'netSol60s','tradesPerSecond5s','acceleration','trajectoryScore',
 'buyerAcceleration','capitalAcceleration','tradeAcceleration','avgBuySol',
 'exhaustionRisk','reversalRisk','smartWalletSharePct','avgSmartScore',
 'newWalletSharePct','coordinationRisk','organicScore','curveProgressPct',
 'curveBuyCount','top1HolderPct','top5HolderPct','freezeAuthority',
 'mintAuthority','creatorSold'
] as const

const SCALES=[20,50,100,20,20,100,20,10,3,100,3,3,3,2,100,100,100,100,100,100,100,100,100,100,100,1,1,1]
const clamp=(n:number,min=0,max=100)=>Math.max(min,Math.min(max,n))
const median=(a:number[])=>{
 if(!a.length)return 0
 const s=[...a].sort((x,y)=>x-y),m=Math.floor(s.length/2)
 return s.length%2?s[m]:(s[m-1]+s[m])/2
}
const positive=(label:string)=>label==='EXPANSION'||label==='STRONG_EXPANSION'
const adverse=(label:string)=>label==='REVERSAL'||label==='FADE'

type Model={weights:AdaptiveFeatureWeight[];samples:number;confidence:number;version:string}
let cache:{at:number;model:Model}|null=null

function train():Model{
 const now=Date.now()
 if(cache && now-cache.at<30000)return cache.model
 const rows=database.trainingRows(3000)
 const parsed=rows.map((r:any)=>{
  let vector:number[]=[]
  try{vector=JSON.parse(r.vector)}catch{}
  return {...r,vector}
 }).filter((r:any)=>r.vector.length>=FEATURES.length)

 if(parsed.length<20){
  const model={weights:[],samples:parsed.length,confidence:Math.min(35,parsed.length),version:'adaptive-v9-cold'}
  cache={at:now,model};return model
 }

 const weights:AdaptiveFeatureWeight[]=[]
 for(let i=0;i<FEATURES.length;i++){
  const vals=parsed.map((r:any)=>Number(r.vector[i]||0))
  const med=median(vals)
  const high=parsed.filter((r:any)=>Number(r.vector[i]||0)>=med)
  const low=parsed.filter((r:any)=>Number(r.vector[i]||0)<med)
  const rate=(rows:any[],fn:(l:string)=>boolean)=>rows.length?rows.filter(r=>fn(String(r.label))).length/rows.length:0
  const expLift=(rate(high,positive)-rate(low,positive))*100
  const advLift=(rate(high,adverse)-rate(low,adverse))*100
  // Positive weight means higher feature values correlate with better realized outcomes.
  const raw=(expLift-advLift)/8
  const weight=Math.max(-8,Math.min(8,raw))
  weights.push({
   feature:FEATURES[i],
   weight:Number(weight.toFixed(2)),
   expansionLiftPct:Number(expLift.toFixed(1)),
   reversalLiftPct:Number(advLift.toFixed(1)),
   median:Number(med.toFixed(4)),
   sampleSize:parsed.length
  })
 }
 weights.sort((a,b)=>Math.abs(b.weight)-Math.abs(a.weight))
 const confidence=clamp(Math.round(Math.min(70,parsed.length/5)+Math.min(30,parsed.length/100)))
 const digest=crypto.createHash('sha1').update(JSON.stringify(weights.map(w=>[w.feature,w.weight,w.median]))).digest('hex').slice(0,10)
 const model={weights,samples:parsed.length,confidence,version:`adaptive-v9-${digest}`}
 cache={at:now,model};return model
}

export function adaptiveModel(){
 return train()
}

export function adaptiveScore(event:Pick<LaunchEvent,'flow'|'prediction'|'walletIntelligence'|'curve'|'token'|'creatorProfile'>):AdaptiveScoring{
 const model=train()
 if(model.samples<20){
  return {
   enabled:false,trainingSamples:model.samples,modelConfidence:model.confidence,
   adaptiveScore:50,scoreAdjustment:0,modelVersion:model.version,
   strongestPositiveFeatures:[],strongestNegativeFeatures:[],weights:model.weights
  }
 }
 const vector=buildPatternVector({
  flow:event.flow,prediction:event.prediction,wallets:event.walletIntelligence,
  curve:event.curve,token:event.token,creatorSell:event.creatorProfile.currentLaunchSold
 })
 let raw=50
 const contributions:{feature:string;value:number}[]=[]
 const byName=new Map(model.weights.map(w=>[w.feature,w]))
 for(let i=0;i<FEATURES.length;i++){
  const w=byName.get(FEATURES[i]); if(!w)continue
  const scale=SCALES[i]||1
  const centered=(Number(vector[i]||0)-w.median)/scale
  const contribution=w.weight*Math.max(-1.5,Math.min(1.5,centered))
  raw+=contribution
  contributions.push({feature:w.feature,value:contribution})
 }
 const adaptive=clamp(Math.round(raw))
 // Adaptive model can influence the fixed score, but is capped until the dataset is large.
 const cap=model.samples>=500?12:model.samples>=100?8:5
 const adjustment=Math.max(-cap,Math.min(cap,Math.round((adaptive-50)/5)))
 const positives=contributions.filter(x=>x.value>0).sort((a,b)=>b.value-a.value).slice(0,4).map(x=>x.feature)
 const negatives=contributions.filter(x=>x.value<0).sort((a,b)=>a.value-b.value).slice(0,4).map(x=>x.feature)
 return {
  enabled:true,trainingSamples:model.samples,modelConfidence:model.confidence,
  adaptiveScore:adaptive,scoreAdjustment:adjustment,modelVersion:model.version,
  strongestPositiveFeatures:positives,strongestNegativeFeatures:negatives,weights:model.weights
 }
}
