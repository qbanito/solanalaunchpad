import type { LaunchEvent } from './types.js'
const events=new Map<string,LaunchEvent>(); const MAX=500
const key=(e:LaunchEvent)=>e.mint||e.curve.launchId||e.id
export const store={
 upsert(event:LaunchEvent){events.set(key(event),event);if(events.size>MAX){const oldest=[...events.entries()].sort((a,b)=>a[1].updatedAt-b[1].updatedAt)[0];if(oldest)events.delete(oldest[0])}},
 all(){return [...events.values()].sort((a,b)=>b.updatedAt-a.updatedAt)},
 byMint(mint:string){return [...events.values()].find(x=>x.mint===mint)||null}
}
