import fs from 'node:fs'
import path from 'node:path'

const root=process.cwd()
const required=[
 'package.json','vite.config.ts','src/App.tsx','src/styles.css','server/src/index.ts',
 'server/src/radar.ts','server/src/database.ts','server/src/idlDecoder.ts',
 'server/src/adaptiveScoring.ts','server/src/strategySimulator.ts',
 'config/filters.v9.json','config/idl/raydium_launchpad.snapshot.json','.env.example'
]
let failed=false
for(const rel of required){
 const full=path.join(root,rel)
 if(!fs.existsSync(full) || fs.statSync(full).size===0){console.error(`✗ missing: ${rel}`);failed=true}
 else console.log(`✓ ${rel}`)
}
for(const rel of ['package.json','config/filters.v9.json','config/idl/raydium_launchpad.snapshot.json']){
 try{JSON.parse(fs.readFileSync(path.join(root,rel),'utf8'));console.log(`✓ valid JSON: ${rel}`)}
 catch(e){console.error(`✗ invalid JSON: ${rel}`);failed=true}
}
const idl=JSON.parse(fs.readFileSync(path.join(root,'config/idl/raydium_launchpad.snapshot.json'),'utf8'))
const expected='LanMV9sAd7wArD4vJFi2qDdfnVhFxYSUg6eADduJ3uj'
if(idl.address!==expected){console.error(`✗ LaunchLab ID mismatch: ${idl.address}`);failed=true}else console.log('✓ canonical LaunchLab program ID')
const names=new Set(idl.instructions.map(x=>x.name))
for(const name of ['initialize','buy_exact_in','buy_exact_out','sell_exact_in','sell_exact_out']){
 if(!names.has(name)){console.error(`✗ IDL instruction missing: ${name}`);failed=true}else console.log(`✓ IDL instruction: ${name}`)
}
const pkg=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8'))
if(!pkg.dependencies?.['@raydium-io/raydium-sdk-v2']){console.error('✗ execution layer requires @raydium-io/raydium-sdk-v2');failed=true}else console.log('✓ Raydium SDK present (required by the execution layer)')
for(const rel of ['server/src/execution/riskManager.ts','server/src/execution/tradeExecutor.ts','server/src/execution/wallet.ts','scripts/create-trading-wallet.mjs']){
 if(!fs.existsSync(path.join(root,rel))){console.error(`✗ missing: ${rel}`);failed=true}else console.log(`✓ ${rel}`)
}
if(failed){process.exit(1)}
console.log('\nPreflight passed. Run npm install, npm run build, then npm start.')
