import type { LaunchEvent } from './types.js'
type Input=Omit<LaunchEvent,'score'|'risk'|'momentum'|'signal'>

export function scoreLaunch(x:Input){
  let score=30
  if(x.latencyMs<=200) score+=10; else if(x.latencyMs<=700) score+=6; else if(x.latencyMs>2500) score-=6
  if(!x.txOk) score-=30
  const t=x.token,c=x.curve,f=x.flow,p=x.creatorProfile,m=x.prediction,w=x.walletIntelligence,pm=x.patternMemory,o=x.outcomeLearning

  if(t.freezeAuthority===null) score+=5; else score-=10
  if(t.top1Pct!=null){if(t.top1Pct<12)score+=5; else if(t.top1Pct>35)score-=10}
  if(t.top5Pct!=null){if(t.top5Pct<40)score+=4; else if(t.top5Pct>70)score-=8}

  if(f.uniqueBuyers60s>=20)score+=12; else if(f.uniqueBuyers60s>=8)score+=8; else if(f.uniqueBuyers60s>=3)score+=4
  if(f.buyPressurePct>=80&&f.buys60s>=5)score+=10; else if(f.buyPressurePct>=65)score+=6
  if(f.acceleration>=1.8&&f.trades5s>=3)score+=12; else if(f.acceleration>=1.2)score+=6
  if(f.netSol60s>5)score+=8; else if(f.netSol60s>1)score+=4
  if(f.sells60s>f.buys60s&&f.trades60s>=4)score-=12
  if(f.creatorSells60s>0)score-=25
  if(p.launchesObserved>=3&&p.launchesWithCreatorSell/p.launchesObserved>.5)score-=8

  if(c.progressPct!=null){if(c.progressPct>=3&&c.progressPct<50)score+=6; if(c.progressPct>=90)score-=4}
  if(m.state==='EXPLODING')score+=8
  else if(m.state==='ACCELERATING')score+=5
  else if(m.state==='FADING')score-=7
  else if(m.state==='REVERSING')score-=14
  if(m.reversalRisk>=65)score-=8
  if(m.exhaustionRisk>=65)score-=5
  if(w.smartWalletSharePct>=30)score+=6
  if(w.avgSmartScore>=65)score+=5
  if(w.organicScore>=75)score+=5
  if(w.newWalletSharePct>=80 && w.uniqueEarlyBuyers>=5)score-=8
  if(w.coordinationRisk>=65)score-=12
  else if(w.coordinationRisk>=40)score-=6
  if(pm.sampleSize>=5 && pm.similarityConfidence>=55){
    if(pm.expansionProbabilityPct>=70)score+=7
    else if(pm.expansionProbabilityPct>=55)score+=4
    if(pm.reversalProbabilityPct>=65)score-=10
    else if(pm.reversalProbabilityPct>=50)score-=6
  }
  if(o.checkpointsCompleted>=1){
    if(o.label==='STRONG_EXPANSION')score+=6
    else if(o.label==='EXPANSION')score+=3
    else if(o.label==='FADE')score-=6
    else if(o.label==='REVERSAL')score-=10
    if(o.scoreDrawdownPct>=35)score-=5
  }
  if(x.adaptiveScoring?.enabled)score+=x.adaptiveScoring.scoreAdjustment
  score=Math.max(0,Math.min(100,Math.round(score)))
  const risk=score>=78?'LOW':score>=52?'MEDIUM':'HIGH'
  const momentum=f.acceleration>=1.8&&f.trades5s>=3?'SURGING':f.trades5s>=4||f.trades15s>=10?'HOT':f.trades60s>=5?'WARM':'COLD'
  const signal=score>=80&&f.uniqueBuyers60s>=5&&!p.currentLaunchSold?'PRIORITY':score>=58?'WATCH':'IGNORE'
  return {score,risk,momentum,signal} as const
}
