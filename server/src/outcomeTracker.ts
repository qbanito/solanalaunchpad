import type { LaunchEvent, OutcomeCheckpoint, OutcomeLearning, OutcomeLabel } from './types.js'
import { database } from './database.js'

const CHECKPOINTS=[1,5,15,60] as const
const clamp=(n:number,min=0,max=100)=>Math.max(min,Math.min(max,n))

type State={
  firstSeenAt:number
  checkpoints:Map<number,OutcomeCheckpoint>
  maxHunter:number
  maxTrajectory:number
  maxCurve:number|null
  maxNetSol:number
  minBuyPressure:number
  creatorSold:boolean
}

const states=new Map<string,State>()

function ensure(e:LaunchEvent){
  let s=states.get(e.mint!)
  if(!s){
    const persisted=database.outcomeRow(e.mint!)
    s={
      firstSeenAt:e.firstSeenAt,
      checkpoints:new Map((persisted?.checkpoints||[]).map((x:any)=>[x.minute,x])),
      maxHunter:persisted?.maxHunterScore||0,
      maxTrajectory:persisted?.maxTrajectoryScore||0,
      maxCurve:persisted?.maxCurveProgressPct??null,
      maxNetSol:persisted?.maxNetSol60s||0,
      minBuyPressure:persisted?.minBuyPressurePct??100,
      creatorSold:persisted?.creatorSoldAtAnyPoint||false
    }
    states.set(e.mint!,s)
  }
  return s
}

function classify(cps:OutcomeCheckpoint[], e:LaunchEvent, finalized:boolean):OutcomeLabel{
  if(!cps.length)return 'PENDING'
  const latest=cps.at(-1)!
  const first=cps[0]
  const curve0=first.curveProgressPct??0
  const curve1=latest.curveProgressPct??curve0
  const curveDelta=curve1-curve0
  const hunterDrop=Math.max(0,first.hunterScore-latest.hunterScore)
  const trajDrop=Math.max(0,first.trajectoryScore-latest.trajectoryScore)

  if(
    latest.momentumState==='REVERSING' ||
    latest.buyPressurePct<38 ||
    (latest.netSol60s<0 && hunterDrop>=20) ||
    (latest.creatorSold && latest.buyPressurePct<50)
  ) return 'REVERSAL'

  if(
    latest.momentumState==='FADING' ||
    hunterDrop>=25 ||
    trajDrop>=30 ||
    (latest.trades60s<=2 && cps.length>=2)
  ) return 'FADE'

  if(
    curveDelta>=25 ||
    latest.hunterScore>=88 ||
    latest.trajectoryScore>=88 ||
    (latest.uniqueBuyers60s>=30 && latest.buyPressurePct>=75)
  ) return 'STRONG_EXPANSION'

  if(
    curveDelta>=8 ||
    latest.hunterScore>=72 ||
    latest.trajectoryScore>=70 ||
    latest.uniqueBuyers60s>=12
  ) return 'EXPANSION'

  if(finalized || cps.length>=2)return 'FLAT'
  return 'PENDING'
}

export class OutcomeTracker{
  update(e:LaunchEvent):OutcomeLearning{
    if(!e.mint)return this.empty()
    const s=ensure(e)

    s.maxHunter=Math.max(s.maxHunter,e.score)
    s.maxTrajectory=Math.max(s.maxTrajectory,e.prediction.trajectoryScore)
    s.maxNetSol=Math.max(s.maxNetSol,e.flow.netSol60s)
    s.minBuyPressure=Math.min(s.minBuyPressure,e.flow.buyPressurePct)
    s.creatorSold=s.creatorSold||e.creatorProfile.currentLaunchSold
    if(e.curve.progressPct!=null)s.maxCurve=s.maxCurve==null?e.curve.progressPct:Math.max(s.maxCurve,e.curve.progressPct)

    const ageMin=(Date.now()-s.firstSeenAt)/60000
    for(const minute of CHECKPOINTS){
      if(ageMin>=minute && !s.checkpoints.has(minute)){
        const cp:OutcomeCheckpoint={
          minute,
          capturedAt:Date.now(),
          hunterScore:e.score,
          trajectoryScore:e.prediction.trajectoryScore,
          momentumState:e.prediction.state,
          curveProgressPct:e.curve.progressPct,
          netSol60s:e.flow.netSol60s,
          buyPressurePct:e.flow.buyPressurePct,
          uniqueBuyers60s:e.flow.uniqueBuyers60s,
          trades60s:e.flow.trades60s,
          creatorSold:e.creatorProfile.currentLaunchSold,
          organicScore:e.walletIntelligence.organicScore,
          coordinationRisk:e.walletIntelligence.coordinationRisk
        }
        s.checkpoints.set(minute,cp)
        database.saveOutcomeCheckpoint(e.mint,cp)
      }
    }

    const checkpoints=[...s.checkpoints.values()].sort((a,b)=>a.minute-b.minute)
    const finalized=s.checkpoints.has(60)
    const label=classify(checkpoints,e,finalized)

    const first=checkpoints[0]
    const latest=checkpoints.at(-1)
    const maxScore=Math.max(s.maxHunter,s.maxTrajectory,1)
    const latestScore=latest?Math.max(latest.hunterScore,latest.trajectoryScore):maxScore
    const drawdown=clamp((maxScore-latestScore)/maxScore*100)
    const curveExpansion=first&&latest&&first.curveProgressPct!=null&&latest.curveProgressPct!=null
      ?Math.max(0,latest.curveProgressPct-first.curveProgressPct):0

    const activitySurvival=latest?clamp(
      Math.min(45,latest.trades60s*2)+
      Math.min(35,latest.uniqueBuyers60s*2)+
      (latest.buyPressurePct>=60?20:latest.buyPressurePct>=45?10:0)
    ):0

    const learnedWeight=clamp(
      checkpoints.length*18 +
      (finalized?20:0) +
      (activitySurvival*.25)
    )

    const next=CHECKPOINTS.find(x=>!s.checkpoints.has(x))??null
    const out:OutcomeLearning={
      label,
      finalized,
      checkpointsCompleted:checkpoints.length,
      nextCheckpointMinute:next,
      maxHunterScore:s.maxHunter,
      maxTrajectoryScore:s.maxTrajectory,
      maxCurveProgressPct:s.maxCurve,
      maxNetSol60s:Number(s.maxNetSol.toFixed(4)),
      minBuyPressurePct:Number(s.minBuyPressure.toFixed(2)),
      activitySurvivalScore:activitySurvival,
      scoreDrawdownPct:Number(drawdown.toFixed(1)),
      curveExpansionPct:Number(curveExpansion.toFixed(2)),
      creatorSoldAtAnyPoint:s.creatorSold,
      checkpoints,
      learnedWeight
    }
    database.saveOutcome(e.mint,{...out,firstSeenAt:s.firstSeenAt})
    return out
  }

  empty():OutcomeLearning{
    return {label:'PENDING',finalized:false,checkpointsCompleted:0,nextCheckpointMinute:1,maxHunterScore:0,maxTrajectoryScore:0,maxCurveProgressPct:null,maxNetSol60s:0,minBuyPressurePct:100,activitySurvivalScore:0,scoreDrawdownPct:0,curveExpansionPct:0,creatorSoldAtAnyPoint:false,checkpoints:[],learnedWeight:0}
  }
}
