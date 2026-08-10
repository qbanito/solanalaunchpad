import { Connection, PublicKey } from '@solana/web3.js'
import type { LaunchEvent } from './types.js'
import { extractCandidateMint } from './mintExtractor.js'
import { scoreLaunch } from './scoring.js'
import { IntelligenceService } from './intelligence.js'
import { CurveReader } from './curveReader.js'
import { decodeTrade } from './tradeDecoder.js'
import { FlowTracker } from './flowTracker.js'
import { creatorProfile } from './creatorProfiler.js'
import { LaunchLabIdlDecoder } from './idlDecoder.js'
import { database } from './database.js'
import { MomentumPredictor } from './momentumPredictor.js'
import { analyzeWallets } from './walletIntelligence.js'
import { analyzePattern, buildPatternVector, emptyPatternMemory } from './patternMemory.js'
import { OutcomeTracker } from './outcomeTracker.js'
import { adaptiveScore } from './adaptiveScoring.js'

type Emit=(e:LaunchEvent)=>void
const CANONICAL_LAUNCHLAB='LanMV9sAd7wArD4vJFi2qDdfnVhFxYSUg6eADduJ3uj'

export class LaunchRadar{
 private connection:Connection;private programId:PublicKey;private intelligence:IntelligenceService;private curve:CurveReader;private flow=new FlowTracker();private idl=new LaunchLabIdlDecoder();private predictor=new MomentumPredictor(this.flow);private outcomes=new OutcomeTracker()
 constructor(private emit:Emit){const http=process.env.SOLANA_RPC_HTTP||'https://api.mainnet-beta.solana.com';const ws=process.env.SOLANA_RPC_WS||'wss://api.mainnet-beta.solana.com';this.connection=new Connection(http,{commitment:'processed',wsEndpoint:ws});this.programId=new PublicKey(process.env.RAYDIUM_LAUNCHLAB_PROGRAM_ID||CANONICAL_LAUNCHLAB);this.intelligence=new IntelligenceService(this.connection,this.programId);this.curve=new CurveReader(this.connection)}
 async start(){console.log('[radar:v9] LaunchLab:',this.programId.toBase58());this.connection.onLogs(this.programId,(log,ctx)=>void this.handle(log.signature,ctx.slot,log.logs,log.err===null),'processed')}
 private async handle(signature:string,slot:number,logs:string[],txOk:boolean){
  const started=performance.now();let tx:any=null
  for(const delay of [0,60,140,280,500]){if(delay)await new Promise(r=>setTimeout(r,delay));try{tx=await this.connection.getParsedTransaction(signature,{commitment:'confirmed',maxSupportedTransactionVersion:0});if(tx)break}catch{}}
  const decoded=this.idl.decode(tx);const mint=decoded.accounts.base_token_mint||decoded.accounts.base_mint||extractCandidateMint(tx);const creatorHint=decoded.accounts.creator||database.launchCreator(mint);const inspected=await this.intelligence.inspect(tx,mint,creatorHint);const curve=await this.curve.get(inspected.launchId)
  const exactSide=decoded.side==='BUY'||decoded.side==='SELL'?decoded.side:undefined;const trade=decodeTrade(tx,mint,signature,slot,txOk,exactSide);const key=mint||inspected.launchId||signature
  const flow=this.flow.add(key,trade,inspected.token.creator)
  const firstSeenAt=this.flow.firstSeenAt(key)
  this.predictor.register(key,firstSeenAt,inspected.token.creator)
  this.predictor.captureDue(key,curve)
  const prediction=this.predictor.predict(key,flow)
  const profile=creatorProfile(inspected.token.creator,key,flow)
  const latencyMs=Math.round(performance.now()-started);const activitySignals=logs.filter(x=>/initialize|mint|buy|sell|swap|curve|launch/i.test(x)).length
  const poolAccounts=decoded.exact&&decoded.side!=='OTHER'?decoded.accounts:undefined
  const now=Date.now();const base={id:key,firstSeenAt,detectedAt:now,updatedAt:now,slot,signature,mint,source:'raydium-launchlab' as const,latencyMs,activitySignals,txOk,logs:logs.slice(-16),token:inspected.token,curve,flow,lastTrade:trade,creatorProfile:profile,decodedInstruction:{name:decoded.name,exact:decoded.exact},poolAccounts,prediction,walletIntelligence:{uniqueEarlyBuyers:0,smartWalletsPresent:0,smartWalletSharePct:0,avgSmartScore:0,strongestWalletScore:0,newWalletSharePct:0,coordinationRisk:0,organicScore:50,clusterCount:0,repeatedWallets:[],topWallets:[],clusters:[]},patternMemory:{fingerprint:'',sampleSize:0,similarityConfidence:0,expansionProbabilityPct:0,reversalProbabilityPct:0,neutralProbabilityPct:100,avgNeighborHunterScore:0,avgNeighborTrajectoryScore:0,bestSimilarityPct:0,dominantHistoricalState:null,nearestNeighbors:[]},outcomeLearning:{label:'PENDING' as const,finalized:false,checkpointsCompleted:0,nextCheckpointMinute:1,maxHunterScore:0,maxTrajectoryScore:0,maxCurveProgressPct:null,maxNetSol60s:0,minBuyPressurePct:100,activitySurvivalScore:0,scoreDrawdownPct:0,curveExpansionPct:0,creatorSoldAtAnyPoint:false,checkpoints:[],learnedWeight:0},adaptiveScoring:{enabled:false,trainingSamples:0,modelConfidence:0,adaptiveScore:50,scoreAdjustment:0,modelVersion:'adaptive-v9-cold',strongestPositiveFeatures:[],strongestNegativeFeatures:[],weights:[]}}
  const provisional={...base,...scoreLaunch(base)}
  const walletIntelligence=mint?analyzeWallets({
    mint,creator:inspected.token.creator,firstSeenAt,
    trades:this.flow.trades(key),flow,prediction,launchScore:provisional.score
  }):base.walletIntelligence
  const enriched={...base,walletIntelligence}
  const provisional2={...enriched,...scoreLaunch(enriched)}
  const vector=buildPatternVector({flow,prediction,wallets:walletIntelligence,curve,token:inspected.token,creatorSell:profile.currentLaunchSold})
  const patternMemory=mint?analyzePattern({
    mint,vector,currentHunterScore:provisional2.score,currentTrajectoryScore:prediction.trajectoryScore,currentState:prediction.state
  }):emptyPatternMemory(vector)
  const enriched2={...enriched,patternMemory}
  const provisional3={...enriched2,...scoreLaunch(enriched2)}
  const outcomeLearning=mint?this.outcomes.update(provisional3):base.outcomeLearning
  const enriched3={...enriched2,outcomeLearning}
  const adaptiveScoring=adaptiveScore(enriched3)
  const enriched4={...enriched3,adaptiveScoring}
  const event={...enriched4,...scoreLaunch(enriched4)}
  database.save(event);if(mint)database.saveSnapshots(mint,prediction.snapshots);this.emit(event)
 }
}
