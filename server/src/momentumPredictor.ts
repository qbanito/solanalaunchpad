import type { CurveIntelligence, FlowMetrics, MomentumPrediction, MomentumSnapshot } from './types.js'
import { FlowTracker } from './flowTracker.js'

const CHECKPOINTS = [1,3,5,10,20,30] as const
type Checkpoint = typeof CHECKPOINTS[number]

type LaunchTrajectory = {
  firstSeenAt:number
  creator:string|null
  snapshots:Map<number,MomentumSnapshot>
}

const trajectories = new Map<string,LaunchTrajectory>()

const clamp=(n:number,min=0,max=100)=>Math.max(min,Math.min(max,n))
const ratio=(a:number,b:number)=>b>0?a/b:a>0?3:1

export class MomentumPredictor {
  constructor(private flow:FlowTracker){}

  register(key:string,firstSeenAt:number,creator:string|null){
    const existing=trajectories.get(key)
    if(existing){ if(creator) existing.creator=creator; return }
    trajectories.set(key,{firstSeenAt,creator,snapshots:new Map()})
  }

  captureDue(key:string,curve:CurveIntelligence){
    const t=trajectories.get(key)
    if(!t)return
    const age=(Date.now()-t.firstSeenAt)/1000
    for(const cp of CHECKPOINTS){
      if(age>=cp && !t.snapshots.has(cp)) this.capture(key,cp,curve)
    }
  }

  capture(key:string,cp:Checkpoint,curve:CurveIntelligence){
    const t=trajectories.get(key); if(!t)return
    const m=this.flow.metricsWindow(key,t.creator,cp*1000)
    const buys=Math.max(0,m.buys60s)
    const snap:MomentumSnapshot={
      atSecond:cp,
      capturedAt:Date.now(),
      trades:m.trades60s,
      buys:m.buys60s,
      sells:m.sells60s,
      uniqueBuyers:m.uniqueBuyers60s,
      uniqueSellers:m.uniqueSellers60s,
      buyPressurePct:m.buyPressurePct,
      netSol:m.netSol60s,
      buySol:m.buySol60s,
      sellSol:m.sellSol60s,
      avgBuySol:buys?m.buySol60s/buys:0,
      tradesPerSecond:m.trades60s/Math.max(1,cp),
      acceleration:m.acceleration,
      curveProgressPct:curve.progressPct
    }
    t.snapshots.set(cp,snap)
  }

