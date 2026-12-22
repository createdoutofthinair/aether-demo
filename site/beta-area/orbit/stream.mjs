import {terrainRequest} from './audit-trace.mjs'
import {core} from "./flight-runtime.mjs"
const target=new Float64Array(core.memory.buffer,core.output(),3)
// Trigonometric projection may differ by one ulp between recording and
// replay browsers. One trillionth of a radian spans under two micrometres.
const close=(a,b)=>a===b||Math.abs(a-b)<1e-12
// The two flight budgets have different tree streams at the same pose.
export function flightTreeMode(s){
  if(!s.cruiseLOD)return 0
  return s.flightTrees===false?1:2
}
const sameChart=(a,b)=>a&&close(a.lon,b.lon)&&close(a.lat,b.lat)&&
  (a.smartSpacing!==false)===(b.smartSpacing!==false)&&a.vegetation===b.vegetation&&a.terrainFlags===b.terrainFlags&&flightTreeMode(a)===flightTreeMode(b)
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z,a.agl-b.agl)
export function compatible(a,b){
  return sameChart(a,b)&&!!core.compatiblePose(a.x-b.x,a.z-b.z,a.agl,b.agl)
}
const exact=(a,b)=>a&&a.x===b.x&&a.z===b.z&&a.agl===b.agl
function pose(s){
  const {x,z,lon,lat,agl,floor,vegetation,terrainFlags,time}=s
  return {x,z,lon,lat,agl,floor,vegetation,terrainFlags,time,smartSpacing:s.smartSpacing,cruiseLOD:!!s.cruiseLOD,flightTrees:s.flightTrees}
}

// Estimate travel from actual chart motion, including controller damping.
// Forecast absolute altitude first, then sample the ground under the new eye.
export function forecast(prev,s,latency,elevation){
  if(!s.predictTerrain||!sameChart(prev,s))return
  const lead=core.predict(s.time-prev.time,latency,s.x,s.z,s.agl,s.floor,
    prev.x,prev.z,prev.agl,prev.floor,!!s.terrainContinued)
  if(!lead)return
  // Copy before invoking the sampler, which can re-enter the host.
  const x=target[0],z=target[1],altitude=target[2]
  const floor=Math.max(0,elevation(x,z)),agl=altitude-floor
  if(s.agl<18&&Math.abs(floor-s.floor)>.42)return
  if(!core.validTarget(x-s.x,z-s.z,agl,s.agl))return
  return {next:{...pose(s),x,z,agl,floor},lead}
}

// This is a new topology. Never let a predicted
// detail level change the active grid before the camera reaches it.
export function forecastLOD(prev,s,elevation){
  if(!s.predictTerrain||!sameChart(prev,s)||Math.hypot(s.x,s.z)>=12500)return
  let lead=core.predictLOD(s.time-prev.time,s.x,s.z,s.agl,s.floor,
    prev.x,prev.z,prev.agl,prev.floor)
  if(!lead)return
  let x=target[0],z=target[1],altitude=target[2]
  let floor=Math.max(0,elevation(x,z)),agl=altitude-floor
  const from=core.flightBand(s.agl),to=core.flightBand(agl)
  const valid=()=>Number.isFinite(agl)&&core.flightBand(agl)===to&&Math.abs(floor-s.floor)<=Math.max(.55,s.agl*.045)
  if(to-from!==Math.sign(s.agl-prev.agl)||!valid())return
  if(from===2&&to===1){
    const refined=core.descentLead(s.agl,agl,lead)
    if(!refined)return
    if(lead-refined>.001){
      // Check the refined point independently, including its detail level.
      const k=refined/lead
      x=s.x+k*(x-s.x);z=s.z+k*(z-s.z)
      altitude=s.floor+s.agl+k*(altitude-s.floor-s.agl)
      floor=Math.max(0,elevation(x,z));agl=altitude-floor
      if(!valid())return
      lead=refined
    }
  }
  return {next:{...pose(s),x,z,agl,floor},lead,from,to}
}

