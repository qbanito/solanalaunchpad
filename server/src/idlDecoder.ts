import fs from 'node:fs'
import path from 'node:path'
import type { ParsedTransactionWithMeta, PartiallyDecodedInstruction } from '@solana/web3.js'

type IdlIx={name:string;discriminator:number[];accounts?:{name:string}[]}
type Idl={address:string;metadata?:Record<string,unknown>;instructions:IdlIx[]}
export type DecodedLaunchIx={name:string|null;side:'BUY'|'SELL'|'CREATE'|'OTHER';accounts:Record<string,string>;exact:boolean}

const alphabet='123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
function b58(s:string){
  let n=0n
  for(const c of s){const i=alphabet.indexOf(c);if(i<0)return new Uint8Array();n=n*58n+BigInt(i)}
  const bytes:number[]=[]
  while(n>0n){bytes.push(Number(n%256n));n/=256n}
  for(const c of s){if(c==='1')bytes.push(0);else break}
  return Uint8Array.from(bytes.reverse())
}
function key(d:number[]){return Buffer.from(d).toString('hex')}

export class LaunchLabIdlDecoder{
  private idl:Idl
  private map=new Map<string,IdlIx>()
  constructor(){
    const file=process.env.LAUNCHLAB_IDL_PATH || path.resolve('config/idl/raydium_launchpad.snapshot.json')
    this.idl=JSON.parse(fs.readFileSync(file,'utf8'))
    for(const ix of this.idl.instructions)this.map.set(key(ix.discriminator),ix)
  }
  get programId(){return this.idl.address}
  decode(tx:ParsedTransactionWithMeta|null):DecodedLaunchIx{
    if(!tx)return {name:null,side:'OTHER',accounts:{},exact:false}
    for(const raw of tx.transaction.message.instructions){
      if(!('programId' in raw) || raw.programId.toBase58()!==this.idl.address || !('data' in raw)) continue
      const p=raw as PartiallyDecodedInstruction
      const bytes=b58(p.data)
      const ix=this.map.get(Buffer.from(bytes.slice(0,8)).toString('hex'))
      if(!ix)continue
      const accounts:Record<string,string>={}
      ;(ix.accounts||[]).forEach((a,i)=>{if(p.accounts[i])accounts[a.name]=p.accounts[i].toBase58()})
      const side=ix.name.startsWith('buy_')?'BUY':ix.name.startsWith('sell_')?'SELL':ix.name==='initialize'?'CREATE':'OTHER'
      return {name:ix.name,side,accounts,exact:true}
    }
    return {name:null,side:'OTHER',accounts:{},exact:false}
  }
}
