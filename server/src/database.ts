import Database from 'better-sqlite3'
import fs from 'node:fs'
import path from 'node:path'
import type { LaunchEvent } from './types.js'
import type { Position, DailyStats } from './execution/types.js'

const dbPath=process.env.SQLITE_PATH||path.resolve('data/launch-radar-v9.sqlite')
fs.mkdirSync(path.dirname(dbPath),{recursive:true})
const db=new Database(dbPath)
db.pragma('journal_mode = WAL')
db.exec(`
CREATE TABLE IF NOT EXISTS launches(
 mint TEXT PRIMARY KEY, creator TEXT, first_seen INTEGER, updated_at INTEGER,
 score INTEGER, signal TEXT, momentum TEXT, creator_sold INTEGER, payload TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS creator_launches(
 creator TEXT NOT NULL, mint TEXT NOT NULL, first_seen INTEGER NOT NULL,
 sold_early INTEGER NOT NULL DEFAULT 0, max_score INTEGER NOT NULL DEFAULT 0,
 PRIMARY KEY(creator,mint)
);
CREATE INDEX IF NOT EXISTS idx_creator_launches_creator ON creator_launches(creator);
CREATE TABLE IF NOT EXISTS wallets(
 wallet TEXT PRIMARY KEY,
 first_seen INTEGER NOT NULL,
 launches_seen INTEGER NOT NULL DEFAULT 0,
 early_entries INTEGER NOT NULL DEFAULT 0,
 high_momentum_entries INTEGER NOT NULL DEFAULT 0,
 creator_associations INTEGER NOT NULL DEFAULT 0,
 total_entry_second REAL NOT NULL DEFAULT 0,
 best_launch_score INTEGER NOT NULL DEFAULT 0,
 updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS wallet_launches(
 wallet TEXT NOT NULL,
 mint TEXT NOT NULL,
 first_entry_at INTEGER NOT NULL,
 entry_second REAL NOT NULL,
 launch_score INTEGER NOT NULL DEFAULT 0,
 trajectory_score INTEGER NOT NULL DEFAULT 0,
 momentum_state TEXT,
 creator_wallet INTEGER NOT NULL DEFAULT 0,
 PRIMARY KEY(wallet,mint)
);
CREATE INDEX IF NOT EXISTS idx_wallet_launches_wallet ON wallet_launches(wallet);
CREATE INDEX IF NOT EXISTS idx_wallet_launches_mint ON wallet_launches(mint);
CREATE TABLE IF NOT EXISTS wallet_pairs(
 wallet_a TEXT NOT NULL,
 wallet_b TEXT NOT NULL,
 together_count INTEGER NOT NULL DEFAULT 0,
 updated_at INTEGER NOT NULL,
 PRIMARY KEY(wallet_a,wallet_b)
);
CREATE TABLE IF NOT EXISTS wallet_pair_launches(
 wallet_a TEXT NOT NULL,
 wallet_b TEXT NOT NULL,
 mint TEXT NOT NULL,
 first_seen INTEGER NOT NULL,
 PRIMARY KEY(wallet_a,wallet_b,mint)
);
CREATE TABLE IF NOT EXISTS launch_outcomes(
 mint TEXT PRIMARY KEY,
 first_seen INTEGER NOT NULL,
 updated_at INTEGER NOT NULL,
 label TEXT NOT NULL DEFAULT 'PENDING',
 finalized INTEGER NOT NULL DEFAULT 0,
 max_hunter_score INTEGER NOT NULL DEFAULT 0,
 max_trajectory_score INTEGER NOT NULL DEFAULT 0,
 max_curve_progress REAL,
 max_net_sol REAL NOT NULL DEFAULT 0,
 min_buy_pressure REAL NOT NULL DEFAULT 100,
 creator_sold_any INTEGER NOT NULL DEFAULT 0,
 payload TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS outcome_checkpoints(
 mint TEXT NOT NULL,
 minute INTEGER NOT NULL,
 captured_at INTEGER NOT NULL,
 payload TEXT NOT NULL,
 PRIMARY KEY(mint,minute)
);
CREATE INDEX IF NOT EXISTS idx_launch_outcomes_label ON launch_outcomes(label);
CREATE TABLE IF NOT EXISTS pattern_vectors(
 mint TEXT PRIMARY KEY,
 created_at INTEGER NOT NULL,
 updated_at INTEGER NOT NULL,
 hunter_score INTEGER NOT NULL,
 trajectory_score INTEGER NOT NULL,
 momentum_state TEXT NOT NULL,
 outcome TEXT NOT NULL,
 vector TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_pattern_vectors_updated ON pattern_vectors(updated_at DESC);
CREATE TABLE IF NOT EXISTS momentum_snapshots(
 mint TEXT NOT NULL, checkpoint INTEGER NOT NULL, captured_at INTEGER NOT NULL,
 payload TEXT NOT NULL, PRIMARY KEY(mint,checkpoint)
);
CREATE TABLE IF NOT EXISTS positions(
 id TEXT PRIMARY KEY, mint TEXT NOT NULL, status TEXT NOT NULL, mode TEXT NOT NULL,
 opened_at INTEGER NOT NULL, closed_at INTEGER, entry_sol REAL NOT NULL,
 realized_pnl_sol REAL NOT NULL DEFAULT 0, payload TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_positions_status ON positions(status);
CREATE INDEX IF NOT EXISTS idx_positions_mint_status ON positions(mint,status);
CREATE TABLE IF NOT EXISTS trading_daily_stats(
 day TEXT PRIMARY KEY,
 realized_pnl_sol REAL NOT NULL DEFAULT 0,
 trades_opened INTEGER NOT NULL DEFAULT 0,
 trades_closed INTEGER NOT NULL DEFAULT 0,
 halted INTEGER NOT NULL DEFAULT 0
);
`)
const upsertLaunch=db.prepare(`INSERT INTO launches(mint,creator,first_seen,updated_at,score,signal,momentum,creator_sold,payload)
VALUES(@mint,@creator,@first_seen,@updated_at,@score,@signal,@momentum,@creator_sold,@payload)
ON CONFLICT(mint) DO UPDATE SET creator=excluded.creator,updated_at=excluded.updated_at,score=excluded.score,signal=excluded.signal,momentum=excluded.momentum,creator_sold=excluded.creator_sold,payload=excluded.payload`)
const upsertCreator=db.prepare(`INSERT INTO creator_launches(creator,mint,first_seen,sold_early,max_score)
VALUES(@creator,@mint,@first_seen,@sold,@score)
ON CONFLICT(creator,mint) DO UPDATE SET sold_early=MAX(sold_early,excluded.sold_early),max_score=MAX(max_score,excluded.max_score)`)