// Look across abrupt ground steps that a vertical-rate forecast misses.
// Only prebuild a neighbouring band if the old grid covers the approach.
function groundStep(prev,s,elevation,current){
  if(!s.predictTerrain||!sameChart(prev,s)||Math.hypot(s.x,s.z)>=12500)return
  const lead=core.probeGround(s.time-prev.time,s.x,s.z,s.agl,s.floor,
    prev.x,prev.z,prev.agl,prev.floor)
  if(!lead)return
  const x=target[0],z=target[1],altitude=target[2]
  const floor=Math.max(0,elevation(x,z)),agl=altitude-floor
  if(!(agl>=36.48&&agl<160&&Math.abs(floor-s.floor)>.08*s.agl))return
  const from=core.flightBand(s.agl),to=core.flightBand(agl)
  if(Math.abs(to-from)!==1)return
  const approach={...pose(s),x,z,time:s.time+lead,agl:altitude-s.floor,
    velocity:s.velocity,predictTerrain:s.predictTerrain}
  if(!covers(current,approach)&&!continuation(current,s,approach))return
  return {next:{...pose(s),x,z,agl,floor},lead,from,to,step:true}
}

function continuation(frame,prev,s){
  if(!prev||!s.velocity||!s.predictTerrain||!sameChart(prev,s)||!sameChart(frame.s,s))return false
  const a=frame.s,v=s.velocity
  return !!core.flightContinuation(s.time-prev.time,s.x-prev.x,s.z-prev.z,s.agl-prev.agl+s.floor-prev.floor,
    v[0],v[1],v[2],s.time-a.time,s.x-a.x,s.z-a.z,s.floor-a.floor,a.agl,s.agl)
}

// Grounding and collision continue to use the live WASM elevation query.
// Keep the eye well inside the unchanged inner disc (radius >= 1.68m).
export function nearGround(a,s,credit=0){
  if(!sameChart(a,s)||s.agl>=18||a.agl>=18||s.time<a.time||s.time-a.time>.095+credit)return false
  if(Math.abs(a.floor-s.floor)>.42||Math.abs(a.agl-s.agl)>.5)return false
  const level=h=>Math.max(0,Math.floor(Math.log2(h/4.56)))
  if(level(a.agl)!==level(s.agl))return false
  const reach=s.agl<12?1.4:Math.min(2.2,s.agl*.15)
  return Math.hypot(s.x-a.x,s.z-a.z)<=Math.min(reach,1.15*2**level(s.agl))
}

// An accepted mesh can continue to serve a moving camera while the next
// worker job runs. Never bridge LOD changes, teleports or steep drops.
function covers(frame,s){
  const a=frame.s
  return sameChart(a,s)&&!!core.coversResident(s.x-a.x,s.z-a.z,a.agl,s.agl,
    a.floor-s.floor,s.time-a.time,frame.acceptedAge??0,frame.lead??0)
}

// Skip one speculative job only if the GPU's resident mesh also covers
// the expected arrival of the following job. Use simulation time for
// motion and wall time for the worker duty cycle (replays can differ).
function canDefer(frame,prev,s,dt,latency,elevation){
  if(!(dt>0&&dt<=.04)||!sameChart(prev,s)||!sameChart(frame.s,s))return false
  // One skipped tick plus one tick of scheduling jitter.
  const ahead=2*dt+Math.max(dt,latency)
  if(ahead>.085)return false
  // Keep the low-altitude 95 ms limit. The extra prediction credit in
  // coversResident is for a late reply, never for postponing the next one.
  if(s.agl<18.24&&s.time+ahead-frame.s.time>.095)return false
  const k=ahead/dt,x=s.x+k*(s.x-prev.x),z=s.z+k*(s.z-prev.z)
  if(s.agl>=24000){
    const h=s.agl+k*(s.agl-prev.agl),a=frame.s
    return h>=24000&&a.agl>=24000&&s.time+ahead-a.time<=.067&&
      Math.hypot(x-a.x,z-a.z,h-a.agl)<.05*h
  }
  if(!elevation)return false
  if(Math.hypot(x,z)>=12500)return false
  const floor=Math.max(0,elevation(x,z))
  const h=s.agl+s.floor+k*(s.agl-prev.agl+s.floor-prev.floor)-floor
  const a=frame.s,band=core.flightBand(s.agl)
  if(!Number.isFinite(h)||h<1||core.flightBand(a.agl)!==band||core.flightBand(h)!==band)return false
  if(s.agl<250){
    return covers(frame,s)&&!!core.coversResident(x-a.x,z-a.z,a.agl,h,
      a.floor-floor,s.time+ahead-a.time,frame.acceptedAge??0,frame.lead??0)
  }
  // Stay well within the inner grid on approach. Never carry a forecast
  // through either local/cube boundary or the cruise vegetation switch.
  return h>=250&&core.compatiblePose(x-a.x,z-a.z,a.agl,h)&&
    (s.agl<2900)===(h<2900)&&(s.agl<3200)===(h<3200)&&
    Math.hypot(x-a.x,z-a.z,h-a.agl)<Math.min(96,s.agl*.035)&&
    Math.abs(floor-a.floor)<s.agl*.01&&s.time+ahead-a.time<.095
}

