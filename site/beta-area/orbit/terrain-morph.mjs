// The last regular ring stays in the WASM tail, along with adaptive
// triangles and scenery. Its central samples are the final parent targets.
export const ringBytes=97*97*48
export function morphPlan(s,rings,base){
  if(!rings||rings.count<2)return null
  return {base,count:rings.count-1,x:rings.x,z:rings.z,step:.0625*2**base,
    relief:(s.terrainFlags??1)&1}
}

// Regular samples are packed independently of the adaptive output.
// The offset table maps each grid to its destination in the draw buffer.
export function adaptivePlan(s,[base,last,n],earth){
  if(n!==48||s.agl>=12000||!earth.ringStart||last<=base)return null
  const step=.0625*2**base,count=last-base
  const plan=morphPlan(s,{count:count+1,x:Math.floor(Math.fround(s.x)/step),
    z:Math.floor(Math.fround(s.z)/step)},base)
  const splits=earth.ridgeCount()
  const table=new Uint32Array(20+4*splits)
  let cursor=20
  for(let i=0;i<=count;i++){
    const start=table[i]=earth.ringStart(base+i)
    if(i===count)break
    const end=earth.ringStart(base+i+1),first=start+9409
    if(first>=end)continue
    const data=new Uint32Array(earth.memory.buffer,earth.splitData(base+i),2*(end-first))
    for(let k=first,j=0;k<end;k++){
      table[cursor++]=data[j++];table[cursor++]=data[j++]
      table[cursor++]=k;table[cursor++]=i
    }
  }
  return {...plan,table,outputBytes:table[count]*48,lon:s.lon,lat:s.lat,flags:s.terrainFlags}
}
// Only the terminal grid bypasses morphing. Its byte range must
// remain fixed even when adaptive splits change in finer rings.
export function sameTerminalRing(a,b){
  if(!a?.table||!b?.table||a.lon!==b.lon||a.lat!==b.lat||a.flags!==b.flags||
     a.outputBytes!==b.outputBytes||a.base+a.count!==b.base+b.count)return false
  return (a.x>>(a.count+1))===(b.x>>(b.count+1))&&
         (a.z>>(a.count+1))===(b.z>>(b.count+1))
}
export function changedSamples(a,b){
  if(!a?.table||!b.table||a.lon!==b.lon||a.lat!==b.lat||a.flags!==b.flags||
     a.base==null||b.base==null||b.base+b.count>a.base+a.count)return b.count*ringBytes
  // Fine samples live at absolute levels. A level change keeps the
  // common suffix wherever both even-snapped origins still coincide.
  let i=Math.max(0,a.base-b.base)
  for(;i<b.count;i++){
    const j=i+b.base-a.base
    if((a.x>>(j+1))===(b.x>>(i+1))&&(a.z>>(j+1))===(b.z>>(i+1)))break
  }
  return i*ringBytes
}

