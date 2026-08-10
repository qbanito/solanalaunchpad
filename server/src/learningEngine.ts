import { database } from './database.js'

export type LearningCalibration={
  sampleSize:number
  expansionBaseRatePct:number
  reversalBaseRatePct:number
  fadeBaseRatePct:number
  strongExpansionBaseRatePct:number
  avgLearnedWeight:number
}

export function currentCalibration():LearningCalibration{
  const rows=database.finalizedOutcomes(2000)
  if(!rows.length)return {sampleSize:0,expansionBaseRatePct:0,reversalBaseRatePct:0,fadeBaseRatePct:0,strongExpansionBaseRatePct:0,avgLearnedWeight:0}
  const count=(label:string)=>rows.filter((r:any)=>r.label===label).length
  const pct=(n:number)=>Number((n/rows.length*100).toFixed(1))
  return {
    sampleSize:rows.length,
    expansionBaseRatePct:pct(count('EXPANSION')+count('STRONG_EXPANSION')),
    reversalBaseRatePct:pct(count('REVERSAL')),
    fadeBaseRatePct:pct(count('FADE')),
    strongExpansionBaseRatePct:pct(count('STRONG_EXPANSION')),
    avgLearnedWeight:Number((rows.reduce((a:number,r:any)=>a+Number(r.learnedWeight||0),0)/rows.length).toFixed(1))
  }
}
