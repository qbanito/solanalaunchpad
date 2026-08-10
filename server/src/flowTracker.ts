import type { FlowMetrics, TradeTick } from './types.js'

type Bucket = { firstSeenAt:number; trades:TradeTick[] }
const buckets = new Map<string, Bucket>()

const empty = (): FlowMetrics => ({
  trades5s:0,trades15s:0,trades60s:0,buys5s:0,buys15s:0,buys60s:0,sells5s:0,sells15s:0,sells60s:0,
  uniqueBuyers60s:0,uniqueSellers60s:0,buySellRatio60s:null,buyPressurePct:0,netSol60s:0,buySol60s:0,sellSol60s:0,
  tradesPerSecond5s:0,tradesPerSecond15s:0,acceleration:0,creatorBuys60s:0,creatorSells60s:0,creatorNetSol60s:0
})

export class FlowTracker {
  add(key:string, trade:TradeTick, creator:string|null) {
    const b = buckets.get(key) ?? { firstSeenAt: Date.now(), trades: [] }
    if (!b.trades.some(t=>t.signature===trade.signature)) b.trades.push(trade)
    const cutoff = Date.now() - 5*60_000
    b.trades = b.trades.filter(t=>t.ts >= cutoff)
    buckets.set(key,b)
    return this.metrics(key, creator)
  }

  firstSeenAt(key:string) { return buckets.get(key)?.firstSeenAt ?? Date.now() }

  trades(key:string) {
    return [...(buckets.get(key)?.trades ?? [])]
  }

  metricsWindow(key:string, creator:string|null, windowMs:number): FlowMetrics {
    const b=buckets.get(key); if(!b) return empty()
    const now=Date.now()
    const inWin=(ms:number)=>b.trades.filter(t=>t.ts>=now-ms && t.side!=='UNKNOWN' && t.txOk)
    const window=inWin(windowMs)
    const buys=window.filter(t=>t.side==='BUY'), sells=window.filter(t=>t.side==='SELL')
    const sumSol=(a:TradeTick[])=>a.reduce((n,t)=>n+(t.solAmount??0),0)
    const buySol=sumSol(buys), sellSol=sumSol(sells)
    const creatorTrades=window.filter(t=>creator && t.wallet===creator)
    const seconds=Math.max(1,windowMs/1000)
    const known=buys.length+sells.length
    return {
      trades5s:window.length,trades15s:window.length,trades60s:window.length,
      buys5s:buys.length,buys15s:buys.length,buys60s:buys.length,
      sells5s:sells.length,sells15s:sells.length,sells60s:sells.length,
      uniqueBuyers60s:new Set(buys.map(t=>t.wallet).filter(Boolean)).size,
      uniqueSellers60s:new Set(sells.map(t=>t.wallet).filter(Boolean)).size,
      buySellRatio60s:sells.length?buys.length/sells.length:(buys.length?buys.length:null),
      buyPressurePct:known?(buys.length/known)*100:0,
      netSol60s:buySol-sellSol,buySol60s:buySol,sellSol60s:sellSol,
      tradesPerSecond5s:window.length/seconds,tradesPerSecond15s:window.length/seconds,
      acceleration:1,
      creatorBuys60s:creatorTrades.filter(t=>t.side==='BUY').length,
      creatorSells60s:creatorTrades.filter(t=>t.side==='SELL').length,
      creatorNetSol60s:sumSol(creatorTrades.filter(t=>t.side==='BUY'))-sumSol(creatorTrades.filter(t=>t.side==='SELL'))
    }
  }

  metrics(key:string, creator:string|null): FlowMetrics {
    const b=buckets.get(key); if(!b) return empty()
    const now=Date.now(), inWin=(ms:number)=>b.trades.filter(t=>t.ts>=now-ms && t.side!=='UNKNOWN' && t.txOk)
    const t5=inWin(5000),t15=inWin(15000),t60=inWin(60000)
    const buys=(a:TradeTick[])=>a.filter(t=>t.side==='BUY'), sells=(a:TradeTick[])=>a.filter(t=>t.side==='SELL')
    const b5=buys(t5),b15=buys(t15),b60=buys(t60),s5=sells(t5),s15=sells(t15),s60=sells(t60)
    const sumSol=(a:TradeTick[])=>a.reduce((n,t)=>n+(t.solAmount??0),0)
    const buySol60s=sumSol(b60), sellSol60s=sumSol(s60)
    const known=b60.length+s60.length
    const creatorTrades=t60.filter(t=>creator && t.wallet===creator)
    const creatorBuy=creatorTrades.filter(t=>t.side==='BUY'), creatorSell=creatorTrades.filter(t=>t.side==='SELL')
    const rate5=t5.length/5, rate15=t15.length/15
    return {
      trades5s:t5.length,trades15s:t15.length,trades60s:t60.length,
      buys5s:b5.length,buys15s:b15.length,buys60s:b60.length,
      sells5s:s5.length,sells15s:s15.length,sells60s:s60.length,
      uniqueBuyers60s:new Set(b60.map(t=>t.wallet).filter(Boolean)).size,
      uniqueSellers60s:new Set(s60.map(t=>t.wallet).filter(Boolean)).size,
      buySellRatio60s:s60.length?b60.length/s60.length:(b60.length?b60.length:null),
      buyPressurePct:known?(b60.length/known)*100:0,
      netSol60s:buySol60s-sellSol60s,buySol60s,sellSol60s,
      tradesPerSecond5s:rate5,tradesPerSecond15s:rate15,
      acceleration:rate15>0?rate5/rate15:rate5>0?3:0,
      creatorBuys60s:creatorBuy.length,creatorSells60s:creatorSell.length,
      creatorNetSol60s:sumSol(creatorBuy)-sumSol(creatorSell)
    }
  }
}
