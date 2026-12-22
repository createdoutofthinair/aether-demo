// One recorder owns the terrain renderer. All event times use performance.now()
// relative to the trial start, including warm-up. Never await GPU work here.
let device,active
export function terrainDevice(value){device=value}
const round=n=>Number.isFinite(n)?Math.round(n*100)/100:null

export function terrainRequest(s,lead,transition){
  if(active?.state!==s)return
  const t=active,at=t.now()
  const e={at,sample:s.profileSample,leadMs:round(lead*1000),from:transition?.from,to:transition?.to}
  t.data.terrain.push(e)
  if(s.workerPressure)e.pressure=true
  return (ms,obsolete,workerStart,stats)=>{
    if(active!==t)return
    e.done=t.now()
    e.buildMs=round(ms)
    if(stats){
      e.kind=stats.kind
      for(const key of ['meshMs','packMs','summitMs','lightMs'])e[key]=round(stats[key])
      e.allocatedBytes=stats.allocatedBytes
      e.plantBytes=stats.plantBytes
      e.summitBytes=stats.summitBytes
      e.wasmBytes=stats.wasmBytes
    }
    e.deliveryMs=round(e.done-at)
    e.nonBuildMs=round(e.deliveryMs-ms)
    if(Number.isFinite(workerStart)){
      e.dispatchMs=round(workerStart-t.epoch-at)
      e.returnMs=round(e.nonBuildMs-e.dispatchMs)
    }
    e.obsolete=obsolete
    e.completedAtSample=s.profileSample
    if(e.leadMs!=null)e.overLeadMs=round(e.deliveryMs-e.leadMs)
  }
}

export function sampleQueue(s,queue,submitMs=0){
  const t=active
  if(!t||t.state!==s||s.profileSample==null)return
  const seq=++t.submitted
  const unconfirmed=seq-t.confirmed
  t.data.maxUnconfirmed=Math.max(t.data.maxUnconfirmed,unconfirmed)
  t.data.maxSubmitMs=Math.max(t.data.maxSubmitMs,round(submitMs))
  if(submitMs>2)t.data.slowSubmits.push({at:t.now(),sample:s.profileSample,ms:round(submitMs)})
  if(s.profileSample%6||t.data.queueError||t.pending>=4)return
  const e={at:t.now(),sample:s.profileSample,seq,unconfirmed,submitMs:round(submitMs)}
  t.data.queue.push(e)
  t.pending++
  function fail(){t.data.queueError=true}
  try{
    queue.onSubmittedWorkDone().then(()=>{
      t.pending--
      t.confirmed=Math.max(t.confirmed,seq)
      if(active===t)e.ms=round(t.now()-e.at)
    },fail)
  }catch{fail()}
}

// Restore the precise original descriptor (including inherited methods).
function wrap(target,key,make,cleanup,missing){
  try{
    if(typeof target?.[key]!=='function')throw Error()
    const old=Object.getOwnPropertyDescriptor(target,key)
    Object.defineProperty(target,key,{configurable:true,writable:true,value:make(target[key])})
    cleanup.push(()=>old?Object.defineProperty(target,key,old):delete target[key])
  }catch{missing.push(key)}
}

export function beginTrace(state,origin){
  const start=performance.now(),now=()=>round(performance.now()-start)
  const cleanup=[],missing=[]
  const data={offsetMs:round(start-(origin??start)),maxUnconfirmed:0,maxSubmitMs:0,slowSubmits:[],terrain:[],queue:[],pipelines:[],resources:{},longTasks:[],missing}
  const t=active={state,data,now,epoch:performance.timeOrigin+start,submitted:0,confirmed:0,pending:0}
  function event(){return {at:now(),sample:state.profileSample}}
  for(const kind of ['Buffer','Texture']){
    const counts=data.resources[kind]={created:0,destroyed:0}
    if(kind==='Buffer')counts.createdBytes=0
    wrap(device,'create'+kind,original=>function(desc){
      const resource=original.apply(this,arguments)
      counts.created++
      if(kind==='Buffer')counts.createdBytes+=resource.size
      return resource
    },cleanup,missing)
    wrap(globalThis['GPU'+kind]?.prototype,'destroy',original=>function(){
      const result=original.apply(this,arguments)
      counts.destroyed++
      return result
    },cleanup,missing)
  }
  for(const kind of ['Render','Compute'])for(const suffix of ['','Async']){
    const key='create'+kind+'Pipeline'+suffix
    wrap(device,key,original=>function(desc){
      const e={...event(),key,label:desc?.label||desc?.vertex?.entryPoint||desc?.compute?.entryPoint||''}
      data.pipelines.push(e)
      const done=()=>{e.ms=round(now()-e.at)}
      const fail=()=>{done();e.failed=true}
      try{
        const result=original.apply(this,arguments)
        if(suffix)result.then(done,fail)
        else done()
        return result
      }catch(error){fail();throw error}
    },cleanup,missing)
  }
  try{
    if(!PerformanceObserver.supportedEntryTypes.includes('longtask'))throw Error()
    const collect=entries=>{
      for(const e of entries)if(e.startTime>=start)data.longTasks.push({at:round(e.startTime-start),ms:round(e.duration)})
    }
    const observer=new PerformanceObserver(list=>collect(list.getEntries()))
    observer.observe({type:'longtask'})
    cleanup.push(()=>{collect(observer.takeRecords());observer.disconnect()})
  }catch{missing.push('longtask')}
  return {
    now,
    stop(frames){
      if(active!==t)return
      active=null
      for(const undo of cleanup)undo()
      if(!frames)return
      // Merge overlapping windows. Keep at most one row per replay sample.
      data.columns=['sample','at','frameMs','cpuMs','gpuMs','terrainWaitMs','workerBusyPct','meshMs','uploadBytes','lodSwap','agl']
      data.history=[]
      let end=-1
      frames.forEach((f,i)=>{
        if(f.ms<=25)return
        const last=Math.min(frames.length-1,i+8)
        for(let j=Math.max(end+1,i-8,0);j<=last;j++){
          const a=frames[j]
          data.history.push([a.sample,a.at,round(a.ms),round(a.cpuMs),
            a.gpuMs?round(Object.values(a.gpuMs).reduce((x,y)=>x+y,0)):null,
            round(a.terrainDelayMs),a.workerBusy,round(a.meshMs),a.vertexBytes,!!a.lodSwap,round(a.agl)])
        }
        end=last
      })
      return data
    }
  }
}