  predict(key:string,current:FlowMetrics):MomentumPrediction{
    const t=trajectories.get(key)
    if(!t)return this.empty()
    const snaps=[...t.snapshots.values()].sort((a,b)=>a.atSecond-b.atSecond)
    const ageSeconds=Math.max(0,(Date.now()-t.firstSeenAt)/1000)
    const latest=snaps.at(-1) ?? null
    const prev=snaps.at(-2) ?? null

    const currentAvg=current.buys60s?current.buySol60s/current.buys60s:0
    const buyerAcceleration=latest&&prev?ratio(
      (latest.uniqueBuyers-prev.uniqueBuyers)/Math.max(1,latest.atSecond-prev.atSecond),
      prev.uniqueBuyers/Math.max(1,prev.atSecond)
    ):current.acceleration
    const capitalAcceleration=latest&&prev?ratio(
      (latest.netSol-prev.netSol)/Math.max(1,latest.atSecond-prev.atSecond),
      Math.max(.001,prev.netSol/Math.max(1,prev.atSecond))
    ):ratio(current.netSol60s,Math.max(.01,current.buySol60s-current.sellSol60s))
    const tradeAcceleration=latest&&prev?ratio(latest.tradesPerSecond,prev.tradesPerSecond):current.acceleration
    const buyPressureTrend=latest&&prev?latest.buyPressurePct-prev.buyPressurePct:0
    const netSolTrend=latest&&prev?latest.netSol-prev.netSol:current.netSol60s

    let trajectoryScore=35
    const reasons:string[]=[]

    if(current.uniqueBuyers60s>=20){trajectoryScore+=14;reasons.push('broad buyer growth')}
    else if(current.uniqueBuyers60s>=8){trajectoryScore+=9;reasons.push('buyer base expanding')}
    else if(current.uniqueBuyers60s>=3)trajectoryScore+=4

    if(current.buyPressurePct>=85){trajectoryScore+=14;reasons.push('very high buy pressure')}
    else if(current.buyPressurePct>=70){trajectoryScore+=8;reasons.push('buy pressure dominant')}
    if(current.netSol60s>=8){trajectoryScore+=14;reasons.push('strong net SOL inflow')}
    else if(current.netSol60s>=2){trajectoryScore+=8;reasons.push('positive capital inflow')}
    if(tradeAcceleration>=1.6){trajectoryScore+=12;reasons.push('trade velocity accelerating')}
    else if(tradeAcceleration>=1.15)trajectoryScore+=6
    if(buyerAcceleration>=1.4){trajectoryScore+=9;reasons.push('unique buyers accelerating')}
    if(capitalAcceleration>=1.4){trajectoryScore+=8;reasons.push('capital inflow accelerating')}
    if(currentAvg>=.25){trajectoryScore+=5;reasons.push('meaningful average buy size')}

    let exhaustionRisk=0
    if(ageSeconds>=10 && tradeAcceleration<.75) exhaustionRisk+=30
    if(ageSeconds>=10 && buyerAcceleration<.75) exhaustionRisk+=25
    if(buyPressureTrend<=-15) exhaustionRisk+=25
    if(current.sells5s>current.buys5s && current.trades5s>=3) exhaustionRisk+=25
    exhaustionRisk=clamp(exhaustionRisk)

    let reversalRisk=0
    if(current.sells5s>=3 && current.sells5s>current.buys5s) reversalRisk+=35
    if(current.netSol60s<0) reversalRisk+=30
    if(current.buyPressurePct<45 && current.trades60s>=5) reversalRisk+=25
    if(netSolTrend<0 && latest && prev) reversalRisk+=15
    reversalRisk=clamp(reversalRisk)

    trajectoryScore-=Math.round(exhaustionRisk*.22 + reversalRisk*.32)
    trajectoryScore=clamp(Math.round(trajectoryScore))

    let state:MomentumPrediction['state']='FORMING'
    if(reversalRisk>=60 || (current.netSol60s<0 && current.sells5s>current.buys5s)) {
      state='REVERSING'; reasons.push('sell flow is overtaking demand')
    } else if(exhaustionRisk>=55) {
      state='FADING'; reasons.push('early momentum is losing velocity')
    } else if(trajectoryScore>=82 && tradeAcceleration>=1.35 && current.buyPressurePct>=75) {
      state='EXPLODING'
    } else if(trajectoryScore>=65 && (tradeAcceleration>=1.1 || buyerAcceleration>=1.1)) {
      state='ACCELERATING'
    } else if(ageSeconds>=5 && current.trades60s>=3) {
      state='STABLE'
    }

    const confidence=clamp(Math.round(
      (Math.min(30,ageSeconds)/30)*45 +
      Math.min(25,current.trades60s*1.5) +
      Math.min(20,current.uniqueBuyers60s*1.5) +
      snaps.length*3
    ))

    return {
      state,trajectoryScore,confidence,ageSeconds:Math.round(ageSeconds*10)/10,
      latestSnapshotSecond:latest?.atSecond??null,
      buyerAcceleration:Number(buyerAcceleration.toFixed(2)),
      capitalAcceleration:Number(capitalAcceleration.toFixed(2)),
      tradeAcceleration:Number(tradeAcceleration.toFixed(2)),
      avgBuySol:Number(currentAvg.toFixed(4)),
      buyPressureTrend:Number(buyPressureTrend.toFixed(2)),
      netSolTrend:Number(netSolTrend.toFixed(4)),
      exhaustionRisk,reversalRisk,reasons:reasons.slice(0,6),snapshots:snaps
    }
  }

  empty():MomentumPrediction{
    return {state:'FORMING',trajectoryScore:0,confidence:0,ageSeconds:0,latestSnapshotSecond:null,buyerAcceleration:1,capitalAcceleration:1,tradeAcceleration:1,avgBuySol:0,buyPressureTrend:0,netSolTrend:0,exhaustionRisk:0,reversalRisk:0,reasons:[],snapshots:[]}
  }
}