export function arrived(frame,s){
  const b=frame?.s
  if(!sameChart(b,s))return false
  // Cube vertices are stationary in chart space. A short worker lag
  // is safe inside the refinement margin, even across a local LOD band.
  if(b.agl>=24000&&s.agl>=24000&&s.time>=b.time&&s.time-b.time<=.067&&
     distance(b,s)<.105*s.agl)return true
  if(!frame.origin&&nearGround(b,s))return true
  // A vertical descent keeps the inner disc centred. Permit a short
  // worker lag without crossing a ring boundary or advancing the eye.
  if(s.predictTerrain&&s.agl>=4.56&&s.agl<18.24&&
     s.time>=b.time&&b.agl>=s.agl&&s.time-b.time<=.145&&
     b.agl-s.agl<=(s.time-b.time<=.055 ? .09*s.agl : .65)&&
     Math.abs(s.floor-b.floor)<.01&&Math.hypot(s.x-b.x,s.z-b.z)<.01&&
     core.flightBand(b.agl)===core.flightBand(s.agl))return true
  // The biased grid has twice the cell width. A returning worker snapshot
  // may lag the eye, but must still cover the same band and inner disc.
  if(!frame.origin&&s.cruiseLOD&&s.predictTerrain&&s.agl>=4.56&&s.agl<250&&core.flightBand(b.agl)===core.flightBand(s.agl)){
    const age=s.time-b.time
    const reach=2.5*2**core.flightBand(s.agl)
    if(age>=0&&age<=.085&&Math.abs(b.floor-s.floor)<=Math.max(.4,.055*s.agl)&&
       Math.abs(b.agl-s.agl)<=Math.max(.4,.055*s.agl)&&
       Math.hypot(b.x-s.x,b.z-s.z)<=reach)return true
  }
  // Credit at most 50 ms even for longer low-pass forecasts. Only
  // verified resident coverage can bridge a longer worker delay.
  const credit=frame.origin&&s.agl<18?Math.max(0,Math.min(frame.lead??0,.05,s.time-frame.origin.time)):0
  if(frame.origin&&s.agl<18&&!nearGround(b,s,credit))return false
  const a=frame.origin??s
  return !!core.acceptPose(s.x,s.z,s.agl,b.x,b.z,b.agl,
    !!(s.stableTrees||s.cruiseLOD)&&s.vegetation!==0,!!frame.origin,!!s.predictTerrain,
    s.time-a.time-credit,a.x,a.z,a.agl)
}