const walletRow=db.prepare(`SELECT * FROM wallets WHERE wallet=?`)
const walletLaunchRows=db.prepare(`SELECT * FROM wallet_launches WHERE wallet=? ORDER BY first_entry_at DESC LIMIT 100`)
const upsertWallet=db.prepare(`INSERT INTO wallets(wallet,first_seen,launches_seen,early_entries,high_momentum_entries,creator_associations,total_entry_second,best_launch_score,updated_at)
VALUES(@wallet,@first_seen,1,@early,@high,@creator,@entry_second,@score,@updated_at)
ON CONFLICT(wallet) DO UPDATE SET
 launches_seen=wallets.launches_seen+CASE WHEN NOT EXISTS(SELECT 1 FROM wallet_launches wl WHERE wl.wallet=@wallet AND wl.mint=@mint) THEN 1 ELSE 0 END,
 early_entries=wallets.early_entries+@early,
 high_momentum_entries=wallets.high_momentum_entries+@high,
 creator_associations=wallets.creator_associations+@creator,
 total_entry_second=wallets.total_entry_second+@entry_second,
 best_launch_score=MAX(wallets.best_launch_score,@score),
 updated_at=@updated_at`)
const upsertWalletLaunch=db.prepare(`INSERT INTO wallet_launches(wallet,mint,first_entry_at,entry_second,launch_score,trajectory_score,momentum_state,creator_wallet)
VALUES(@wallet,@mint,@first_entry_at,@entry_second,@launch_score,@trajectory_score,@momentum_state,@creator_wallet)
ON CONFLICT(wallet,mint) DO UPDATE SET
 launch_score=MAX(wallet_launches.launch_score,excluded.launch_score),
 trajectory_score=MAX(wallet_launches.trajectory_score,excluded.trajectory_score),
 momentum_state=excluded.momentum_state`)
const upsertPair=db.prepare(`INSERT INTO wallet_pairs(wallet_a,wallet_b,together_count,updated_at)
VALUES(?,?,1,?) ON CONFLICT(wallet_a,wallet_b) DO UPDATE SET together_count=wallet_pairs.together_count+1,updated_at=excluded.updated_at`)

