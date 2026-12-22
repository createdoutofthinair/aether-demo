import {core} from './flight-runtime.mjs'
export const distantSlots=48
const scratch=new Int32Array(core.memory.buffer,core.pageTable(),distantSlots*4)
const choice=new Int32Array(core.memory.buffer,core.pageChoice(),12)
export function nextPage(records,s,a=-1,b=-1,mx=0,mz=0,dt=0){
  scratch.set(records)
  const slot=core.pickPage(s.x,s.z,s.agl,a,b,mx,mz,dt)
  if(slot>=0)return {x:choice[0],z:choice[1],level:slot>>4,slot,lon:s.lon,lat:s.lat}
}

// Each private bake arena costs about 34 MiB. Keep a single lane on small
// devices or where the browser does not disclose its memory budget.
export function pageWorkers(info){
  if(!(info?.deviceMemory>=8))return 1
  const threads=info.hardwareConcurrency
  return threads>=16?4:threads>=12?3:threads>=8?2:1
}
// Two 8x8 windows use idle material layers. Keep the sparse 128/32/8 m
// page queue independent so a fast descent never starves the landing.
export function approachPage(s,tiles,lanes,dx,dz){
  let best=Infinity,job
  for(let layer=0;layer<2;layer++){
    const step=layer?56:224,span=128*step
    if(layer?s.agl>50000:s.agl<14500)continue
    const u=s.x/span,v=s.z/span
    const lead=Math.min(1,.65*span/Math.max(1,Math.hypot(dx,dz)))
    const radius=Math.min(3.96,1.35+1.4*s.agl/span)
    for(let z=Math.floor(v)-3;z<=Math.floor(v)+3;z++)
    for(let x=Math.floor(u)-3;x<=Math.floor(u)+3;x++){
      const a=x+.5-u,b=z+.5-v
      if(a*a+b*b>radius*radius)continue
      const slot=layer*64+(x&7)+8*(z&7)
      if(tiles[slot*4+3]===1&&tiles[slot*4]===x&&tiles[slot*4+1]===z)continue
      const score=(a-dx*lead/span)**2+(b-dz*lead/span)**2+(layer&&s.agl>35000?3:0)
      if(score>=best||lanes.some(l=>l.approach===slot))continue
      best=score
      job={slot,x,z,step,lon:s.lon,lat:s.lat}
    }
  }
  return job
}
export function distantCache(device,texture,table,base){
  const records=new Int32Array(distantSlots*4)
  let lastFlags,stats
  // Table entries are four i32s. Coalesce each batch into a single upload.
  function upload(data,start,lo=0,hi=data.length/4-1){
    const count=hi-lo+1
    stats.terrainTableBytes+=count*16
    if(!lo&&count*4===data.length)device.queue.writeBuffer(table,start*16,data)
    else device.queue.writeBuffer(table,(start+lo)*16,data,4*lo,4*count)
  }
  const publish=()=>upload(records,base)
  const lanes=[]
  const tiles=new Int32Array(128*4)
  let approach=false
  const flush=()=>upload(tiles,0)
  let lastX=0,lastZ=0,tracking=false
  let lon,lat,clock=-1,epoch=0,limit=pageWorkers(globalThis.navigator)
  function clear(){
    tracking=false
    epoch++
    records.fill(0)
    tiles.fill(0)
    if(approach)flush()
    publish()
  }
  function stop(){
    for(const lane of lanes)lane.worker.terminate()
    lanes.length=0
    clear()
  }
  function fail(lane){
    const i=lanes.indexOf(lane)
    if(i<0)return
    lanes.splice(i,1)
    lane.worker.terminate()
    limit=lanes.length
    if(!limit)clear()
    console.warn(limit?'Remaining terrain page workers: '+limit:'Distant terrain relief unavailable')
  }
  function start(){
    const lane={ready:false}
    lanes.push(lane)
    try{
      const worker=lane.worker=new Worker(new URL('./distant-worker.mjs',import.meta.url),{type:'module'})
      worker.onerror=worker.onmessageerror=()=>fail(lane)
      worker.onmessage=({data})=>{
        if(data?.failed)return fail(lane)
        lane.ready=true
        lane.reply=data
      }
    }catch{
      lanes.pop()
      limit=lanes.length
    }
  }
  return function update(s){
    stats=s
    s.terrainTableBytes=0
    const flags=(s.terrainFlags??1)&(16383|0x1c0000)
    const elevated=!!(s.distantFlags&&s.agl>=5000&&s.agl<190000)
    if(elevated!==approach){
      approach=elevated
      tiles.fill(0)
      if(elevated)flush()
    }
    if(!s.distantFlags||s.agl>=190000){
      if(lanes.length)stop()
      if(!s.distantFlags)limit=pageWorkers(globalThis.navigator)
      return
    }
    while(lanes.length<limit)start()
    if(!lanes.length)return
    // Invalidate immediately, even when all workers are busy.
    if(lon!==s.lon||lat!==s.lat||s.time<clock||flags!==lastFlags){
      lastFlags=flags
      clear()
      lon=s.lon;lat=s.lat
    }
    const enabled=!!(s.streamTerrain&&s.predictTerrain)
    const dt=enabled&&tracking?s.time-clock:0
    const mx=s.x-lastX,mz=s.z-lastZ
    tracking=enabled
    lastX=s.x;lastZ=s.z
    clock=s.time
    let r0=distantSlots,r1=-1,t0=128,t1=-1
    for(const lane of lanes){
      if(!lane.reply)continue
      const {x,z,level,slot,bytes,step}=lane.reply
      lane.reply=null
      lane.slot=undefined
      lane.approach=undefined
      if(step){
        const span=128*step
        if(!approach||lane.epoch!==epoch||
           Math.max(Math.abs(x+.5-s.x/span),Math.abs(z+.5-s.z/span))>=4)continue
        device.queue.writeTexture({texture,origin:[0,0,slot]},bytes,{bytesPerRow:520},[130,130,1])
        tiles.set([x,z,Math.round(clock*1000),1],slot*4)
        t0=Math.min(t0,slot);t1=Math.max(t1,slot)
        continue
      }
      const span=1024<<(2*level)
      if(lane.epoch!==epoch||s.agl>=span*2||
         Math.max(Math.abs(x+.5-s.x/span),Math.abs(z+.5-s.z/span))>=2)continue
      device.queue.writeTexture({texture,origin:[0,0,base+slot]},bytes,{bytesPerRow:520},[130,130,1])
      records.set([x,z,Math.round(clock*1000),1],slot*4)
      r0=Math.min(r0,slot);r1=Math.max(r1,slot)
    }
    if(t1>=0)s.physical18?upload(tiles,0,t0,t1):flush()
    if(r1>=0)s.physical18?upload(records,base,r0,r1):publish()
    let free=0,low=0,high=0
    for(const lane of lanes){
      if(lane.ready)free++
      else if(lane.slot!==undefined){
        if(lane.slot<32)low|=1<<lane.slot
        else high|=1<<(lane.slot-32)
      }
    }
    // Let in-flight tiles finish. During a persistent mesh stall, leave
    // only one background baker active and preserve the resident cache.
    if(s.workerPressure)free=Math.max(0,1-(lanes.length-free))
    if(!free)return
    scratch.set(records)
    const count=core.planPages(s.x,s.z,s.agl,low,high,mx,mz,dt,free)
    let i=0
    for(const lane of lanes){
      if(i===count)break
      if(!lane.ready)continue
      const x=choice[3*i],z=choice[3*i+1],slot=choice[3*i+2]
      i++
      lane.ready=false
      lane.slot=slot
      lane.epoch=epoch
      lane.worker.postMessage({x,z,slot,level:slot>>4,lon,lat,flags})
    }
    if(!approach||i>=free)return
    // At most two new regional jobs per frame. Never wait for a tile.
    const lead=dt>0&&dt<.25 ? .35/dt : 0
    let budget=Math.min(2,free-i)
    for(const lane of lanes){
      if(!lane.ready)continue
      const job=approachPage(s,tiles,lanes,mx*lead,mz*lead)
      if(!job)break
      lane.ready=false
      lane.approach=job.slot
      lane.epoch=epoch
      lane.worker.postMessage({...job,flags})
      if(!--budget)break
    }
  }
}