export function flightStream(create=()=>new Worker(new URL('./flight-worker.mjs',import.meta.url),{type:'module'}),clock=()=>performance.now()){
  let worker,ready=false,busy=false,failed=false,latest,current,spare
  let launch,pinned,anchor,warm,staged,prev,request,latency=0,epoch=0
  // Completed snapshot work per wall-clock second, including discarded
  // predictions. Do not count message delivery latency or reused frames.
  let start,work=0,utilization=null,lastBuild=null,nextBuild=0
  let slow=0,pressureUntil=0,lastDone=0,lastStats,extra,completed=0,hotWindows=0
  // Two reusable slots also cover a discarded prediction followed by a
  // full grid. Pinned launch data must never be detached by postMessage.
  function recycle(frame){
    const b=frame?.buffer
    if(!b?.byteLength||b===pinned?.buffer||b===launch?.buffer||b===spare||b===extra)return
    if(!spare||b.byteLength>spare.byteLength){
      if(spare)extra=spare
      spare=b
    }else if(!extra||b.byteLength>extra.byteLength)extra=b
  }
  function reset(){
    recycle(current);recycle(staged?.data)
    epoch++;staged=warm=prev=current=latest=null;latency=nextBuild=0
  }
  function stop(){
    worker?.terminate()
    worker=request=anchor=launch=pinned=null
    ready=busy=false
    work=0;utilization=lastBuild=null
    reset()
    extra=spare=lastStats=null
    slow=pressureUntil=lastDone=completed=hotWindows=0
  }
  function fail(){
    stop();failed=true
    console.warn('Using synchronous terrain generation')
  }
  return function poll(s,capture,localPose,elevation,resident,gpuRings=false,gpuMorph=false,recenter){
    s.lodPrefetch=s.lodSwap=false
    s.terrainPending=s.terrainContinued=s.terrainCoalesced=s.groundStep=false
    s.terrainReady=false
    s.terrainReuse=s.terrainCacheHit=s.terrainHandoff=false
    s.predictionMs=0
    s.workerBuildMs=s.workerBusyPct=null
    s.workerPressure=false
    s.workerStages=null
    s.workerStatus=failed?'unavailable':!s.streamTerrain?'off':capture?'paused':'starting'
    if(!s.streamTerrain){if(worker)stop();failed=false;return}
    if(capture||failed){if(prev||current||latest||staged||request?.epoch===epoch)reset();return}
    if(!worker){
      try{
        worker=create()
        worker.onerror=worker.onmessageerror=fail
        worker.onmessage=({data})=>{
          if(data?.failed)return fail()
          ready=true;busy=false
          if(!data){start=clock();return}
          if(Number.isFinite(data.ms)){lastBuild=data.ms;work+=data.ms;completed++}
          request.trace?.(data.ms,request.epoch!==epoch,data.workerStart,data.stats)
          if(request.epoch!==epoch){recycle(data);return}
          lastStats=data.stats
          const done=clock()
          // A single cold chart or an isolated long GC is not a sustained
          // slowdown. Release the guard automatically after healthy work.
          if(done-lastDone>1500)slow=0
          slow=data.ms>=60?Math.min(3,slow+1):0
          if(slow===3)pressureUntil=done+2000
          lastDone=done
          // Aim for headroom on one core. No timer or mandatory sleep:
          // urgent changes and uncovered motion always dispatch immediately.
          if(Number.isFinite(data.ms))nextBuild=request.sent+Math.min(50,Math.max(20,data.ms/.68))
          if(request.transition){
            // The worker owns no staged views. A shortened sample upload
            // must refer to the exact GPU revision used for this request.
            if(!data.shared&&!data.partial&&(data.dependsOn==null||data.dependsOn===request.base)&&
                data.buffer?.byteLength<=24*1024*1024)
              staged={data,forecast:request.transition,light:request.light}
            else recycle(data)
            return
          }
          if(request.origin){data.origin=request.origin;data.lead=request.lead}
          // Keep at most one pair of full, immutable snapshots. A shared
          // view or a delta cannot survive the worker's next build.
          if(request.retain&&!data.shared&&!data.partial&&data.dependsOn==null&&
              data.buffer?.byteLength<=24*1024*1024){
            data.light=request.light
            if(request.warm)pinned=data
            else launch=data
          }
          if(request.warm)warm=data
          else latest=data
        }
      }catch{fail()}
    }
    if(!ready)return
    const now=clock()
    if(now-start>=1000){
      utilization=Math.min(100,Math.round(100*work/(now-start)))
      hotWindows=utilization>=90&&completed>=6?hotWindows+1:0
      if(hotWindows>=2)pressureUntil=now+2000
      start=now;work=completed=0
    }
    s.workerStatus='active'
    s.workerBusyPct=utilization
    s.workerBuildMs=lastBuild
    s.workerPressure=now<pressureUntil
    s.workerStages=lastStats
    // A landing site may start beyond the chart radius. Prepare the
    // snapped adjacent chart before the first movement triggers a rebase.
    const matches=(f,q)=>f&&sameChart(f.s,q)&&exact(f.s,q)&&f.s.floor===q.floor&&
      f.sun===s.sun&&f.sunHeight===s.sunHeight&&f.light?.bob===s.bob&&
      f.light?.orbitElevation===s.orbitElevation&&!!f.morph===!!gpuMorph&&!!f.rings===!!gpuRings
    // Keep an on-time forecast through the change to the fast tree grid.
    // The usual revision, position and band checks still run below.
    const treeEntry=latest?.origin&&prev&&!prev.cruiseLOD&&s.cruiseLOD&&
      s.predictTerrain&&prev.predictTerrain&&s.time>=prev.time&&s.time-prev.time<=.1&&
      sameChart(latest.s,s)&&arrived(latest,s)?latest:null
    const handoff=warm&&arrived(warm,s)?warm:null
    const incoming=staged?.forecast??(busy?request?.transition:null)
    // The cube mesh cannot be reused below 12 km. Build the first local
    // mesh on the existing fallback path while its worker copy is in flight.
    // A real angled descent also moves sideways. Require the measured
    // displacement to agree with the flight velocity before bypassing a wait.
    const dt=prev?s.time-prev.time:0
    const forwardStep=prev&&s.velocity?.[1]<0&&dt>0&&dt<.05&&
      Math.hypot(s.x-prev.x-s.velocity[0]*dt,s.z-prev.z-s.velocity[2]*dt)<.01*s.agl&&
      Math.hypot(s.x-prev.x,s.z-prev.z)<.09*s.agl
    const enteringLocal=s.predictTerrain&&sameChart(prev,s)&&prev.agl>=12000&&s.agl<12000&&
      s.agl>11000&&prev.agl-s.agl<1000&&s.time>=prev.time&&s.time-prev.time<.1&&
      (Math.hypot(s.x-prev.x,s.z-prev.z)<1||forwardStep)
    const crossing=incoming?.step&&sameChart(prev,s)&&core.flightBand(s.agl)===incoming.to&&
      Math.abs(s.floor-prev.floor+s.agl-prev.agl)<2&&Math.hypot(s.x-prev.x,s.z-prev.z)<.1*s.agl
    if(prev&&((!compatible(prev,s)&&!crossing)||s.time<prev.time||s.time-prev.time>.24||
       prev.predictTerrain!==s.predictTerrain))reset()
    if(treeEntry)latest=treeEntry
    if(handoff){
      latest={...handoff,s:{...handoff.s,time:s.time},handoff:true};warm=null
      s.terrainHandoff=true
      s.terrainCacheHit=!!handoff.cached
    }
    if(!current&&!latest&&matches(launch,s)){
      latest={...launch,s:pose(s),cached:true}
      s.terrainCacheHit=true
    }
    // A local draw or a reset can invalidate a request while it is in flight.
    const retained=current?.revision===resident?current:null
    const usable=f=>{
      if(f.partial||f.released)return f.revision===resident
      return f.dependsOn==null||f.dependsOn===resident||f.revision===resident
    }
    // A close camera alone does not make two grids interchangeable.
    const appropriate=f=>!recenter||(s.agl>=24000&&f.s.agl>=24000)||core.flightBand(f.s.agl)===core.flightBand(s.agl)
    if(current){
      const valid=usable(current)&&appropriate(current)
      if(!valid||!(arrived(current,s)||(recenter&&covers(current,s)))){
        if(valid&&recenter&&current===retained&&continuation(current,prev,s))s.terrainContinued=true
        else{recycle(current);current=null}
      }
    }
    if(latest){
      const elapsed=handoff||latest.cached?0:s.time-request.time
      if(elapsed>0&&elapsed<=.24)latency=latency ? .75*latency+.25*elapsed : elapsed
      if(usable(latest)&&appropriate(latest)&&arrived(latest,s)&&(!current||distance(latest.s,s)<=distance(current.s,s))){
        recycle(current)
        current=latest;s.terrainContinued=false
        if(current.origin)current.acceptedAge=s.time-current.origin.time
      }else recycle(latest)
      latest=null
    }
    if(staged){
      const {data,forecast:f,light}=staged
      const age=s.time-data.s.time,band=core.flightBand(s.agl)
      const valid=usable(data)&&s.predictTerrain&&sameChart(data.s,s)&&age>=0&&age<=f.lead+.055&&
        light.sun===s.sun&&light.sunHeight===s.sunHeight&&light.orbitElevation===s.orbitElevation
      if(valid&&band===f.to){
        // Rebase to the actual covered interval. The verification below
        // still checks eye displacement, ground and the new detail band.
        data.s.time+=Math.min(f.lead,age)
        if(covers(data,s)&&arrived(data,s)){
          recycle(current);current=data;s.lodSwap=true;s.groundStep=!!f.step
        }else recycle(data)
        staged=null
      }else if(!valid||band!==f.from||!current||
          (!f.step&&prev&&(s.agl-prev.agl)*(f.to-f.from)<-.01)){
        recycle(data);staged=null
      }
    }
    let transition=!busy&&!staged&&current&&recenter&&elevation?
      forecastLOD(prev,s,elevation):null
    if(transition){
      const a=current.s,b=transition.next
      if(!core.coversApproach(s.x,s.z,s.agl,s.floor,s.time,
        b.x,b.z,b.agl,b.floor,transition.lead,a.x,a.z,a.agl,a.floor,a.time,
        current.acceptedAge??0,current.lead??0,
        s.velocity?.[0]??0,s.velocity?.[1]??0,s.velocity?.[2]??0))transition=null
    }
    if(!transition&&!busy&&!staged&&current&&recenter&&elevation)
      transition=groundStep(prev,s,elevation,current)
    const prediction=!transition&&!busy&&s.predictTerrain&&elevation&&(current||!recenter)?
      forecast(prev,s,latency,elevation):null
    const local=exact(localPose,s)&&compatible(localPose,s)
    const target=transition?.next??prediction?.next??pose(s)
    if(prediction&&!s.cruiseLOD&&s.fastFlight!==false&&s.agl>=2900&&target.agl<2900&&
       s.velocity&&Math.hypot(s.velocity[0],s.velocity[2])>145)target.cruiseLOD=true
    const relight=current&&(current.sun!==s.sun||current.sunHeight!==s.sunHeight)
    const settled=local||(!relight&&exact(current?.s,s))
    const outside=!!(recenter&&!prediction&&s.agl<12000&&Math.hypot(s.x,s.z)>12500)
    const prewarm=outside&&settled
    if(prewarm){
      recenter(target)
      if(warm&&(!sameChart(warm.s,target)||!exact(warm.s,target)||warm.sun!==s.sun||warm.sunHeight!==s.sunHeight))warm=null
      if(!warm&&matches(pinned,target)){
        // Keep the worker warm as well. If it has already moved to another
        // chart, prefetch a fresh copy while this one is available.
        warm={...pinned,s:target,cached:true}
      }
    }else warm=null
    // A local draw can replace GPU contents. Never resurrect a released mesh.
    if(local&&current?.shared){recycle(current);current=null}
    // A just-presented chart already covers sub-cell launch motion.
    // Leave the worker free for the first accelerated step.
    const launchCovered=handoff&&current&&!relight&&distance(current.s,s)<.25
    // Slow motion may predict the same two cells repeatedly. Keep the
    // worker free for a new target. Stops still request an exact refit.
    const reuseAhead=prediction&&current&&!relight&&!outside&&s.agl<18&&
      s.time-current.s.time<.05&&covers(current,s)&&covers(current,target)&&
      distance(current.s,target)<(s.agl<9.12?.125:.25)&&
      Math.abs(target.floor-current.s.floor)<.05
    // Avoid a second job for a short covered flight step. Forecasting
    // must still be active, so stops and LOD prefetches dispatch normally.
    const reuseFlight=prediction&&current&&!local&&!relight&&!outside&&
      s.agl>=250&&s.agl<12000&&s.time>=current.s.time&&s.time-current.s.time<.020&&
      core.flightBand(current.s.agl)===core.flightBand(s.agl)&&
      core.flightBand(s.agl)===core.flightBand(target.agl)&&
      distance(current.s,target)<Math.min(12,s.agl*.02)&&
      Math.abs(target.floor-current.s.floor)<s.agl*.005&&
      arrived(current,s)&&arrived(current,{...target,predictTerrain:true,time:s.time+prediction.lead})
    const movingCube=s.agl>=24000&&s.predictTerrain&&prev&&!exact(prev,s)
    const paced=now<nextBuild&&(prediction||movingCube)&&!local&&!relight&&!outside&&
      !busy&&!transition&&!staged&&!s.terrainContinued&&recenter&&current&&
      sameChart(target,s)&&canDefer(current,prev,s,dt,latency,elevation)
    s.terrainCoalesced=!!(reuseAhead||reuseFlight||paced)
    const pending=!s.terrainCoalesced&&!launchCovered&&!busy&&!staged&&(prewarm?(!warm||!sameChart(anchor,target)||!exact(anchor,target)):
      (!local||prediction)&&(relight||!exact(current?.s,target)))
    function dispatch(){
      try{
        if(sameChart(anchor,target)){
          target.lon=anchor.lon;target.lat=anchor.lat
        }
        anchor=target
        const light={sunSize:s.sunSize,sun:s.sun,sunHeight:s.sunHeight,orbitElevation:s.orbitElevation,bob:s.bob}
        request={epoch,light,transition,retain:outside,warm:prewarm,time:s.time,sent:clock(),origin:prediction?pose(s):null,lead:prediction?.lead}
        // A newly accepted mesh is synchronously uploaded before another
        // reply can arrive. Reject the delta if that mesh was superseded.
        const base=gpuMorph==='adaptive'?(current??retained):current
        const reuseRings=gpuMorph==='adaptive'&&base?.morph?.table
        const revision=s.partialTerrain!==false&&(!transition||reuseRings)&&!outside&&!local&&base&&
          (base.revision===resident||gpuMorph==='adaptive')?base.revision:null
        request.base=revision
        request.trace=terrainRequest(s,transition?.lead??prediction?.lead,transition)
        const plan=revision!=null?base.morph:null
        const cached=plan?.table?{...plan,table:true}:null
        worker.postMessage({audit:!!request.trace||!!s.profile,s:target,light,retain:outside||!!transition,gpuRings,gpuMorph,buffer:spare,resident:revision,cached},spare?[spare]:[])
        s.lodPrefetch=!!transition
        busy=true;spare=extra;extra=null
      }catch{fail()}
    }
    if(current?.shared&&!current.released){
      // The worker is idle until the renderer finishes synchronous uploads.
      // No blocking waits, shared writes or extra land instances.
      const held=current
      held.release=()=>{
        if(held!==current||held.released)return
        held.released=true
        held.samples=held.vertices=held.indices=held.rocks=held.release=null
        if(pending)dispatch()
      }
    }else if(pending)dispatch()
    s.terrainPending=!!(!current&&!local&&busy&&s.agl<12000&&!enteringLocal)
    // A deferred draw retries the same pose. Preserve the last presented
    // sample so a late reply does not zero the next velocity estimate.
    if(!s.terrainPending||!recenter||!prev)prev={...pose(s),predictTerrain:s.predictTerrain}
    s.terrainReady=!!(current||local)&&(!prewarm||!!warm)
    if(local)return
    s.terrainReuse=!!current&&current===retained&&!exact(current.s,s)
    if(current?.origin)s.predictionMs=Math.round(current.lead*1000)
    return current
  }
}