// The regular samples use a filter as wide as their ring. That is useful
// for shading but gives the same summit several different heights. Sample
// the contact field once at each shared knot, on the mesh producer. Keep
// the filtered source untouched for lighting, coasts and the cube handoff.
const caches=new WeakMap()
const side=97, area=side*side, firstBand=8, lastBand=13
const locked=flags=>(flags&0x2c001)===0x2c001
// Do not retire the 16 m grid while crossing the high passes. The finer
// rings finish retiring at 1167.36 m. Return to the normal schedule before
// the cube overlap. Use exactly the same clearance for CPU selection and
// GPU retirement. No change to physical altitude, shadows or collision.
export function gridClearance(s){
  const h=s.agl
  if(!locked(s.terrainFlags)||h<=1200||h>=11200)return h
  const t=Math.max(0,(h-4000)/7200)
  return h-Math.min(h-1200,2200)*(1-t*t*(3-2*t))
}
export function summitBytes(plan,bytes){
  if(!bytes||!locked(plan?.flags))return 0
  const start=Math.max(plan.base,firstBand)
  const end=Math.min(plan.base+bytes/ringBytes,lastBand+1)
  return Math.max(0,end-start)*area*4
}
export function summitSamples(earth,plan,bytes,buffer,offset=0){
  const size=summitBytes(plan,bytes)
  if(!size)return null
  const start=Math.max(plan.base,firstBand),end=start+size/(area*4)
  let cache=caches.get(earth)
  if(!cache||plan.lon!==cache.lon||plan.lat!==cache.lat||plan.flags!==cache.flags){
    cache={lon:plan.lon,lat:plan.lat,flags:plan.flags,bands:[]}
    caches.set(earth,cache)
  }
  // The outgoing buffer is transferred to the renderer. Retain separate
  // storage in the worker so the next overlap never reads detached data.
  const out=buffer?new Float32Array(buffer,offset,size/4):new Float32Array(size/4)
  for(let l=start;l<end;l++){
    const shift=l-plan.base,step=1<<(l-4)
    const x=((plan.x>>shift)&~1)-48,z=((plan.z>>shift)&~1)-48
    const old=cache.bands[l]
    const dest=(l-start)*area
    if(old&&old.x===x&&old.z===z){out.set(old.data,dest);continue}
    const data=out.subarray(dest,dest+area)
    const raw=new Float32Array(earth.memory.buffer,earth.fineTerrainPtr()+shift*ringBytes,area*12)
    const finer=cache.bands[l-1]
    for(let j=0;j<side;j++){
      const v=z+j,prev=old?v-old.z:-1,row=j*side
      const overlap=prev>=0&&prev<side
      const left=overlap?Math.max(0,old.x-x):0,right=overlap?Math.min(side,old.x-x+side):0
      if(right>left){
        const src=prev*side+left+x-old.x
        // Avoid allocating a short-lived typed view for every row.
        for(let i=left;i<right;i++)data[row+i]=old.data[src+i-left]
      }
      for(let i=0;i<side;i++){
        if(i===left&&right>left){i=right-1;continue}
        const k=row+i,u=x+i
        // Recycled packet storage can still contain an older mountain.
        if(raw[k*12+3]<=160){data[k]=0;continue}
        const fx=finer?2*u-finer.x:-1,fz=finer?2*v-finer.z:-1
        const shared=fx>=0&&fx<side&&fz>=0&&fz<side?finer.data[fz*side+fx]:0
        data[k]=shared||Math.max(0,earth.elevation(u*step,v*step))
      }
    }
    // Publish only after all overlapping reads from the old band finish.
    const band=old??{data:new Float32Array(area)}
    band.x=x;band.z=z;band.data.set(data)
    cache.bands[l]=band
  }
  return out
}

