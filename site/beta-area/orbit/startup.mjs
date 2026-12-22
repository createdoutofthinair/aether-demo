// Page-relative milestones and independent task durations. Several jobs
// overlap, so the sum of their durations is not wall-clock startup time.
const stages={},milestones={}
let current='Starting WebGPU'
const round=n=>Math.round(n*10)/10
export function milestone(key){
  milestones[key]??=round(performance.now())
}
export function stage(name){current=name}
export function progress(){return current}
export function startupReport(){return {pageMs:{...milestones},durationsMs:{...stages},...diagnostics}}
export const diagnostics={}
export async function timed(key,task){
  const start=performance.now()
  try{return await task()}
  finally{stages[key]??=round(performance.now()-start)}
}
export function measured(key,task){
  const start=performance.now()
  try{return task()}
  finally{stages[key]??=round(performance.now()-start)}
}
