import {grassTiming} from './meadow.mjs'
import {terrainDevice,sampleQueue} from './audit-trace.mjs'
// One outstanding readback. Never wait for GPU results in the frame loop.
export async function flightDevice(adapter){
  const requiredFeatures=['timestamp-query','indirect-first-instance'].filter(f=>adapter.features.has(f))
  if(requiredFeatures.length){
    try{return await adapter.requestDevice({requiredFeatures})}
    catch(error){console.warn('Optional GPU features unavailable',error)}
  }
  return adapter.requestDevice()
}

export function gpuTimes(labels,ticks){
  const times={}
  labels.forEach((name,i)=>{
    const ns=ticks[i*2+1]-ticks[i*2]
    if(ns>=0n)times[name]=(times[name]||0)+Number(ns)/1e6
  })
  return times
}

// The manual studio benchmark waits for each submitted frame already.
// Avoid splitting render passes or sampling indirect commands for this test.
const pendingSamples=new WeakMap()
export function takePassSample(s){
  const done=pendingSamples.get(s)
  pendingSamples.delete(s)
  return done??null
}
// Associate readbacks with the recorder run that submitted them. Keep
// normal render passes intact and never block the animation loop.
const audits=new WeakMap()
export function auditSampler(s,receive){
  if(receive)audits.set(s,receive)
  else audits.delete(s)
}
export function profiler(device){
  terrainDevice(device)
  const available=device.features.has('timestamp-query')
  // Reserve space for the sampled indirect draw counts after the queries.
  const limit=64,timestampBytes=limit*16,commandBytes=32*16
  let querySet,resolve,read,pending=false,next=0,times,error=false
  return function start(s){
    const raw=device.createCommandEncoder()
    const submit=()=>{
      const commands=[raw.finish()]
      if(!audit)return device.queue.submit(commands)
      const start=performance.now()
      device.queue.submit(commands)
      sampleQueue(s,device.queue,performance.now()-start)
    }
    const now=performance.now()
    if(s.profile)s.gpuTimes=available&&!error?times||'Sampling…':'GPU timings unavailable'
    const audit=audits.get(s),matched=s.profile==='matched'||!!audit
    const grassOnly=!s.profile&&!audit&&s.denseGrass&&s.grassAdaptive!==false&&!s.cruiseLOD&&s.agl<22
    if(!available||error||(!s.profile&&!grassOnly)||pending||(!matched&&now<next))return {enc:raw,submit}
    if(!querySet){
      querySet=device.createQuerySet({type:'timestamp',count:limit*2})
      resolve=device.createBuffer({size:timestampBytes,usage:GPUBufferUsage.QUERY_RESOLVE|GPUBufferUsage.COPY_SRC})
      read=device.createBuffer({size:timestampBytes+commandBytes+4,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST})
    }
    const sample=s.profileSample,run=s.profileRun
    let snapshot,truncated=false
    const labels=[]
    let section='Shadows'
    const begin=method=>(desc={})=>{
      if(grassOnly && desc.label!=='Place dense grass' && desc.label!=='Grass' && desc.label!=='Dense blades')return raw[method](desc)
      if(labels.length>=limit){truncated=true;return raw[method](desc)}
      const i=labels.length*2
      labels.push(desc.label||section)
      return raw[method]({...desc,timestampWrites:{querySet,beginningOfPassWriteIndex:i,endOfPassWriteIndex:i+1}})
    }
    const enc=new Proxy(raw,{get(target,key){
      if(key==='beginRenderPass'||key==='beginComputePass')return begin(key)
      const value=target[key]
      return typeof value==='function'?value.bind(target):value
    }})
    return {enc,measuring:!matched&&!grassOnly,grassOnly,section:name=>{section=name},
      vegetation(hiz){
        if(matched||grassOnly)return
        // Freeze command IDs now. The next frame may use a different stand.
        snapshot=hiz.inspect(raw,read,timestampBytes)
      },submit(){
      const count=labels.length*2
      if(!count)return submit()
      raw.resolveQuerySet(querySet,0,count,resolve,0)
      raw.copyBufferToBuffer(resolve,0,read,0,count*8)
      submit()
      pending=true;next=now+(grassOnly?700:200)
      const done=read.mapAsync(GPUMapMode.READ).then(()=>{
        const buffer=read.getMappedRange()
        const result=gpuTimes(labels,new BigUint64Array(buffer,0,count))
        if(matched){
          read.unmap()
          if(audit&&!truncated&&sample!=null&&audits.get(s)===audit)audit(sample,result)
          return truncated?null:result
        }
        if(!truncated)grassTiming(s,result)
        if(grassOnly){read.unmap();return result}
        times=result
        s.gpuCounts=snapshot?.(new Uint32Array(buffer,timestampBytes))??null
        s.gpuSample=sample
        s.gpuRun=run
        read.unmap()
      }).catch(()=>{error=true;return null}).finally(()=>{pending=false})
      if(matched&&!audit)pendingSamples.set(s,done)
    }}
  }
}