export const database={
 save(e:LaunchEvent){
  if(!e.mint)return
  upsertLaunch.run({mint:e.mint,creator:e.token.creator,first_seen:e.firstSeenAt,updated_at:e.updatedAt,score:e.score,signal:e.signal,momentum:e.momentum,creator_sold:e.creatorProfile.currentLaunchSold?1:0,payload:JSON.stringify(e)})
  if(e.token.creator)upsertCreator.run({creator:e.token.creator,mint:e.mint,first_seen:e.firstSeenAt,sold:e.creatorProfile.currentLaunchSold?1:0,score:e.score})
 },
 launchCreator(mint:string|null){
  if(!mint)return null
  const r=db.prepare(`SELECT creator FROM launches WHERE mint=?`).get(mint) as any
  return r?.creator??null
 },
 creatorStats(creator:string|null){
  if(!creator)return {launchesObserved:0,launchesWithCreatorSell:0,sellRatePct:0,bestScore:0}
  const r=db.prepare(`SELECT COUNT(*) launchesObserved,SUM(sold_early) launchesWithCreatorSell,MAX(max_score) bestScore FROM creator_launches WHERE creator=?`).get(creator) as any
  const launches=Number(r?.launchesObserved||0), sold=Number(r?.launchesWithCreatorSell||0)
  return {launchesObserved:launches,launchesWithCreatorSell:sold,sellRatePct:launches?sold/launches*100:0,bestScore:Number(r?.bestScore||0)}
 },
 saveSnapshots(mint:string,snapshots:any[]){
  const stmt=db.prepare(`INSERT INTO momentum_snapshots(mint,checkpoint,captured_at,payload)
  VALUES(?,?,?,?) ON CONFLICT(mint,checkpoint) DO UPDATE SET captured_at=excluded.captured_at,payload=excluded.payload`)
  const tx=db.transaction((rows:any[])=>{for(const s of rows)stmt.run(mint,s.atSecond,s.capturedAt,JSON.stringify(s))})
  tx(snapshots)
 },
 snapshots(mint:string){return (db.prepare(`SELECT payload FROM momentum_snapshots WHERE mint=? ORDER BY checkpoint ASC`).all(mint) as any[]).map(x=>JSON.parse(x.payload))},

 recordWalletEntry(args:{wallet:string;mint:string;entrySecond:number;launchScore:number;trajectoryScore:number;momentumState:string;isCreator:boolean}){
  const now=Date.now()
  const existing=db.prepare(`SELECT 1 FROM wallet_launches WHERE wallet=? AND mint=?`).get(args.wallet,args.mint)
  const early=args.entrySecond<=10?1:0
  const high=(args.trajectoryScore>=70 || args.momentumState==='EXPLODING' || args.momentumState==='ACCELERATING')?1:0
  if(!existing){
   upsertWallet.run({wallet:args.wallet,first_seen:now,early,high,creator:args.isCreator?1:0,entry_second:args.entrySecond,score:args.launchScore,updated_at:now,mint:args.mint})
  }
  upsertWalletLaunch.run({
   wallet:args.wallet,mint:args.mint,first_entry_at:now,entry_second:args.entrySecond,
   launch_score:args.launchScore,trajectory_score:args.trajectoryScore,momentum_state:args.momentumState,
   creator_wallet:args.isCreator?1:0
  })
 },
 recordWalletPairs(wallets:string[],mint:string){
  const now=Date.now(), uniq=[...new Set(wallets)].sort()
  const seen=db.prepare(`INSERT OR IGNORE INTO wallet_pair_launches(wallet_a,wallet_b,mint,first_seen) VALUES(?,?,?,?)`)
  const tx=db.transaction((rows:string[])=>{
   for(let i=0;i<rows.length;i++)for(let j=i+1;j<rows.length;j++){
    const result=seen.run(rows[i],rows[j],mint,now)
    if(result.changes>0)upsertPair.run(rows[i],rows[j],now)
   }
  })
  tx(uniq.slice(0,40))
 },
 walletProfile(wallet:string){
  const r=walletRow.get(wallet) as any
  if(!r)return null
  const launches=Number(r.launches_seen||0), highs=Number(r.high_momentum_entries||0)
  return {...r,hitRatePct:launches?highs/launches*100:0,avgEntrySecond:launches?Number(r.total_entry_second||0)/launches:0}
 },
 walletPairCount(a:string,b:string){
  const [x,y]=[a,b].sort()
  const r=db.prepare(`SELECT together_count FROM wallet_pairs WHERE wallet_a=? AND wallet_b=?`).get(x,y) as any
  return Number(r?.together_count||0)
 },
 topWallets(limit=50){
  return (db.prepare(`SELECT * FROM wallets ORDER BY high_momentum_entries DESC,best_launch_score DESC LIMIT ?`).all(limit) as any[])
 },

 savePattern(args:{mint:string;hunterScore:number;trajectoryScore:number;momentumState:string;outcome:string;vector:number[]}){
  const now=Date.now()
  db.prepare(`INSERT INTO pattern_vectors(mint,created_at,updated_at,hunter_score,trajectory_score,momentum_state,outcome,vector)
  VALUES(?,?,?,?,?,?,?,?)
  ON CONFLICT(mint) DO UPDATE SET updated_at=excluded.updated_at,hunter_score=excluded.hunter_score,trajectory_score=excluded.trajectory_score,momentum_state=excluded.momentum_state,outcome=excluded.outcome,vector=excluded.vector`)
  .run(args.mint,now,now,args.hunterScore,args.trajectoryScore,args.momentumState,args.outcome,JSON.stringify(args.vector))
 },
 patternRows(limit=3000){
  return db.prepare(`SELECT p.*,
    CASE
      WHEN o.finalized=1 AND o.label IN ('STRONG_EXPANSION','EXPANSION') THEN 'EXPANDED'
      WHEN o.finalized=1 AND o.label IN ('REVERSAL','FADE') THEN 'REVERSED'
      WHEN o.finalized=1 THEN 'NEUTRAL'
      ELSE p.outcome
    END AS outcome
   FROM pattern_vectors p
   LEFT JOIN launch_outcomes o ON o.mint=p.mint
   ORDER BY p.updated_at DESC LIMIT ?`).all(limit) as any[]
 },

 saveOutcome(mint:string, payload:any){
  const now=Date.now()
  db.prepare(`INSERT INTO launch_outcomes(
   mint,first_seen,updated_at,label,finalized,max_hunter_score,max_trajectory_score,
   max_curve_progress,max_net_sol,min_buy_pressure,creator_sold_any,payload
  ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)
  ON CONFLICT(mint) DO UPDATE SET
   updated_at=excluded.updated_at,label=excluded.label,finalized=excluded.finalized,
   max_hunter_score=MAX(launch_outcomes.max_hunter_score,excluded.max_hunter_score),
   max_trajectory_score=MAX(launch_outcomes.max_trajectory_score,excluded.max_trajectory_score),
   max_curve_progress=CASE
     WHEN launch_outcomes.max_curve_progress IS NULL THEN excluded.max_curve_progress
     WHEN excluded.max_curve_progress IS NULL THEN launch_outcomes.max_curve_progress
     ELSE MAX(launch_outcomes.max_curve_progress,excluded.max_curve_progress) END,
   max_net_sol=MAX(launch_outcomes.max_net_sol,excluded.max_net_sol),
   min_buy_pressure=MIN(launch_outcomes.min_buy_pressure,excluded.min_buy_pressure),
   creator_sold_any=MAX(launch_outcomes.creator_sold_any,excluded.creator_sold_any),
   payload=excluded.payload`)
  .run(
    mint,payload.firstSeenAt||now,now,payload.label,payload.finalized?1:0,
    payload.maxHunterScore||0,payload.maxTrajectoryScore||0,payload.maxCurveProgressPct,
    payload.maxNetSol60s||0,payload.minBuyPressurePct??100,payload.creatorSoldAtAnyPoint?1:0,
    JSON.stringify(payload)
  )
 },
 saveOutcomeCheckpoint(mint:string, cp:any){
  db.prepare(`INSERT INTO outcome_checkpoints(mint,minute,captured_at,payload)
   VALUES(?,?,?,?) ON CONFLICT(mint,minute) DO UPDATE SET captured_at=excluded.captured_at,payload=excluded.payload`)
   .run(mint,cp.minute,cp.capturedAt,JSON.stringify(cp))
 },
 outcomeCheckpoints(mint:string){
  return (db.prepare(`SELECT payload FROM outcome_checkpoints WHERE mint=? ORDER BY minute ASC`).all(mint) as any[]).map(x=>JSON.parse(x.payload))
 },
 outcomeRow(mint:string){
  const r=db.prepare(`SELECT payload FROM launch_outcomes WHERE mint=?`).get(mint) as any
  return r?JSON.parse(r.payload):null
 },
 outcomesByLabel(label:string,limit=250){
  return (db.prepare(`SELECT payload FROM launch_outcomes WHERE label=? ORDER BY updated_at DESC LIMIT ?`).all(label,limit) as any[]).map(x=>JSON.parse(x.payload))
 },
 finalizedOutcomes(limit=1000){
  return (db.prepare(`SELECT payload FROM launch_outcomes WHERE finalized=1 ORDER BY updated_at DESC LIMIT ?`).all(limit) as any[]).map(x=>JSON.parse(x.payload))
 },
 outcomeStats(){
  return db.prepare(`SELECT label,COUNT(*) count FROM launch_outcomes GROUP BY label ORDER BY count DESC`).all() as any[]
 },

 trainingRows(limit=3000){
  return db.prepare(`
   SELECT
    p.mint,p.hunter_score,p.trajectory_score,p.momentum_state,p.vector,
    o.label,o.finalized,o.payload outcome_payload,l.payload launch_payload
   FROM pattern_vectors p
   JOIN launch_outcomes o ON o.mint=p.mint
   LEFT JOIN launches l ON l.mint=p.mint
   WHERE o.finalized=1
   ORDER BY o.updated_at DESC
   LIMIT ?
  `).all(limit) as any[]
 },
 recent(limit=250){return (db.prepare(`SELECT payload FROM launches ORDER BY updated_at DESC LIMIT ?`).all(limit) as any[]).map(x=>JSON.parse(x.payload))},

 savePosition(p:Position){
  db.prepare(`INSERT INTO positions(id,mint,status,mode,opened_at,closed_at,entry_sol,realized_pnl_sol,payload)
  VALUES(@id,@mint,@status,@mode,@opened_at,@closed_at,@entry_sol,@realized_pnl_sol,@payload)
  ON CONFLICT(id) DO UPDATE SET status=excluded.status,closed_at=excluded.closed_at,realized_pnl_sol=excluded.realized_pnl_sol,payload=excluded.payload`)
  .run({id:p.id,mint:p.mint,status:p.status,mode:p.mode,opened_at:p.openedAt,closed_at:p.closedAt,entry_sol:p.entrySol,realized_pnl_sol:p.realizedPnlSol,payload:JSON.stringify(p)})
 },
 openPositionByMint(mint:string):Position|null{
  const r=db.prepare(`SELECT payload FROM positions WHERE mint=? AND status='OPEN'`).get(mint) as any
  return r?JSON.parse(r.payload):null
 },
 openPositionsCount(){return (db.prepare(`SELECT COUNT(*) c FROM positions WHERE status='OPEN'`).get() as any).c as number},
 openPositions():Position[]{return (db.prepare(`SELECT payload FROM positions WHERE status='OPEN' ORDER BY opened_at DESC`).all() as any[]).map(x=>JSON.parse(x.payload))},
 recentPositions(limit=200):Position[]{return (db.prepare(`SELECT payload FROM positions ORDER BY opened_at DESC LIMIT ?`).all(limit) as any[]).map(x=>JSON.parse(x.payload))},

 dailyStats(day:string):DailyStats{
  const r=db.prepare(`SELECT * FROM trading_daily_stats WHERE day=?`).get(day) as any
  if(!r)return {day,realizedPnlSol:0,tradesOpened:0,tradesClosed:0,halted:false}
  return {day,realizedPnlSol:Number(r.realized_pnl_sol||0),tradesOpened:Number(r.trades_opened||0),tradesClosed:Number(r.trades_closed||0),halted:!!r.halted}
 },
 bumpDailyStats(args:{day:string;pnlDelta?:number;openedDelta?:number;closedDelta?:number}){
  const {day,pnlDelta=0,openedDelta=0,closedDelta=0}=args
  db.prepare(`INSERT INTO trading_daily_stats(day,realized_pnl_sol,trades_opened,trades_closed,halted)
  VALUES(?,?,?,?,0)
  ON CONFLICT(day) DO UPDATE SET
   realized_pnl_sol=trading_daily_stats.realized_pnl_sol+excluded.realized_pnl_sol,
   trades_opened=trading_daily_stats.trades_opened+excluded.trades_opened,
   trades_closed=trading_daily_stats.trades_closed+excluded.trades_closed`)
  .run(day,pnlDelta,openedDelta,closedDelta)
 },
 setDailyHalted(day:string,halted:boolean){
  db.prepare(`INSERT INTO trading_daily_stats(day,realized_pnl_sol,trades_opened,trades_closed,halted)
  VALUES(?,0,0,0,?)
  ON CONFLICT(day) DO UPDATE SET halted=excluded.halted`)
  .run(day,halted?1:0)
 }
}
