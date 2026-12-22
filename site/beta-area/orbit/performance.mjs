// Keep fractional deadlines across refreshes (e.g. 30 FPS on a 144 Hz panel).
// Drop missed slots after a stall instead of rendering a burst of late frames.
export class FrameLimiter {
  due(now,fps){
    if(!fps||fps!==this.fps||now<this.last){
      this.fps=fps
      this.next=now
    }
    this.last=now
    if(!fps)return true
    if(now+.5<this.next)return false
    const interval=1000/fps
    this.next=now-this.next>=interval?now+interval:this.next+interval
    return true
  }
}

// Feed only consecutive moving frames. Idle redraws are intentionally paced
// at about 20 Hz and must never drag the render resolution down.
export class FrameBudget {
  constructor(){this.reset()}
  reset(){this.scale=1;this.sum=this.count=this.good=this.last=0;this.ms=this.lastMotion=0}
  sample(now,moving,enabled,target){
    const dt=now-this.last
    if(!enabled)this.scale=1
    if(moving)this.lastMotion=now
    else if(now-this.lastMotion>900)this.scale=1
    if(!moving||dt>250||dt<=0){
      this.last=moving?now:0
      this.count=this.sum=this.good=0
      return
    }
    const previous=this.last
    this.last=now
    if(!previous)return
    this.sum+=dt;this.count++
    if(this.sum<900||this.count<6)return
    this.ms=this.sum/this.count
    this.sum=this.count=0
    if(!enabled)return
    const ratio=this.ms*target/1000
    const before=this.scale
    if(ratio>1.14){
      this.good=0
      this.scale=Math.max(.7,this.scale-.075)
    }else if(ratio<1.035){
      if(++this.good>=4){this.scale=Math.min(1,this.scale+.075);this.good=0}
    }else this.good=0
    // Exclude the frame used to recreate the render targets.
    if(before!==this.scale)this.last=0
  }
}
export function uploadMesh(queue,vertex,world){
  const {earth,vertexCount,topologyChanged}=world
  const send=(start,end)=>{
    const bytes=(end-start)*48
    if(bytes>0)queue.writeBuffer(vertex,start*48,earth.memory.buffer,earth.meshPtr()+start*48,bytes)
    return bytes
  }
  if(topologyChanged)return send(0,vertexCount)
  // Refit moves morphed rings and rocks. The last ring and port are fixed.
  return send(0,earth.morphEnd())+send(earth.rockStart(),vertexCount)
}

// A cached depth texture must be sampled in its ORIGINAL light space.
// Keep each renderer's state local, including when a capture changes pose.
export class ShadowCache {
  update(s,p,dirty,ridgeChanged,flight=true){
    const active=p[15]<160
    const key=[s.cacheShadows,s.lon,s.lat,s.vegetation,p[70],s.detailedTrees,s.denseGrass,s.stableTrees,p[16],p[17],p[18],active,p[56]].join('/')
    const age=s.time-this.time
    const changed=this.key!==key||age<0
    let redraw=changed
    if(!changed&&active){
      const o=this.origin
      const moved=Math.hypot(p[20]-o[0],p[21]-o[1],p[22]-o[2])
      const wind=!s.softShadows&&p[15]<70
      if(!s.cacheShadows){
        redraw=dirty||p[23]!==o[3]||(wind&&Math.floor(s.time*12)!==Math.floor(this.time*12))
      }else{
        const reuse=flight&&s.softShadows&&s.stableTrees&&p[23]===47&&o[3]===47
        const urgent=moved>(reuse?.075:.055)*o[3]||Math.abs(p[23]-o[3])>.06*o[3]
        const due=(moved>.001||p[23]!==o[3]||wind)&&age>=(reuse?1/8:1/12)
        redraw=urgent||(due&&(!ridgeChanged||age>=.125))
      }
    }
    if(redraw){
      this.time=s.time;this.key=key;this.origin=p.slice(20,24)
    }else if(active)p.set(this.origin,20)
    return redraw
  }
}

// Bound parallax and clip-edge error separately. The shader uses the saved
// camera, so even small pans need no screen-space texture scrolling.
export class ReflectionCache {
  update(s,p,capture=false){
    const visible=s.agl<235&&s.floor<120
    const key=[visible,s.lon,s.lat,s.sun,s.sunHeight,p[3],p[7],s.cacheWater].join('/')
    const old=this.pose
    const age=s.time-this.time
    let redraw=key!==this.key||age<0
    if(!redraw&&visible){
      const delta=i=>Math.hypot(p[i]-old[i],p[i+1]-old[i+1],p[i+2]-old[i+2])
      const shift=delta(0),turn=Math.max(delta(4),delta(12))
      const interval=s.agl<12?1/30:s.agl<90?1/20:1/12
      redraw=(shift>0||turn>0)&&(capture||!s.cacheWater||shift>Math.max(.09,s.agl*.038)||turn>.035||age>=interval)
    }
    if(redraw){this.pose=p.slice(0,16);this.key=key;this.time=s.time}
    return redraw
  }
}