export const morphCode=`
struct Vertex {p:vec4f,n:vec4f,c:vec4f}
struct Frame {eye:vec4f,origin:vec2i,count:u32,relief:u32,first:u32,anchorLo:u32,anchorHi:u32,weight:f32,ridge:array<vec4f,3>,spine:vec4f}
@group(0) @binding(0) var<uniform> frame:Frame;
@group(0) @binding(1) var<storage,read> fine:array<Vertex>;
@group(0) @binding(2) var<storage,read_write> mesh:array<Vertex>;

@group(0) @binding(3) var<storage,read> offsets:array<u32>;
fn between(a:Vertex,b:Vertex,t:f32)->Vertex{
  if(t<=0.){return a;}
  if(t>=1.){return b;}
  return Vertex(a.p+(b.p-a.p)*t,a.n+(b.n-a.n)*t,a.c+(b.c-a.c)*t);
}
@group(0) @binding(4) var<storage,read> summit:array<f32>;
fn parent(i:u32)->Vertex{
  if(i>=frame.count*9409u){return mesh[offsets[frame.count]+i-frame.count*9409u];}
  let k=(frame.first&1073741823u)+i;
  var v=fine[k];
  if(frame.spine.x>0. && k>=8u*9409u && k<14u*9409u && v.p.w>160.){
    let h=summit[k-8u*9409u];
    let w=frame.spine.x*smoothstep(160.,480.,min(h,v.p.w));
    // Preserve the radial ray. Correct position as well as the elevation
    // attribute used by snow, rock, shadows and the following LOD.
    let delta=(h-v.p.w)*w;
    let radial=v.p.xyz+vec3f(0.,1650000.,0.);
    v.p+=vec4f(radial*(delta/(1650000.+v.p.w)),delta);
  }
  return v;
}
// Sample the same world triangle from every finer ring. The reference
// spacing follows flight altitude, never the camera's horizontal location.
fn anchorAt(v:Vertex,ij:vec2i,level:u32,step:f32,power:u32)->Vertex{
  if(step>=f32(1u<<power)){return v;}
  let shift=u32(i32(power)-i32(round(log2(step))));
  let lattice=level+shift;
  if(lattice>=frame.count){return v;}
  let cell=ij>>vec2u(shift);
  let frac=vec2f(ij-(cell<<vec2u(shift)))*(1./f32(1u<<shift));
  let origin=((frame.origin>>vec2u(lattice))&vec2i(-2))-48;
  let xy=cell-origin;
  let q=lattice*9409u+u32(xy.y*97+xy.x);
  let upper=frac.x+frac.y>1.;
  let weights=select(frac,1.-frac.yx,upper);
  let a=parent(q+select(0u,98u,upper));
  let b=parent(q+1u);
  let c=parent(q+97u);
  let p=a.p+(b.p-a.p)*weights.x+(c.p-a.p)*weights.y;
  let n=a.n+(b.n-a.n)*weights.x+(c.n-a.n)*weights.y;
  let soil=a.c+(b.c-a.c)*weights.x+(c.c-a.c)*weights.y;
  return between(v,Vertex(p,n,soil),smoothstep(160.,380.,min(v.p.w,p.w)));
}
// Quadratic ends join a constant-slope middle without a velocity kink.
// Smaller caps leave a longer linear section for large vertical errors.
fn terrainRamp(f:f32,cap:f32)->f32{
  let edge=min(f,1.-f);
  let tail=max(cap-edge,0.);
  let ramp=(edge-.5*cap+.5*tail*tail/cap)/(1.-cap);
  return select(ramp,1.-ramp,f>.5);
}
fn pin(v:Vertex,ij:vec2i,level:u32,step:f32)->Vertex{
  if(frame.spine.x>0.){
    // Share one triangle plane across sub-16 m rings. Only nearby detail
    // depends on distance to this vertex. A valley under the camera cannot
    // change a distant summit. Preserve precision at the contact surface.
    if(step>=16. || v.p.w<=160.){return v;}
    // A circular footprint avoids the axis switch at the corners of a
    // square. Stretch it vertically so climbing past a cliff cannot wipe
    // out its relief in just a few frames. Keep full detail within 60 m
    // horizontally and finish anchoring by 220 m across or 400 m above.
    let offset=vec2f(ij)*step-frame.eye.xy;
    let h=.55*(frame.spine.y-v.p.w);
    let r2=dot(offset,offset)+h*h;
    if(r2<=60.*60.){return v;}
    let fade=terrainRamp(min(1.,(sqrt(r2)-60.)/160.),.1);
    return between(v,anchorAt(v,ij,level,step,4u),fade);
  }
  if((frame.first&1073741824u)==0u || step>=select(128.,256.,frame.anchorLo!=0u) || v.p.w<160. || frame.eye.z<28.){return v;}
  // Smooth altitude handoffs. Do not shift the error into near rings or
  // move the walkable surface. At cruise the common plane spans all rings
  // finer than 128 m. Keep original shading normals and biome channels.
  let agl=frame.eye.z;
  var lower=select(3u,5u,agl>=380.);
  var upper=lower+2u;
  var blend=select(smoothstep(170.,380.,agl),smoothstep(420.,810.,agl),agl>=380.);
  if(frame.anchorLo!=0u){
    lower=frame.anchorLo;
    upper=frame.anchorHi;
    blend=frame.weight;
  }
  var p=v.p;
  if(blend<1.){p=anchorAt(v,ij,level,step,lower).p;}
  if(blend>0.){p=mix(p,anchorAt(v,ij,level,step,upper).p,blend);}
  var result=v;
  result.p=mix(v.p,p,smoothstep(28.,100.,agl));
  return result;
}
// Allow steep vertices to use more of the overlap, beginning in the
// finer ring. The outer two rows must be completely coincident and the
// transition must never reach into the next finer ring's hole.
fn summitFade(cells:f32,step:f32,error:f32)->f32{
  // Aim for at most 1 m of relief change per 11.3 m of travel before
  // easing. Bound the width by the available cells, leaving a margin at
  // both joins. Ordinary slopes keep a narrower transition.
  let start=clamp(45.95-11.3*error/step,13.7,select(25.1,18.,step==16.));
  return terrainRamp(clamp((cells-start)/(45.95-start),0.,1.),.04);
}
// Apply the same offset to the endpoints on both sides of the seam.
// The child midpoint must remain exactly on its parent's edge.
fn summitOffset(v:Vertex,ij:vec2i,level:u32,step:f32)->vec4f{
  if(v.p.w<=160.){return vec4f(0.);}
  let d=abs(vec2f(ij)-frame.eye.xy/step);
  let cells=max(d.x,d.y);
  if(cells<=13.7){return vec4f(0.);}
  let pos=(ij>>vec2u(1u))-((frame.origin>>vec2u(level+1u))&vec2i(-2))+48;
  let q=(level+1u)*9409u+u32(pos.y*97+pos.x);
  let b=parent(q+u32(ij.x&1));
  let c=parent(q+u32(ij.y&1)*97u);
  let avg=select(b.p,between(b,c,.5).p,min(b.p.w,c.p.w)>=0.);
  let t=summitFade(cells,step,abs(avg.w-v.p.w));
  return (avg-v.p)*(t*smoothstep(160.,480.,min(v.p.w,avg.w)));
}
@compute @workgroup_size(64)
fn fit(@builtin(global_invocation_id) id:vec3u){
  if(id.x>=9409u){return;}
  let level=id.y;
  let base=level*9409u;
  let k=offsets[level]+id.x;
  // Only ring zero draws its centre. Parent samples come from fine[].
  if(level>0u && frame.spine.x>0. &&
     all(abs(vec2i(i32(id.x%97u),i32(id.x/97u))-48)<vec2i(23))){return;}
  let raw=parent(base+id.x);
  let step=frame.eye.w*f32(1u<<level);
  let grid=frame.origin>>vec2u(level);
  let corner=(grid&vec2i(-2))-48;
  let ij=corner+vec2i(i32(id.x%97u),i32(id.x/97u));
  let a=pin(raw,ij,level,step);
  let delta=abs(vec2f(ij)-frame.eye.xy/step);
  let cells=max(delta.x,delta.y);
  let distance=cells/48.;
  let high=smoothstep(.534,.992,frame.spine.z/(3.04*48.*step));
  var reliefDistance=distance;
  var t=max(high,smoothstep(.56,.91,distance));
  if(frame.anchorLo!=0u && step>=8. && a.p.w>160.){
    // Use more of the overlap, keeping the first 25 parent cells
    // untouched and the last two cells fully joined on both axes.
    var f=clamp((distance-.535)/.415,0.,1.);
    var cap=.1;
    if(frame.spine.x>0.){
      // Parent hole extends 25 cells and the far edge can be as
      // close as 46. Keep both exactly joined without path history.
      f=clamp((distance-.522)/.435,0.,1.);
    }else if(step>=32. && step<=1024. && frame.ridge[0].x<1e8){
      let tier=u32(round(log2(step)))-5u;
      let pair=frame.ridge[tier>>1u];
      let origin=select(pair.xy,pair.zw,(tier&1u)!=0u);
      let offset=abs(vec2f(ij)-origin);
      // The reference trails the live centre by at most 1.125 cells.
      // Keep the 25 inner cells and the outer two cells invariant.
      let fixed=clamp((max(offset.x,offset.y)-26.125)/18.75,0.,1.);
      let lock=smoothstep(100.,300.,frame.eye.z);
      reliefDistance=mix(distance,max(offset.x,offset.y)/48.,lock);
      f=mix(f,fixed,lock);
      cap=mix(.1,.025,lock);
    }
    let targetT=max(high,terrainRamp(f,cap));
    t=mix(t,targetT,smoothstep(160.,380.,a.p.w)*(1.-smoothstep(7800.,11950.,frame.eye.z)));
  }
  let overlap=frame.spine.x>0. && step>=8. && step<=512. && cells>13.7;
  if(t<=0. && !overlap){mesh[k]=a;return;}
  let parentCorner=((grid>>vec2u(1u))&vec2i(-2))-48;
  let local=(ij>>vec2u(1u))-parentCorner;
  let q=base+9409u+u32(local.y*97+local.x);
  let baseIJ=ij>>vec2u(1u);
  let b=pin(parent(q+u32(ij.x&1)),baseIJ+vec2i(ij.x&1,0),level+1u,step*2.);
  let c=pin(parent(q+u32(ij.y&1)*97u),baseIJ+vec2i(0,ij.y&1),level+1u,step*2.);
  // Match the parent diagonal and collapse wet edges to one endpoint.
  var goal=b;
  if(min(b.p.w,c.p.w)>=0.){goal=between(b,c,.5);}
  if((frame.relief&1u)!=0u && step>=8. && min(a.p.w,goal.p.w)>100. && t<1.){
    let error=abs(a.p.w-goal.p.w);
    let range=max(frame.eye.z,reliefDistance*48.*step);
    let priority=smoothstep(.0015,.006,error/range);
    t-=select(.78,.10,frame.first>=2147483648u)*(1.-frame.spine.x)*priority*t*(1.-t);
  }
  var result=between(a,goal,t);
  if(overlap && step>=16.){
    let w=frame.spine.x*smoothstep(160.,480.,min(a.p.w,goal.p.w));
    let fade=summitFade(cells,step,abs(a.p.w-goal.p.w));
    result.p=mix(result.p,between(a,goal,max(high,fade)).p,w);
  }
  // The next ring cannot have entered its transition until one of
  // the two edge endpoints lies beyond 13.7 parent cells.
  if(overlap && step<512. && cells>26.4){
    let left=summitOffset(b,baseIJ+vec2i(ij.x&1,0),level+1u,step*2.);
    var right=left;
    if(((ij.x|ij.y)&1)!=0){
      right=summitOffset(c,baseIJ+vec2i(0,ij.y&1),level+1u,step*2.);
    }
    result.p+=(left+right)*(.5*frame.spine.x);
  }
  mesh[k]=result;
}
// Run after the regular rings. Neighbouring fans only read grid corners.
@compute @workgroup_size(64)
fn detail(@builtin(global_invocation_id) id:vec3u){
  if(id.x>=frame.relief>>1u){return;}
  let j=20u+4u*id.x;
  let k=offsets[j];
  let delta=bitcast<f32>(offsets[j+1u]);
  let level=offsets[j+3u];
  let cell=k-offsets[level];
  let step=frame.eye.w*f32(1u<<level);
  let corner=((frame.origin>>vec2u(level))&vec2i(-2))-48;
  let pos=vec2f(corner+vec2i(i32(cell%97u),i32(cell/97u)))+.5-frame.eye.xy/step;
  let r=max(abs(pos.x),abs(pos.y))/48.;
  let high=smoothstep(.534,.992,frame.spine.z/(3.04*48.*step));
  let fade=smoothstep(.59,.67,r)*(1.-smoothstep(.79,.865,r))*(1.-high);
  let a=mesh[k];let b=mesh[k+1u];let c=mesh[k+97u];let d=mesh[k+98u];
  var q=between(b,c,.5);
  q.p+=vec4f(normalize(q.p.xyz+vec3f(0.,1650000.,0.)),1.)*(delta*fade*select(1.,.32,frame.first>=2147483648u)*select(1.,1.-smoothstep(28.,100.,frame.eye.z),(frame.first&1073741824u)!=0u));
  q.n=mix(q.n,(a.n+b.n+c.n+d.n)*.25,fade);
  mesh[offsets[j+2u]]=q;
}`
// Only the mountain reference lattice uses this height. Real clearance
// still drives collision, ring selection, edge joins and the near surface.
export function contourHeight(last,s){
  const h=s.agl
  if(!last||!(h>100&&h<7800)||!Number.isFinite(s.floor+last.floor)||
     !(s.time>=last.time&&s.time-last.time<=.25)||s.lon!==last.lon||s.lat!==last.lat||
     last.flags!==s.terrainFlags||Math.hypot(s.x-last.x,s.z-last.z)>Math.max(150,h*.5))return h
  // Follow the component shared by vertical travel and changing clearance.
  // Level flight and constant-clearance flight both hold a stationary plane.
  const clearance=h-last.agl,vertical=clearance+(s.floor-last.floor)
  const move=clearance*vertical>0?Math.sign(clearance)*Math.min(Math.abs(clearance),Math.abs(vertical)):0
  // Limit history over long slopes and return continuously to the original
  // curve at both ends. Never carry a lock over a teleport or a replay seek.
  const margin=Math.min(.18*h,.45*(h-100),.45*(7800-h))
  return Math.max(h-margin,Math.min(h+margin,last.height+move))
}
// Persistent chart-space origins indexed by physical spacing rather than
// active ring number. A change of near LOD cannot move a distant ridge.
export function ridgeOrigins(eye,last,s){
  const keep=last&&Number.isFinite(last.time)&&last.flags===s.terrainFlags&&last.lon===s.lon&&last.lat===s.lat&&
    s.time>=last.time&&s.time-last.time<=.25
  for(let i=12,step=32;i<24;i+=2,step*=2){
    const x=s.x/step,z=s.z/step
    eye[i]=keep?Math.max(x-1.125,Math.min(x+1.125,eye[i])):x
    eye[i+1]=keep?Math.max(z-1.125,Math.min(z+1.125,eye[i+1])):z
  }
}
export async function makeTerrainMorph(device,vertex){
  const U=GPUBufferUsage
  const module=device.createShaderModule({code:morphCode,label:'Terrain LOD morph'})
  const pipeline=await device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'fit'}})
  const detail=await device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'detail'}})
  const table=device.createBuffer({size:80+5*48*48*16,usage:U.STORAGE|U.COPY_DST})
  const regular=Uint32Array.from({length:20},(_,i)=>i*9409)
  const params=device.createBuffer({size:112,usage:U.UNIFORM|U.COPY_DST})
  const fine=device.createBuffer({size:19*ringBytes,usage:U.STORAGE|U.COPY_DST})
  const ridges=device.createBuffer({size:(lastBand-firstBand+1)*area*4,usage:U.STORAGE|U.COPY_DST})
  const group=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),
    entries:[params,fine,vertex,table,ridges].map((buffer,binding)=>({binding,resource:{buffer}}))})
  const detailGroup=device.createBindGroup({layout:detail.getBindGroupLayout(0),
    entries:[params,null,vertex,table].map((buffer,binding)=>({binding,resource:{buffer}})).filter(e=>e.resource.buffer)})
  const eye=new Float32Array(28),meta=new Int32Array(eye.buffer,16)
  let pending=0,extra=0,previous,reference
  function prepare(plan,s,samples,heights){
    const bytes=samples?changedSamples(previous,plan):0
    const start=(plan.base??0)*ringBytes
    if(bytes)device.queue.writeBuffer(fine,start,samples,0,bytes)
    if(heights)device.queue.writeBuffer(ridges,Math.max(0,plan.base-firstBand)*area*4,heights)
    // A linear centre with quadratic ends bounds peak elevation speed.
    // Compute once per frame. The old curve stays available for comparison.
    eye[24]=eye[25]=0
    eye[26]=s.agl
    meta[5]=0
    // Untimed offline builds use the stateless blend.
    if(!Number.isFinite(s.time))eye[12]=1e9
    if(locked(plan.flags)){
      // Match the native surface when the cube takes ownership at 12 km.
      const u=Math.max(0,Math.min(1,(12000-s.agl)/5500))
      eye[24]=u*u*(3-2*u)
      eye[25]=s.agl+s.floor
      eye[26]=gridClearance(s)
      meta[5]=1
      reference=null
    }else if((s.terrainFlags&49152)===49152){
      if(Number.isFinite(s.time))ridgeOrigins(eye,reference,s)
      const h=contourHeight(reference,s)
      reference={height:h,agl:s.agl,floor:s.floor,time:s.time,x:s.x,z:s.z,
        lon:s.lon,lat:s.lat,flags:s.terrainFlags}
      let lo=3,hi=5,a=150,b=360
      // The renderer returns the rings to WASM at 12 km. Match its
      // unpinned coarse mesh before transferring ownership.
      if(h>=7800){lo=8;hi=7;a=7800;b=11950}
      else if(h>=1100){lo=7;hi=8;a=1100;b=2600}
      else if(h>=360){lo=5;hi=7;a=360;b=820}
      const u=Math.max(0,Math.min(1,(h-a)/(b-a)))
      const edge=Math.min(u,1-u)
      const w=edge<.1?5*edge*edge/.9:(edge-.05)/.9
      meta[5]=lo;meta[6]=hi;eye[11]=u>.5?1-w:w
    }else reference=null
    meta[4]=start/48|((s.terrainFlags&16384)?0x40000000:0)|((s.terrainFlags&2048)?0x80000000:0)
    if(samples||!previous)device.queue.writeBuffer(table,0,plan.table??regular)
    previous=plan
    extra=plan.table?(plan.table.length-20)/4:0
    eye[0]=s.x;eye[1]=s.z;eye[2]=s.agl;eye[3]=plan.step
    meta[0]=plan.x;meta[1]=plan.z;meta[2]=plan.count;meta[3]=plan.relief|(extra<<1)
    device.queue.writeBuffer(params,0,eye)
    pending=plan.count
    return bytes+(heights?.byteLength??0)
  }
  function run(encoder){
    if(!pending)return
    const pass=encoder.beginComputePass({label:'Fit terrain vertices'})
    pass.setPipeline(pipeline);pass.setBindGroup(0,group)
    pass.dispatchWorkgroups(Math.ceil(9409/64),pending)
    if(extra){
      pass.setPipeline(detail);pass.setBindGroup(0,detailGroup)
      pass.dispatchWorkgroups(Math.ceil(extra/64))
    }
    pass.end()
    pending=0
  }
  return {prepare,run}
}
