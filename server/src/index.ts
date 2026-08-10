import 'dotenv/config'
process.on('uncaughtException',err=>console.error('[radar:v9] uncaught (RPC/chain error, server stays up):',err))
process.on('unhandledRejection',err=>console.error('[radar:v9] unhandled rejection (RPC/chain error, server stays up):',err))
import express from 'express';import cors from 'cors';import {createServer} from 'node:http';import {WebSocketServer} from 'ws';import crypto from 'node:crypto';import {Connection} from '@solana/web3.js'
import {database} from './database.js';import {currentCalibration} from './learningEngine.js';import {adaptiveModel} from './adaptiveScoring.js';import {DEFAULT_STRATEGIES,simulateDefaults,simulateStrategy} from './strategySimulator.js';import {LaunchRadar} from './radar.js';import {scoreLaunch} from './scoring.js';import {store} from './store.js';import type {LaunchEvent} from './types.js'
import {RiskManager} from './execution/riskManager.js'
const app=express()
if(process.env.BASIC_AUTH_USER && process.env.BASIC_AUTH_PASS){
 app.use((req,res,next)=>{
  const header=req.header('authorization')||''
  const [scheme,encoded]=header.split(' ')
  const [user,pass]=scheme==='Basic'&&encoded?Buffer.from(encoded,'base64').toString('utf8').split(':'):[]
  if(user===process.env.BASIC_AUTH_USER && pass===process.env.BASIC_AUTH_PASS)return next()
  res.set('WWW-Authenticate','Basic realm="phantom-launch-hunter"')
  res.status(401).send('Authentication required')
 })
}
app.use(cors({origin:process.env.WEB_ORIGIN||true}));app.use(express.json());app.use(express.static('dist'));const server=createServer(app);const wss=new WebSocketServer({server,path:'/ws'})
const executionConnection=new Connection(process.env.SOLANA_RPC_HTTP||'https://api.mainnet-beta.solana.com',{commitment:'confirmed'})
const riskManager=new RiskManager(executionConnection)
const broadcast=(e:LaunchEvent)=>{store.upsert(e);const p=JSON.stringify({type:'launch',data:e});for(const c of wss.clients)if(c.readyState===1)c.send(p);riskManager.onLaunchEvent(e).catch(err=>console.error('[execution] onLaunchEvent failed',err))}
function requireAdmin(req:express.Request,res:express.Response,next:express.NextFunction){
 const token=req.header('x-admin-token')
 const expected=process.env.EXECUTION_ADMIN_TOKEN
 if(!expected || token!==expected)return res.status(401).json({error:'unauthorized'})
 next()
}
app.get('/api/health',(_,res)=>res.json({ok:true,version:9,mode:'observe',events:store.all().length}))
app.get('/api/launches',(_,res)=>res.json(store.all()));app.get('/api/launches/priority',(_,res)=>res.json(store.all().filter(x=>x.signal==='PRIORITY')));app.get('/api/launches/:mint',(req,res)=>res.json(store.byMint(req.params.mint)))
app.get('/api/launches/:mint/trajectory',(req,res)=>res.json(database.snapshots(req.params.mint)))
app.get('/api/momentum/exploding',(_,res)=>res.json(store.all().filter(x=>x.prediction?.state==='EXPLODING')))
app.get('/api/momentum/accelerating',(_,res)=>res.json(store.all().filter(x=>x.prediction?.state==='ACCELERATING')))
app.get('/api/wallets/smart',(_,res)=>res.json(database.topWallets(100)))
app.get('/api/launches/wallet-quality/high',(_,res)=>res.json(store.all().filter(x=>(x.walletIntelligence?.avgSmartScore||0)>=65 && (x.walletIntelligence?.coordinationRisk||0)<40)))
app.get('/api/patterns/high-expansion',(_,res)=>res.json(store.all().filter(x=>(x.patternMemory?.sampleSize||0)>=5 && (x.patternMemory?.expansionProbabilityPct||0)>=65)))
app.get('/api/patterns/high-reversal',(_,res)=>res.json(store.all().filter(x=>(x.patternMemory?.sampleSize||0)>=5 && (x.patternMemory?.reversalProbabilityPct||0)>=65)))
app.get('/api/outcomes/strong-expansion',(_,res)=>res.json(database.outcomesByLabel('STRONG_EXPANSION')))
app.get('/api/outcomes/expansion',(_,res)=>res.json(database.outcomesByLabel('EXPANSION')))
app.get('/api/outcomes/fade',(_,res)=>res.json(database.outcomesByLabel('FADE')))
app.get('/api/outcomes/reversal',(_,res)=>res.json(database.outcomesByLabel('REVERSAL')))
app.get('/api/outcomes/stats',(_,res)=>res.json({labels:database.outcomeStats(),calibration:currentCalibration()}))
app.get('/api/adaptive/model',(_,res)=>res.json(adaptiveModel()))
app.get('/api/strategies',(_,res)=>res.json({definitions:DEFAULT_STRATEGIES,simulations:simulateDefaults()}))
app.post('/api/strategies/simulate',(req,res)=>{
 const candidate=req.body
 if(!candidate?.id || !candidate?.name || !candidate?.rules)return res.status(400).json({error:'strategy requires id, name and rules'})
 return res.json(simulateStrategy({id:String(candidate.id),name:String(candidate.name),description:String(candidate.description||''),rules:candidate.rules}))
})
app.get('/api/launches/:mint/outcome',(req,res)=>res.json({outcome:database.outcomeRow(req.params.mint),checkpoints:database.outcomeCheckpoints(req.params.mint)}))
app.get('/api/snapshot.json',(_,res)=>res.type('json').send(JSON.stringify({generatedAt:new Date().toISOString(),version:9,launches:store.all()},null,2)))
app.get('/api/execution/status',async(_,res)=>{try{res.json(await riskManager.getStatus())}catch(e){res.status(500).json({error:String(e)})}})
app.get('/api/execution/positions',(_,res)=>res.json({open:database.openPositions(),recent:database.recentPositions(100)}))
app.post('/api/execution/kill-switch',requireAdmin,(_,res)=>{riskManager.killSwitch();res.json({ok:true})})
app.post('/api/execution/mode',requireAdmin,(req,res)=>{
 const {enabled,mode}=req.body||{}
 if(typeof enabled==='boolean')riskManager.setEnabled(enabled)
 if(mode==='PAPER'||mode==='LIVE')riskManager.setMode(mode)
 res.json({ok:true})
})
app.post('/api/dev/mock-launch',requireAdmin,(_,res)=>{const now=Date.now(),signature=crypto.randomBytes(32).toString('hex'),mint=crypto.randomBytes(22).toString('hex');const flow={trades5s:9,trades15s:18,trades60s:26,buys5s:8,buys15s:16,buys60s:23,sells5s:1,sells15s:2,sells60s:3,uniqueBuyers60s:19,uniqueSellers60s:3,buySellRatio60s:7.67,buyPressurePct:88.5,netSol60s:7.2,buySol60s:8.4,sellSol60s:1.2,tradesPerSecond5s:1.8,tradesPerSecond15s:1.2,acceleration:1.5,creatorBuys60s:0,creatorSells60s:0,creatorNetSol60s:0};const base={id:mint,firstSeenAt:now-8000,detectedAt:now,updatedAt:now,slot:350000000,signature,mint,source:'mock' as const,latencyMs:130,activitySignals:7,txOk:true,logs:['Buy','Curve'],token:{creator:crypto.randomBytes(18).toString('hex'),creatorSol:3.8,supply:1e9,decimals:6,mintAuthority:null,freezeAuthority:null,top1Pct:7.2,top5Pct:24.5,recentTx60s:26,uniqueSigners60s:22},curve:{launchId:crypto.randomBytes(18).toString('hex'),status:'ACTIVE' as const,baseSold:'250000000',baseSupplyMax:'800000000',quoteReserveReal:'18000000000',quoteReserveTarget:'85000000000',progressPct:21.2,numBuys:31,cpmmPoolState:null},flow,lastTrade:{signature,ts:now,slot:350000000,wallet:crypto.randomBytes(16).toString('hex'),side:'BUY' as const,tokenAmount:1250000,solAmount:.42,txOk:true},creatorProfile:{wallet:null,launchesObserved:1,launchesWithCreatorSell:0,currentLaunchSold:false,sellRatePct:0,bestHistoricalScore:0},decodedInstruction:{name:'buy_exact_in',exact:true},prediction:{state:'EXPLODING' as const,trajectoryScore:91,confidence:84,ageSeconds:8,latestSnapshotSecond:5,buyerAcceleration:1.9,capitalAcceleration:2.1,tradeAcceleration:1.7,avgBuySol:.37,buyPressureTrend:8.2,netSolTrend:3.4,exhaustionRisk:8,reversalRisk:4,reasons:['broad buyer growth','very high buy pressure','strong net SOL inflow','trade velocity accelerating'],snapshots:[
{atSecond:1 as const,capturedAt:now-7000,trades:2,buys:2,sells:0,uniqueBuyers:2,uniqueSellers:0,buyPressurePct:100,netSol:.5,buySol:.5,sellSol:0,avgBuySol:.25,tradesPerSecond:2,acceleration:1,curveProgressPct:2},
{atSecond:3 as const,capturedAt:now-5000,trades:7,buys:7,sells:0,uniqueBuyers:6,uniqueSellers:0,buyPressurePct:100,netSol:2.1,buySol:2.1,sellSol:0,avgBuySol:.3,tradesPerSecond:2.33,acceleration:1.2,curveProgressPct:7},
{atSecond:5 as const,capturedAt:now-3000,trades:14,buys:13,sells:1,uniqueBuyers:11,uniqueSellers:1,buyPressurePct:92.8,netSol:4.8,buySol:5.1,sellSol:.3,avgBuySol:.39,tradesPerSecond:2.8,acceleration:1.6,curveProgressPct:13}
]},walletIntelligence:{uniqueEarlyBuyers:11,smartWalletsPresent:4,smartWalletSharePct:36.4,avgSmartScore:71.2,strongestWalletScore:88,newWalletSharePct:18.2,coordinationRisk:14,organicScore:86,clusterCount:1,repeatedWallets:['smartA','smartB'],topWallets:[
{wallet:'smartA',firstSeenAt:now-864000000,launchesSeen:22,earlyEntries:16,highMomentumEntries:12,creatorAssociations:0,avgEntrySecond:4.2,bestLaunchScore:94,hitRatePct:54.5,ageClass:'ESTABLISHED' as const,smartScore:88},
{wallet:'smartB',firstSeenAt:now-432000000,launchesSeen:11,earlyEntries:9,highMomentumEntries:6,creatorAssociations:0,avgEntrySecond:6.1,bestLaunchScore:89,hitRatePct:54.5,ageClass:'ESTABLISHED' as const,smartScore:79}
],clusters:[{clusterId:'demo123',wallets:['smartA','smartB'],size:2,overlapScore:20,coordinationRisk:14,repeatedTogether:2}]},patternMemory:{fingerprint:'demo7f1a',sampleSize:18,similarityConfidence:86,expansionProbabilityPct:78.4,reversalProbabilityPct:9.6,neutralProbabilityPct:12,avgNeighborHunterScore:84.2,avgNeighborTrajectoryScore:81.7,bestSimilarityPct:93.1,dominantHistoricalState:'EXPLODING',nearestNeighbors:[
{mint:'histA',similarityPct:93.1,historicalHunterScore:91,historicalTrajectoryScore:88,historicalState:'EXPLODING',outcome:'EXPANDED' as const},
{mint:'histB',similarityPct:89.7,historicalHunterScore:86,historicalTrajectoryScore:82,historicalState:'ACCELERATING',outcome:'EXPANDED' as const}
]},outcomeLearning:{label:'EXPANSION' as const,finalized:false,checkpointsCompleted:1,nextCheckpointMinute:5,maxHunterScore:92,maxTrajectoryScore:91,maxCurveProgressPct:18,maxNetSol60s:5.4,minBuyPressurePct:82,activitySurvivalScore:88,scoreDrawdownPct:3.3,curveExpansionPct:0,creatorSoldAtAnyPoint:false,learnedWeight:40,checkpoints:[
{minute:1 as const,capturedAt:now,hunterScore:90,trajectoryScore:91,momentumState:'EXPLODING',curveProgressPct:18,netSol60s:5.4,buyPressurePct:92,uniqueBuyers60s:14,trades60s:17,creatorSold:false,organicScore:86,coordinationRisk:14}
]},adaptiveScoring:{enabled:true,trainingSamples:240,modelConfidence:86,adaptiveScore:83,scoreAdjustment:7,modelVersion:'adaptive-v9-demo',strongestPositiveFeatures:['trajectoryScore','organicScore','buyPressurePct'],strongestNegativeFeatures:['reversalRisk','coordinationRisk'],weights:[]}};const e={...base,...scoreLaunch(base)};broadcast(e);res.json(e)})
wss.on('connection',ws=>ws.send(JSON.stringify({type:'snapshot',data:store.all().length?store.all():database.recent()})));new LaunchRadar(broadcast).start().catch(e=>console.error('[radar:v9]',e));const port=Number(process.env.PORT||8787);server.listen(port,'0.0.0.0',()=>console.log(`[server:v9] http://localhost:${port}`))
