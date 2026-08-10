import crypto from 'node:crypto'
import type { FlowMetrics, MomentumPrediction, TradeTick, WalletCluster, WalletIntelligence, WalletProfile } from './types.js'
import { database } from './database.js'

const clamp=(n:number,min=0,max=100)=>Math.max(min,Math.min(max,n))

function profile(wallet:string):WalletProfile{
  const r=database.walletProfile(wallet)
  if(!r){
    return {wallet,firstSeenAt:Date.now(),launchesSeen:0,earlyEntries:0,highMomentumEntries:0,creatorAssociations:0,avgEntrySecond:0,bestLaunchScore:0,hitRatePct:0,ageClass:'NEW',smartScore:20}
  }
  const launches=Number(r.launches_seen||0)
  const firstSeen=Number(r.first_seen||Date.now())
  const days=(Date.now()-firstSeen)/86400000
  const ageClass:WalletProfile['ageClass']=launches>=8||days>=30?'ESTABLISHED':launches>=2||days>=3?'RECENT':'NEW'
  let smart=20
  smart+=Math.min(25,launches*2.5)
  smart+=Math.min(30,Number(r.hitRatePct||0)*.3)
  smart+=Math.min(15,Number(r.best_launch_score||0)*.15)
  if(Number(r.avgEntrySecond||0)>0 && Number(r.avgEntrySecond)<=10)smart+=10
  if(Number(r.creator_associations||0)>0)smart-=Math.min(20,Number(r.creator_associations||0)*5)
  smart=clamp(Math.round(smart))
  return {
    wallet,
    firstSeenAt:firstSeen,
    launchesSeen:launches,
    earlyEntries:Number(r.early_entries||0),
    highMomentumEntries:Number(r.high_momentum_entries||0),
    creatorAssociations:Number(r.creator_associations||0),
    avgEntrySecond:Number(Number(r.avgEntrySecond||0).toFixed(2)),
    bestLaunchScore:Number(r.best_launch_score||0),
    hitRatePct:Number(Number(r.hitRatePct||0).toFixed(1)),
    ageClass,
    smartScore:smart
  }
}

function clusterWallets(wallets:string[]):WalletCluster[]{
  const uniq=[...new Set(wallets)]
  if(uniq.length<2)return []
  const edges:{a:string;b:string;c:number}[]=[]
  for(let i=0;i<uniq.length;i++){
    for(let j=i+1;j<uniq.length;j++){
      const c=database.walletPairCount(uniq[i],uniq[j])
      if(c>=2)edges.push({a:uniq[i],b:uniq[j],c})
    }
  }
  const visited=new Set<string>(), out:WalletCluster[]=[]
  for(const w of uniq){
    if(visited.has(w))continue
    const stack=[w], members=new Set<string>()
    while(stack.length){
      const cur=stack.pop()!; if(visited.has(cur))continue
      visited.add(cur);members.add(cur)
      for(const e of edges){
        if(e.a===cur && !visited.has(e.b))stack.push(e.b)
        if(e.b===cur && !visited.has(e.a))stack.push(e.a)
      }
    }
    if(members.size>=2){
      const arr=[...members]
      const pairCounts:number[]=[]
      for(let i=0;i<arr.length;i++)for(let j=i+1;j<arr.length;j++)pairCounts.push(database.walletPairCount(arr[i],arr[j]))
      const avg=pairCounts.length?pairCounts.reduce((a,b)=>a+b,0)/pairCounts.length:0
      out.push({
        clusterId:crypto.createHash('sha1').update(arr.sort().join('|')).digest('hex').slice(0,10),
        wallets:arr,
        size:arr.length,
        overlapScore:Number(Math.min(100,avg*15).toFixed(1)),
        coordinationRisk:clamp(Math.round(avg*18 + arr.length*5)),
        repeatedTogether:Math.max(0,...pairCounts)
      })
    }
  }
  return out.sort((a,b)=>b.coordinationRisk-a.coordinationRisk)
}

export function analyzeWallets(args:{
  mint:string
  creator:string|null
  firstSeenAt:number
  trades:TradeTick[]
  flow:FlowMetrics
  prediction:MomentumPrediction
  launchScore:number
}):WalletIntelligence{
  const earlyBuys=args.trades.filter(t=>t.side==='BUY' && t.wallet && (t.ts-args.firstSeenAt)<=30000)
  const byWallet=new Map<string,TradeTick>()
  for(const t of earlyBuys) if(t.wallet && !byWallet.has(t.wallet)) byWallet.set(t.wallet,t)

  const wallets=[...byWallet.keys()]
  for(const [wallet,t] of byWallet){
    database.recordWalletEntry({
      wallet,
      mint:args.mint,
      entrySecond:Math.max(0,(t.ts-args.firstSeenAt)/1000),
      launchScore:args.launchScore,
      trajectoryScore:args.prediction.trajectoryScore,
      momentumState:args.prediction.state,
      isCreator:Boolean(args.creator && wallet===args.creator)
    })
  }
  if(wallets.length>=2)database.recordWalletPairs(wallets,args.mint)

  const profiles=wallets.map(profile).sort((a,b)=>b.smartScore-a.smartScore)
  const smart=profiles.filter(p=>p.smartScore>=65)
  const newWallets=profiles.filter(p=>p.ageClass==='NEW')
  const clusters=clusterWallets(wallets)
  const coordinationRisk=clusters.length?Math.max(...clusters.map(c=>c.coordinationRisk)):0
  const avgSmart=profiles.length?profiles.reduce((a,p)=>a+p.smartScore,0)/profiles.length:0
  const strongest=profiles.length?profiles[0].smartScore:0
  const smartShare=profiles.length?smart.length/profiles.length*100:0
  const newShare=profiles.length?newWallets.length/profiles.length*100:0

  let organic=65
  organic += Math.min(20,profiles.length*2)
  organic += smartShare*.12
  organic -= newShare*.18
  organic -= coordinationRisk*.35
  if(args.flow.buyPressurePct>=70)organic+=8
  organic=clamp(Math.round(organic))

  return {
    uniqueEarlyBuyers:profiles.length,
    smartWalletsPresent:smart.length,
    smartWalletSharePct:Number(smartShare.toFixed(1)),
    avgSmartScore:Number(avgSmart.toFixed(1)),
    strongestWalletScore:strongest,
    newWalletSharePct:Number(newShare.toFixed(1)),
    coordinationRisk,
    organicScore:organic,
    clusterCount:clusters.length,
    repeatedWallets:profiles.filter(p=>p.launchesSeen>=3).slice(0,10).map(p=>p.wallet),
    topWallets:profiles.slice(0,10),
    clusters:clusters.slice(0,8)
  }
}
