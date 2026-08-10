import { useEffect, useMemo, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import {
  Activity, AlertTriangle, ArrowDownRight, ArrowUpRight, BarChart3, BrainCircuit, ChevronRight,
  CircleDot, Download, Flame, Gauge, Power, Radio, RefreshCw, ShieldCheck, Sparkles,
  Target, TrendingUp, Users, WalletCards, Zap
} from 'lucide-react'
import type { LaunchEvent, StrategySimulation, ExecutionStatus, Position } from './types'

type Health = { ok:boolean; version:number; mode:string; events:number }
type AdaptiveModel = { samples:number; confidence:number; version:string; weights:Array<{feature:string;weight:number}> }
type OutcomeStats = { labels:Array<{label:string;count:number}>; calibration:{sampleSize:number;expansionBaseRatePct:number;reversalBaseRatePct:number;fadeBaseRatePct:number;strongExpansionBaseRatePct:number;avgLearnedWeight:number} }
type StrategyPayload = { simulations:StrategySimulation[] }
type PositionsPayload = { open:Position[]; recent:Position[] }

const safe = (n:number | null | undefined, fallback=0) => Number.isFinite(Number(n)) ? Number(n) : fallback
const short = (s:string | null | undefined) => s ? `${s.slice(0,5)}…${s.slice(-5)}` : '—'
const pct = (n:number | null | undefined) => `${safe(n).toFixed(1)}%`
const num = (n:number | null | undefined) => safe(n).toFixed(Math.abs(safe(n)) >= 10 ? 0 : 2)
const age = (t:number) => { const s=Math.max(0,Math.floor((Date.now()-t)/1000)); return s<60?`${s}s`:s<3600?`${Math.floor(s/60)}m`:`${Math.floor(s/3600)}h` }

export default function App(){
  const [items,setItems]=useState<LaunchEvent[]>([])
  const [connected,setConnected]=useState(false)
  const [health,setHealth]=useState<Health|null>(null)
  const [adaptive,setAdaptive]=useState<AdaptiveModel|null>(null)
  const [outcomes,setOutcomes]=useState<OutcomeStats|null>(null)
  const [strategies,setStrategies]=useState<StrategyPayload|null>(null)
  const [execStatus,setExecStatus]=useState<ExecutionStatus|null>(null)
  const [positions,setPositions]=useState<PositionsPayload>({open:[],recent:[]})
  const [activeTab,setActiveTab]=useState<'overview'|'radar'|'strategies'|'execution'>('overview')
  const [,tick]=useState(0)

  const refreshMeta=()=>{
    fetch('/api/health').then(r=>r.json()).then(setHealth).catch(()=>{})
    fetch('/api/adaptive/model').then(r=>r.json()).then(setAdaptive).catch(()=>{})
    fetch('/api/outcomes/stats').then(r=>r.json()).then(setOutcomes).catch(()=>{})
    fetch('/api/strategies').then(r=>r.json()).then(setStrategies).catch(()=>{})
  }

  const refreshExecution=()=>{
    fetch('/api/execution/status').then(r=>r.json()).then(setExecStatus).catch(()=>{})
    fetch('/api/execution/positions').then(r=>r.json()).then(setPositions).catch(()=>{})
  }

  const callExecutionAdmin=(path:string,body?:object)=>{
    const token=window.prompt('Admin token (EXECUTION_ADMIN_TOKEN)')
    if(!token)return
    fetch(path,{method:'POST',headers:{'Content-Type':'application/json','x-admin-token':token},body:JSON.stringify(body||{})})
      .then(r=>{if(!r.ok)throw new Error('unauthorized or request failed');return r.json()})
      .then(refreshExecution)
      .catch(()=>window.alert('Request failed - check the admin token.'))
  }

  useEffect(()=>{
    fetch('/api/launches').then(r=>r.json()).then(setItems).catch(()=>{})
    refreshMeta()
    refreshExecution()
    const proto=location.protocol==='https:'?'wss:':'ws:'
    const ws=new WebSocket(`${proto}//${location.host}/ws`)
    ws.onopen=()=>setConnected(true)
    ws.onclose=()=>setConnected(false)
    ws.onmessage=e=>{
      const m=JSON.parse(e.data)
      if(m.type==='snapshot') setItems(m.data)
      if(m.type==='launch') setItems(cur=>[m.data,...cur.filter(x=>x.id!==m.data.id)].sort((a,b)=>b.updatedAt-a.updatedAt).slice(0,250))
    }
    return()=>ws.close()
  },[])

  useEffect(()=>{
    const timer=setInterval(()=>tick(x=>x+1),1000)
    const meta=setInterval(refreshMeta,30000)
    const exec=setInterval(refreshExecution,5000)
    return()=>{clearInterval(timer);clearInterval(meta);clearInterval(exec)}
  },[])

  const analytics=useMemo(()=>{
    const total=items.length
    const priority=items.filter(x=>x.signal==='PRIORITY').length
    const hot=items.filter(x=>['EXPLODING','ACCELERATING'].includes(x.prediction?.state)).length
    const smart=items.reduce((a,x)=>a+safe(x.walletIntelligence?.smartWalletsPresent),0)
    const avgHunter=total?items.reduce((a,x)=>a+x.score,0)/total:0
    const avgTrajectory=total?items.reduce((a,x)=>a+safe(x.prediction?.trajectoryScore),0)/total:0
    const avgPressure=total?items.reduce((a,x)=>a+safe(x.flow?.buyPressurePct),0)/total:0
    const avgOrganic=total?items.reduce((a,x)=>a+safe(x.walletIntelligence?.organicScore),0)/total:0
    const sorted=[...items].sort((a,b)=>b.score-a.score)
    return {total,priority,hot,smart,avgHunter,avgTrajectory,avgPressure,avgOrganic,top:sorted.slice(0,8)}
  },[items])

  const momentumSeries=useMemo(()=>{
    const bins=[5,15,30,60]
    return bins.map(sec=>{
      const relevant=items.filter(x=>(Date.now()-x.updatedAt)<=sec*1000)
      return {
        label:`${sec}s`,
        buys:relevant.reduce((a,x)=>a+safe(x.flow?.buys5s),0),
        sells:relevant.reduce((a,x)=>a+safe(x.flow?.sells5s),0),
      }
    })
  },[items,tick])

  const stateMix=useMemo(()=>{
    const names=['EXPLODING','ACCELERATING','STABLE','FADING','REVERSING','FORMING'] as const
    return names.map(name=>({name,value:items.filter(x=>x.prediction?.state===name).length}))
  },[items])

  return <div className="appShell">
    <aside className="sidebar">
      <div className="brandMark"><div className="logoOrb"><CircleDot size={20}/></div><div><strong>Launch Hunter</strong><span>Phantom / Solana</span></div></div>
      <nav>
        <button className={activeTab==='overview'?'navItem active':'navItem'} onClick={()=>setActiveTab('overview')}><Gauge size={18}/><span>Intelligence</span></button>
        <button className={activeTab==='radar'?'navItem active':'navItem'} onClick={()=>setActiveTab('radar')}><Radio size={18}/><span>Live Radar</span></button>
        <button className={activeTab==='strategies'?'navItem active':'navItem'} onClick={()=>setActiveTab('strategies')}><BrainCircuit size={18}/><span>Strategy Lab</span></button>
        <button className={activeTab==='execution'?'navItem active':'navItem'} onClick={()=>setActiveTab('execution')}><WalletCards size={18}/><span>Execution</span></button>
      </nav>
      <div className="sideBottom">
        <div className="networkCard"><span>Network</span><b><i className={connected?'pulseDot on':'pulseDot'}/> Solana Mainnet</b><small>LaunchLab listener · V9.0.1</small></div>
        <a className="exportBtn" href="/api/snapshot.json" target="_blank" rel="noreferrer"><Download size={16}/> Export snapshot</a>
      </div>
    </aside>

    <main className="mainCanvas">
      <header className="topbar">
        <div><div className="kicker"><Sparkles size={14}/> Adaptive on-chain intelligence</div><h1>Phantom Launch <span>Hunter V9</span></h1><p>First-seconds launch analysis, wallet intelligence, historical memory and adaptive scoring.</p></div>
        <div className="topActions"><div className={connected?'liveBadge live':'liveBadge'}><i/>{connected?'LIVE':'OFFLINE'}</div><button className="iconBtn" onClick={refreshMeta} title="Refresh"><RefreshCw size={17}/></button><button className="testBtn" onClick={()=>callExecutionAdmin('/api/dev/mock-launch')}><Zap size={16}/> Test signal</button></div>
      </header>

      {activeTab==='overview' && <>
        <section className="metricGrid">
          <MetricCard icon={<Target/>} label="Tracked launches" value={analytics.total.toString()} delta={`${analytics.priority} priority`} tone="violet"/>
          <MetricCard icon={<Flame/>} label="Momentum active" value={analytics.hot.toString()} delta={`${analytics.avgTrajectory.toFixed(0)} avg trajectory`} tone="green"/>
          <MetricCard icon={<Users/>} label="Smart wallets" value={analytics.smart.toString()} delta={`${analytics.avgOrganic.toFixed(0)} organic score`} tone="blue"/>
          <MetricCard icon={<BrainCircuit/>} label="Adaptive model" value={`${adaptive?.confidence??0}%`} delta={`${adaptive?.samples??0} finalized samples`} tone="amber"/>
        </section>

        <section className="heroGrid">
          <div className="glassCard chartCard wide">
            <CardHead icon={<Activity/>} title="Live order-flow pulse" subtitle="Buy and sell activity across recent launch windows" />
            <FlowChart data={momentumSeries}/>
          </div>
          <div className="glassCard chartCard">
            <CardHead icon={<BarChart3/>} title="Momentum state mix" subtitle="Current distribution of tracked launches" />
            <StateDonut data={stateMix}/>
          </div>
        </section>

        <section className="insightGrid">
          <div className="glassCard">
            <CardHead icon={<TrendingUp/>} title="Signal quality" subtitle="Current live averages" />
            <div className="qualityBars">
              <QualityBar label="Hunter score" value={analytics.avgHunter}/>
              <QualityBar label="Trajectory" value={analytics.avgTrajectory}/>
              <QualityBar label="Buy pressure" value={analytics.avgPressure}/>
              <QualityBar label="Organic flow" value={analytics.avgOrganic}/>
            </div>
          </div>
          <div className="glassCard">
            <CardHead icon={<ShieldCheck/>} title="Outcome calibration" subtitle="Finalized historical observations" />
            <OutcomePanel data={outcomes}/>
          </div>
          <div className="glassCard">
            <CardHead icon={<BrainCircuit/>} title="Adaptive engine" subtitle={adaptive?.version || 'Waiting for training data'} />
            <AdaptivePanel model={adaptive}/>
          </div>
        </section>

        <section className="glassCard leaderboard">
          <CardHead icon={<Zap/>} title="Highest-conviction launches" subtitle="Ranked by current Hunter Score" action={<button onClick={()=>setActiveTab('radar')}>Open live radar <ChevronRight size={14}/></button>}/>
          <CompactLaunchTable items={analytics.top}/>
        </section>
      </>}

      {activeTab==='radar' && <section className="glassCard radarCard">
        <CardHead icon={<Radio/>} title="Live LaunchLab radar" subtitle="Real-time order flow, wallet quality, pattern memory and creator behavior" action={<div className="radarSummary"><span>{analytics.priority} priority</span><span>{analytics.hot} momentum</span></div>}/>
        <LiveRadar items={items}/>
      </section>}

      {activeTab==='strategies' && <StrategyLab strategies={strategies} adaptive={adaptive}/>}

      {activeTab==='execution' && <ExecutionPanel status={execStatus} positions={positions} onKillSwitch={()=>callExecutionAdmin('/api/execution/kill-switch')} onToggleEnabled={()=>callExecutionAdmin('/api/execution/mode',{enabled:!execStatus?.enabled})} onToggleMode={()=>callExecutionAdmin('/api/execution/mode',{mode:execStatus?.mode==='LIVE'?'PAPER':'LIVE'})}/>}

      <footer><ShieldCheck size={15}/> Includes an autonomous execution layer for the LaunchLab signals above (ships disabled, in paper mode). Scores rank measured on-chain behavior; they do not guarantee price performance or profit, and live trading risks real capital.</footer>
    </main>
  </div>
}

function MetricCard({icon,label,value,delta,tone}:{icon:ReactNode;label:string;value:string;delta:string;tone:string}){
  return <div className={`metricCard ${tone}`}><div className="metricIcon">{icon}</div><div className="metricCopy"><span>{label}</span><strong>{value}</strong><small>{delta}</small></div><div className="metricSpark"><i/><i/><i/><i/><i/></div></div>
}

function CardHead({icon,title,subtitle,action}:{icon:ReactNode;title:string;subtitle:string;action?:ReactNode}){
  return <div className="cardHead"><div className="cardTitle"><div className="miniIcon">{icon}</div><div><h2>{title}</h2><p>{subtitle}</p></div></div>{action}</div>
}

function FlowChart({data}:{data:Array<{label:string;buys:number;sells:number}>}){
  const max=Math.max(1,...data.flatMap(d=>[d.buys,d.sells]))
  const w=760,h=250,pad=34
  const x=(i:number)=>pad+i*((w-pad*2)/(Math.max(1,data.length-1)))
  const y=(v:number)=>h-pad-(v/max)*(h-pad*2)
  const path=(key:'buys'|'sells')=>data.map((d,i)=>`${i?'L':'M'} ${x(i)} ${y(d[key])}`).join(' ')
  return <div className="flowChart"><svg viewBox={`0 0 ${w} ${h}`} role="img" aria-label="Live order flow chart">
    <defs><linearGradient id="buyFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="currentColor" stopOpacity=".22"/><stop offset="100%" stopColor="currentColor" stopOpacity="0"/></linearGradient></defs>
    {[0,.25,.5,.75,1].map((v,i)=><line key={i} x1={pad} x2={w-pad} y1={pad+v*(h-pad*2)} y2={pad+v*(h-pad*2)} className="gridLine"/>) }
    <path d={`${path('buys')} L ${x(data.length-1)} ${h-pad} L ${x(0)} ${h-pad} Z`} className="buyArea"/>
    <path d={path('buys')} className="buyLine"/>
    <path d={path('sells')} className="sellLine"/>
    {data.map((d,i)=><g key={d.label}><circle cx={x(i)} cy={y(d.buys)} r="4" className="buyDot"/><circle cx={x(i)} cy={y(d.sells)} r="4" className="sellDot"/><text x={x(i)} y={h-8} textAnchor="middle" className="axisText">{d.label}</text></g>)}
  </svg><div className="chartLegend"><span><i className="legendDot buyDotBg"/>Buys</span><span><i className="legendDot sellDotBg"/>Sells</span><b>{data.at(-1)?.buys??0} / {data.at(-1)?.sells??0}</b></div></div>
}

function StateDonut({data}:{data:Array<{name:string;value:number}>}){
  const total=Math.max(1,data.reduce((a,d)=>a+d.value,0))
  let cursor=0
  const radius=64,circ=2*Math.PI*radius
  return <div className="donutWrap"><div className="donut"><svg viewBox="0 0 180 180"><circle cx="90" cy="90" r={radius} className="donutTrack"/>{data.map((d,i)=>{const share=d.value/total, dash=share*circ, offset=-cursor*circ;cursor+=share;return <circle key={d.name} cx="90" cy="90" r={radius} className={`donutSeg seg${i}`} strokeDasharray={`${dash} ${circ-dash}`} strokeDashoffset={offset}/>})}</svg><div className="donutCenter"><strong>{total===1&&data.every(x=>x.value===0)?0:total}</strong><span>launches</span></div></div><div className="stateLegend">{data.map((d,i)=><div key={d.name}><span><i className={`legendDot segBg${i}`}/>{d.name.toLowerCase()}</span><b>{d.value}</b></div>)}</div></div>
}

function QualityBar({label,value}:{label:string;value:number}){return <div className="qualityRow"><div><span>{label}</span><b>{value.toFixed(0)}</b></div><div className="qualityTrack"><i style={{width:`${Math.min(100,Math.max(0,value))}%`}}/></div></div>}

function OutcomePanel({data}:{data:OutcomeStats|null}){
  const c=data?.calibration
  const cards=[['Expansion',c?.expansionBaseRatePct??0,'up'],['Reversal',c?.reversalBaseRatePct??0,'down'],['Fade',c?.fadeBaseRatePct??0,'warn']]
  return <div className="outcomeGrid">{cards.map(([name,val,tone])=><div className={`outcomeStat ${tone}`} key={String(name)}><span>{name}</span><strong>{Number(val).toFixed(1)}%</strong></div>)}<div className="calibrationFoot"><span>Finalized sample</span><b>{c?.sampleSize??0}</b></div></div>
}

function AdaptivePanel({model}:{model:AdaptiveModel|null}){
  const top=[...(model?.weights??[])].sort((a,b)=>Math.abs(b.weight)-Math.abs(a.weight)).slice(0,5)
  return <div className="adaptivePanel"><div className="adaptiveScore"><div className="ring" style={{'--score':`${model?.confidence??0}%`} as CSSProperties}><strong>{model?.confidence??0}</strong><span>confidence</span></div><div><span>Training samples</span><b>{model?.samples??0}</b><small>{model?.samples&&model.samples>=20?'adaptive adjustments active':'cold-start protection active'}</small></div></div><div className="weightList">{top.length?top.map(w=><div key={w.feature}><span>{w.feature}</span><b className={w.weight>=0?'positive':'negative'}>{w.weight>=0?'+':''}{w.weight.toFixed(2)}</b></div>):<div className="emptyMini">Weights appear after finalized outcomes.</div>}</div></div>
}

function CompactLaunchTable({items}:{items:LaunchEvent[]}){
  return <div className="compactTable"><div className="compactHead"><span>Token</span><span>Hunter</span><span>Momentum</span><span>Flow</span><span>Wallet quality</span><span>Pattern</span></div>{items.length===0?<div className="emptyState">Waiting for launches to rank.</div>:items.map(x=><div className="compactRow" key={x.id}><span><b>{short(x.mint)}</b><small>{age(x.firstSeenAt)} · {short(x.token.creator)}</small></span><span><ScorePill score={x.score}/></span><span><StatePill state={x.prediction.state}/></span><span><b className="positive">+{num(x.flow.netSol60s)} SOL</b><small>{pct(x.flow.buyPressurePct)} buy pressure</small></span><span><b>{num(x.walletIntelligence.avgSmartScore)}</b><small>{x.walletIntelligence.smartWalletsPresent} smart wallets</small></span><span><b>{pct(x.patternMemory.expansionProbabilityPct)}</b><small>{x.patternMemory.sampleSize} matches</small></span></div>)}</div>
}

function LiveRadar({items}:{items:LaunchEvent[]}){
  return <div className="radarTableWrap"><table className="radarTable"><thead><tr><th>Token</th><th>Hunter</th><th>Trajectory</th><th>Flow</th><th>Wallet intelligence</th><th>Pattern memory</th><th>Adaptive</th><th>Creator</th></tr></thead><tbody>{items.length===0&&<tr><td colSpan={8}><div className="emptyState tall"><Radio size={28}/> Waiting for LaunchLab activity…</div></td></tr>}{items.map(x=><tr key={x.id} className={x.signal==='PRIORITY'?'priorityRow':''}><td><div className="tokenCell"><div className="tokenAvatar">{(x.mint||'SO').slice(0,2).toUpperCase()}</div><div><b>{short(x.mint)}</b><small>{age(x.firstSeenAt)} · {x.decodedInstruction.exact?'IDL exact':'fallback'}</small></div></div></td><td><ScorePill score={x.score}/><small className="cellSub">{x.signal}</small></td><td><StatePill state={x.prediction.state}/><small className="cellSub">{x.prediction.trajectoryScore} · {x.prediction.confidence}%</small></td><td><div className="flowCell"><b className="positive"><ArrowUpRight size={13}/>{x.flow.buys60s}</b><b className="negative"><ArrowDownRight size={13}/>{x.flow.sells60s}</b><small>{num(x.flow.netSol60s)} SOL net</small></div></td><td><b>{x.walletIntelligence.smartWalletsPresent} smart</b><small className="cellSub">organic {num(x.walletIntelligence.organicScore)} · coord {num(x.walletIntelligence.coordinationRisk)}</small></td><td><b>{pct(x.patternMemory.expansionProbabilityPct)} expand</b><small className="cellSub">{pct(x.patternMemory.reversalProbabilityPct)} reverse · n={x.patternMemory.sampleSize}</small></td><td><b>{x.adaptiveScoring.adaptiveScore}</b><small className="cellSub">{x.adaptiveScoring.scoreAdjustment>=0?'+':''}{x.adaptiveScoring.scoreAdjustment} · {x.adaptiveScoring.modelConfidence}% conf</small></td><td>{x.creatorProfile.currentLaunchSold?<span className="creator sold">SOLD</span>:<span className="creator clean">CLEAN</span>}<small className="cellSub">{num(x.creatorProfile.sellRatePct)}% early-sell</small></td></tr>)}</tbody></table></div>
}

function StrategyLab({strategies,adaptive}:{strategies:StrategyPayload|null;adaptive:AdaptiveModel|null}){
  const sims=strategies?.simulations??[]
  return <div className="strategyPage"><section className="strategyHero glassCard"><div><div className="kicker"><BrainCircuit size={14}/> Historical simulation environment</div><h2>Strategy Lab</h2><p>Compare signal rules against finalized outcomes independently of the live execution layer.</p></div><div className="modelBadge"><span>Adaptive model</span><strong>{adaptive?.confidence??0}%</strong><small>{adaptive?.samples??0} samples</small></div></section><section className="strategyGrid">{sims.length?sims.map(s=><StrategyCard key={s.strategy.id} sim={s}/>):<><SkeletonStrategy/><SkeletonStrategy/><SkeletonStrategy/></>}</section><section className="glassCard strategyNote"><ShieldCheck size={18}/><div><b>Simulation boundary</b><p>This lab evaluates signal quality and realized outcome labels against history; it does not place orders. Live and paper order execution is handled separately by the Execution tab.</p></div></section></div>
}

function StrategyCard({sim}:{sim:StrategySimulation}){
  return <article className="strategyCard glassCard"><div className="strategyTop"><div><span className={`verdict ${sim.verdict.toLowerCase()}`}>{sim.verdict.replace('_',' ')}</span><h3>{sim.strategy.name}</h3><p>{sim.strategy.description}</p></div><div className="expectancy"><span>Expectancy</span><strong>{sim.expectancyIndex.toFixed(1)}</strong></div></div><div className="strategyMetrics"><div><span>Expansion hit</span><b className="positive">{sim.expansionHitRatePct.toFixed(1)}%</b></div><div><span>Reversal</span><b className="negative">{sim.reversalRatePct.toFixed(1)}%</b></div><div><span>Coverage</span><b>{sim.coveragePct.toFixed(1)}%</b></div><div><span>Avg drawdown</span><b>{sim.avgScoreDrawdownPct.toFixed(1)}%</b></div></div><div className="strategyBar"><i style={{width:`${Math.min(100,sim.confidence)}%`}}/></div><small>{sim.matchedSamples} matched / {sim.totalHistoricalSamples} finalized · {sim.confidence}% confidence</small></article>
}

function SkeletonStrategy(){return <article className="strategyCard glassCard skeleton"><div/><div/><div/><span>Waiting for finalized historical samples…</span></article>}

function ExecutionPanel({status,positions,onKillSwitch,onToggleEnabled,onToggleMode}:{status:ExecutionStatus|null;positions:PositionsPayload;onKillSwitch:()=>void;onToggleEnabled:()=>void;onToggleMode:()=>void}){
  const s=status
  return <div className="strategyPage">
    <section className="strategyHero glassCard">
      <div>
        <div className="kicker"><WalletCards size={14}/> Autonomous order execution</div>
        <h2>Execution</h2>
        <p>Buys and sells LaunchLab tokens on PRIORITY signals, bounded by the risk limits configured in .env. Ships disabled and in paper mode.</p>
      </div>
      <div className="modelBadge">
        <span>Status</span>
        <strong className={s?.enabled?'positive':'negative'}>{s?.enabled?'ENABLED':'DISABLED'}</strong>
        <small>{s?.mode??'—'} mode</small>
      </div>
    </section>

    <section className="metricGrid">
      <MetricCard icon={<WalletCards/>} label="Wallet balance" value={s?.balanceSol!=null?`${num(s.balanceSol)} SOL`:'—'} delta={s?.walletPublicKey?short(s.walletPublicKey):'no wallet configured'} tone="blue"/>
      <MetricCard icon={<Target/>} label="Open positions" value={`${s?.openPositions??0}/${s?.maxConcurrentPositions??0}`} delta="concurrent cap" tone="violet"/>
      <MetricCard icon={<TrendingUp/>} label="Daily PnL" value={s?`${num(s.dailyPnlSol)} SOL`:'—'} delta={s?.dailyHalted?'halted - loss limit hit':`cap ${num(s?.maxDailyLossSol)} SOL`} tone={s&&s.dailyPnlSol<0?'amber':'green'}/>
      <MetricCard icon={<AlertTriangle/>} label="Kill switch" value={s?.dailyHalted?'HALTED':'ARMED'} delta="halts new entries only" tone={s?.dailyHalted?'amber':'green'}/>
    </section>

    <section className="glassCard">
      <CardHead icon={<Power/>} title="Controls" subtitle="Enable/mode changes and the kill switch require the EXECUTION_ADMIN_TOKEN" action={<div className="radarSummary">
        <button className="testBtn" onClick={onToggleEnabled}>{s?.enabled?'Disable':'Enable'}</button>
        <button className="testBtn" onClick={onToggleMode}>Switch to {s?.mode==='LIVE'?'PAPER':'LIVE'}</button>
        <button className="testBtn" onClick={onKillSwitch}><AlertTriangle size={14}/> Kill switch</button>
      </div>}/>
    </section>

    <section className="glassCard leaderboard">
      <CardHead icon={<Radio/>} title="Open positions" subtitle="Currently held"/>
      <PositionsTable items={positions.open}/>
    </section>
    <section className="glassCard leaderboard">
      <CardHead icon={<BarChart3/>} title="Recent positions" subtitle="Most recent, open or closed"/>
      <PositionsTable items={positions.recent}/>
    </section>
  </div>
}

function PositionsTable({items}:{items:Position[]}){
  return <div className="compactTable">
    <div className="compactHead"><span>Token</span><span>Mode</span><span>Status</span><span>Entry</span><span>PnL</span><span>Exit</span></div>
    {items.length===0?<div className="emptyState">No positions yet.</div>:items.map(p=>
      <div className="compactRow" key={p.id}>
        <span><b>{short(p.mint)}</b><small>{age(p.openedAt)} ago · score {p.hunterScoreAtEntry}</small></span>
        <span>{p.mode}</span>
        <span>{p.status}</span>
        <span><b>{num(p.entrySol)} SOL</b><small>@ {p.entryPrice.toFixed(8)}</small></span>
        <span><b className={p.realizedPnlSol>=0?'positive':'negative'}>{p.realizedPnlSol>=0?'+':''}{num(p.realizedPnlSol)} SOL</b></span>
        <span><small>{p.exitReason??'—'}</small></span>
      </div>
    )}
  </div>
}
function ScorePill({score}:{score:number}){return <span className={`scorePill ${score>=80?'high':score>=60?'mid':'low'}`}>{score}</span>}
function StatePill({state}:{state:string}){return <span className={`statePill ${state.toLowerCase()}`}>{state}</span>}
