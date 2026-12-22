import {meadowBuffer} from './meadow.mjs'
import forestBinary from './forest-core.mjs'
let forestModule
export function forestArena(){
  forestModule??=new WebAssembly.Module(Uint8Array.from(atob(forestBinary),c=>c.charCodeAt(0)))
  const {memory,indexFoliage,plantData,batchData,prepareDraw,coverData,rangeData,shadowData,forestCamera,prepareForest}=new WebAssembly.Instance(forestModule).exports
  const packed=new Float32Array(memory.buffer,plantData(),184000*8)
  const work=new Uint32Array(memory.buffer,batchData(),3000*8)
  const patches=new Float32Array(memory.buffer,coverData(),90000*8)
  const ranges=new Uint32Array(memory.buffer,rangeData(),16)
  const shadows=new Uint32Array(memory.buffer,shadowData(),15)
  const camera=new Float32Array(memory.buffer,forestCamera(),32)
  // Called before packing live instances, once per renderer.
  function indexMesh(data,count){
    if(count>65535)throw RangeError('Foliage exceeds 16-bit index range')
    new Uint8Array(memory.buffer,plantData(),count*48).set(new Uint8Array(data,112,count*48))
    return new Uint16Array(memory.buffer,indexFoliage(count),count)
  }
  return {indexMesh,packed,work,prepareDraw,patches,ranges,shadows,camera,prepareForest}
}

// Preserve draw order. Bound contiguous records without resorting blended
// crowns. The extent encloses the same conservative spheres used by Hi-Z.
export function clusterBounds(data,first,count,kind,out,offset){
  let x0=Infinity,y0=Infinity,z0=Infinity,x1=-Infinity,y1=-Infinity,z1=-Infinity
  for(let i=first*8;i<(first+count)*8;i+=8){
    const h=data[i+3]
    const x=data[i],y=data[i+1]+h*.5,z=data[i+2]
    const r=kind>=4&&kind<13?h*4.5+.4:h*1.35+.3
    x0=Math.min(x0,x-r);x1=Math.max(x1,x+r)
    y0=Math.min(y0,y-r);y1=Math.max(y1,y+r)
    z0=Math.min(z0,z-r);z1=Math.max(z1,z+r)
  }
  out[offset]=(x0+x1)*.5;out[offset+1]=(y0+y1)*.5;out[offset+2]=(z0+z1)*.5
  out[offset+3]=.5*Math.sqrt((x1-x0)**2+(y1-y0)**2+(z1-z0)**2)+.1
}

// Reversed Z. A zero (sky) sample prevents rejection of its whole cell.
// Four reductions cover 4, 16, 64 and 256 screen pixels per side.
export function layout(w,h){
  const levels=[]
  let offset=0
  for(let i=0;i<4;i++){
    w=Math.ceil(w/4);h=Math.ceil(h/4)
    levels.push([w,h,offset,4**(i+1)])
    offset+=w*h
  }
  return {levels,bytes:offset*4}
}
const code=`
struct View {eye:vec4f,right:vec4f,up:vec4f,look:vec4f,sun:vec4f,origin:vec4f,east:vec4f,north:vec4f,
  climate:vec4f,weatherX:vec4f,weatherY:vec4f,weatherZ:vec4f,ridge:vec4f,wind:vec4f,
  options:vec4f,lens:vec4f,optics:vec4f,graphics:vec4f,filtering:vec4f}
struct Plant {root:vec4f,turn:vec4f}
struct Batch {first:u32,count:u32,command:u32,kind:u32,bound:vec4f}
struct Draw {vertices:u32,count:atomic<u32>,first:u32,base:u32}
struct Mask {lo:atomic<u32>,hi:atomic<u32>,offset:u32,nearLo:atomic<u32>,nearHi:atomic<u32>,nearOffset:u32}
@group(0) @binding(0) var depth:texture_depth_2d;
@group(0) @binding(1) var<uniform> levels:array<vec4u,4>;
@group(0) @binding(2) var<storage,read_write> pyramid:array<f32>;
@group(0) @binding(3) var<uniform> cam:View;
@group(0) @binding(4) var<storage,read> plants:array<Plant>;
@group(0) @binding(5) var<storage,read_write> visible:array<Plant>;
@group(0) @binding(6) var<storage,read> batches:array<Batch>;
@group(0) @binding(7) var<storage,read_write> masks:array<Mask>;
@group(0) @binding(8) var<storage,read_write> draws:array<Draw>;
@group(0) @binding(9) var<storage,read_write> fading:array<Plant>;
@group(0) @binding(10) var<storage,read_write> dispatches:array<vec4u>;
@group(0) @binding(11) var<uniform> grassBudget:vec4f;
fn reduce(p:vec2u,l:u32){
  let dst=levels[l];
  if(any(p>=dst.xy)){return;}
  var z=1.;
  for(var y=0u;y<4u;y++){
    for(var x=0u;x<4u;x++){
      let q=p*4u+vec2u(x,y);
      if(l==0u){
        if(all(q<textureDimensions(depth))){z=min(z,textureLoad(depth,vec2i(q),0));}
      }else{
        let src=levels[l-1u];
        if(all(q<src.xy)){z=min(z,pyramid[src.z+q.y*src.x+q.x]);}
      }
    }
  }
  pyramid[dst.z+p.y*dst.x+p.x]=z;
}
`+[0,1,2,3].map(i=>`@compute @workgroup_size(8,8) fn level${i}(@builtin(global_invocation_id) id:vec3u){reduce(id.xy,${i}u);}`).join('\n')+`
// Keep in sync across classification and rendering, including shadows.
fn denseBladeScale(h:f32,seed:f32,d:f32,z:f32) -> f32 {
    if(d<=9.){return 1.12;}
    let end=13.25+1.25*floor(fract(seed*32.)*4.);
    let size=1.12*(1.-smoothstep(9.,end,d));
    // Project the fading height. A stable tint threshold spreads the
    // transition across roots without changing the pattern each frame.
    let pixel=max(.00001,z*cam.wind.w);
    let ramp=smoothstep(9.,11.,d);
    let cutoff=mix(-.65,.45+1.05*fract(seed*997.),ramp);
    return size*smoothstep(cutoff*pixel,(cutoff+.65)*pixel,h*size);
}
// Keep this projection identical in the foliage and Hi-Z stages. The
// eye basis already includes pitch and bank, including during replay.
fn treeRangeScale(root:vec4f) -> f32 {
    let pressure=abs(cam.filtering.z);
    if(pressure<=0.){return 1.;}
    let v=root.xyz+vec3f(0.,root.w*.5,0.)-cam.eye.xyz;
    let z=dot(v,cam.look.xyz);
    if(z<=.01){return mix(1.,.2,smoothstep(0.,.54,pressure));}
    let screen=vec2f(dot(v,cam.right.xyz)/cam.right.w,dot(v,cam.up.xyz))/(z*cam.eye.w);
    let focus=1.-smoothstep(.10,.52,dot(screen,screen));
    // Keep large, resolved crowns longer during flight. At full
    // pressure 8.35 * .64 still fits the 5.4-height mesh stream.
    let pixels=root.w/max(.00001,z*cam.wind.w);
    let large=smoothstep(90.,220.,pixels);
    let fast=mix(.37+.24*focus,.20+.25*focus,pressure);
    let limit=mix(fast,.38+.26*focus,large);
    return mix(1.,limit,smoothstep(0.,.54,pressure));
}
// 840 px is the vertical focal length at the reference 1080p lens.
// Zoom and render resolution both affect the preferred representation.
// The hard outer bounds stay in placement units so no stream has a gap.
fn treeScreenRange(root:vec4f,scale:f32) -> f32 {
    let v=root.xyz+vec3f(0.,root.w*.5,0.)-cam.eye.xyz;
    let z=max(.01,dot(v,cam.look.xyz));
    return z*cam.wind.w*840./max(.0001,root.w*scale);
}
// Stable per-root thresholds stagger returns without random frame noise.
fn flightCover(t:Plant,tree:bool) -> f32 {
    let level=abs(cam.filtering.z);
    if(level<=0.){return 1.;}
    let seed=fract(t.turn.z*83.13+t.turn.x*7.37+t.turn.y*4.29);
    if(!tree){
        let start=.28*seed;
        return 1.-smoothstep(start,start+.25,level);
    }
    let d=distance(t.root.xyz,cam.eye.xyz);
    // Start thinning outside the mesh handoff even for tall crowns.
    // Previously a 23 m tree could lose all coverage in a single frame
    // because the fixed 95 m ramp was already halfway through at 214 m.
    let protectedRange=max(95.,t.root.w*9.3);
    if(d<=protectedRange){return 1.;}
    let retain=cam.filtering.z>0.;
    let reach=max(360.,protectedRange+145.);
    // The outer tiers already select one tree per four cells. Ease off
    // extra speed thinning as the dense 710 m stream hands over to them.
    let budget=mix(.21,.065,smoothstep(420.,780.,d));
    let thin=level*select(.49,budget,retain)*smoothstep(protectedRange,reach,d);
    return 1.-smoothstep(seed,seed+.09,thin);
}
fn hidden(t:Plant,flags:u32)->bool{
  let kind=flags&31u;
  if(kind>=4u && flightCover(t,kind>=13u)<=0.){return true;}
  let h=t.root.w;
  let c=t.root.xyz+vec3f(0.,h*.5,0.)-cam.eye.xyz;
  var r=h*1.35+.3;
  if(kind>=4u && kind<13u){r=h*4.5+.4;}
  // Bit 7 is the crown transition for kind 13 and dense grass for 12.
  if(kind==12u && (flags&128u)!=0u){
    if(dot(c,c)>17.01*17.01){return true;}
    let scale=denseBladeScale(h,t.turn.z,length(c),dot(c,cam.look.xyz));
    if(scale<=0.){return true;}
    // Blade geometry contracts around the root. Keep the centre offset,
    // horizontal biome stretch, wind excursion and a world-space guard.
    r=h*(.5+2.35*scale)+.04;
  }
  // Same zero-coverage threshold as grow(). Reject before the GPU sort.
  if(kind==13u){
    let pixel=.76*cam.eye.w/f32(textureDimensions(depth).y);
    if(dot(c,c)*pixel*pixel>=h*h){return true;}
  }
  return sphereHidden(c,r,(flags&32u)!=0u);
}
fn sphereHidden(c:vec3f,r:f32,frustum:bool)->bool{
  let z=dot(c,cam.look.xyz);
  let nearest=z-r;

  let slope=vec2f(cam.right.w,1.)*cam.eye.w;
  let xy=vec2f(dot(c,cam.right.xyz),-dot(c,cam.up.xyz));
  if(frustum){
    let limit=z*slope+r*sqrt(vec2f(1.)+slope*slope);
    if(z+r<cam.east.w||any(abs(xy)>limit)){return true;}
  }
  if((u32(cam.graphics.z)&2097152u)!=0u){
    let bottom=slope.y*select(.76,.62,((u32(cam.graphics.z)>>16u)&3u)!=0u);
    if(xy.y>z*bottom+r*sqrt(1.+bottom*bottom)){return true;}
  }
  if(nearest<=cam.east.w){return false;}
  let mid=xy/z;
  // For a sphere offset d, |dx - mid.x*dz| <= r*length(1,mid.x).
  // Bound both axes this way, retaining the one-pixel guard below.
  let extent=sqrt(vec2f(1.)+mid*mid)*r/nearest;
  let size=vec2f(textureDimensions(depth));
  let lo=clamp(floor((.5+.5*(mid-extent)/slope)*size)-1.,vec2f(0.),size-1.);
  let hi=clamp(ceil((.5+.5*(mid+extent)/slope)*size)+1.,vec2f(0.),size-1.);
  let width=max(hi.x-lo.x,hi.y-lo.y);
  if(width>512.){return false;}
  let l=select(select(0u,1u,width>8.),select(2u,3u,width>128.),width>32.);
  let grid=levels[l];
  let a=vec2u(lo)/grid.w;
  let b=vec2u(hi)/grid.w;
  let near=cam.east.w;
  let far=cam.north.w;
  let bound=max(0.,(far-nearest)*near/((far-near)*nearest))*1.001+1e-8;
  for(var y=a.y;y<=b.y;y++){
    for(var x=a.x;x<=b.x;x++){
      if(pyramid[grid.z+y*grid.x+x]<=bound){return false;}
    }
  }
  return true;
}
override clustered:bool=false;
var<workgroup> rejected:u32;
@compute @workgroup_size(64)
fn classify(@builtin(workgroup_id) g:vec3u,@builtin(local_invocation_index) lane:u32){
  let b=batches[g.x];
  if(clustered){
    if(lane==0u && b.bound.w>0.){
      let center=b.bound.xyz-cam.eye.xyz;
      // Only dense kind 12 uses the blade fade. Its longest ring ends
      // at 17 m. Include the whole WASM cluster and a rounding guard.
      let reach=b.bound.w+17.02;
      let outside=(b.kind&31u)==12u && (b.kind&128u)!=0u && dot(center,center)>reach*reach;
      rejected=select(0u,1u,outside || sphereHidden(center,b.bound.w,true));
    }
    if(workgroupUniformLoad(&rejected)!=0u){return;}
  }
  if(lane>=b.count){return;}
  // Only the last partial group can extend past the live root range.
  let base=b.kind>>8u;
  if((b.kind&31u)==12u && base!=0u && b.first+lane-base>=atomicLoad(&draws[b.command].count)){return;}
  let plant=plants[b.first+lane];
  // Mesh and billboard use the same clamped fade in grow(). Reject
  // fully faded mesh instances before the depth hierarchy and overlap pass.
  var transition=false;
  if((b.kind&64u)!=0u){
    let scale=treeRangeScale(plant.root);
    let range=plant.root.w*scale;
    let rel=length(vec3f(cam.eye.xz-plant.root.xz,cam.look.w))/range;
    if(rel>=8.35){return;}
    transition=rel>=5.68;
    if(transition && rel>=7.55){
      if(treeScreenRange(plant.root,scale)-.38*fract(plant.turn.z*13.53)>8.481){return;}
    }
  }else if(clustered && (b.kind&31u)<4u){
    let delta=vec3f(plant.root.xz-cam.eye.xz,cam.look.w);
    let limit=8.51*plant.root.w;
    if(dot(delta,delta)>limit*limit){return;}
  }
  // Cull cards with no visible contribution before sorting. The shadow
  // caster list is independent and never uses this camera test.
  if((b.kind&31u)==13u && (b.kind&128u)!=0u && plant.turn.w<4.){
    let delta=vec3f(cam.eye.xz-plant.root.xz,cam.look.w);
    if(length(delta)/(plant.root.w*treeRangeScale(plant.root))<5.68){return;}
  }
  if(!hidden(plant,b.kind)){
    // Divert only the overlap after Hi-Z rejection. Keep the opaque
    // stream and the stable order of the transparent stream intact.
    if(transition){
      let index=atomicAdd(&draws[16u+b.command].count,1u);
      fading[(b.kind>>8u)+index]=plant;
      return;
    }
    let bit=1u<<(lane&31u);
    // Partition opaque trees and blades only. Preserve sorted alpha cards.
    if(nearFirst(b.kind)){
      let delta=plant.root.xyz+vec3f(0.,plant.root.w*.5,0.)-cam.eye.xyz;
      let limit=select(grassBudget.y,3.*plant.root.w,(b.kind&31u)<4u);
      // Skip the second indirect range once close coverage has reached
      // zero in meadowSprig, even when a short plant is inside the radius.
      let resolved=(b.kind&31u)<4u || plant.root.w>7.*max(.0001,dot(delta,cam.look.xyz)*cam.wind.w);
      if(resolved && dot(delta,delta)<=limit*limit){
        if(lane<32u){atomicOr(&masks[g.x].nearLo,bit);}
        else{atomicOr(&masks[g.x].nearHi,bit);}
        return;
      }
    }
    if(lane<32u){atomicOr(&masks[g.x].lo,bit);}
    else{atomicOr(&masks[g.x].hi,bit);}
  }
}
fn nearFirst(flags:u32)->bool{
  return (flags&31u)<4u || (flags&159u)==140u;
}
// Leave the sort dispatches and profiler's four-word counters intact.
// Each indexed command is five words, padded to two vec4s.
fn publishIndexed(id:u32,n:u32){
  let k=32u+2u*id;
  dispatches[k]=vec4u(draws[id].vertices,n,draws[id].first,0u);
  dispatches[k+1u]=vec4u(draws[id].base,0u,0u,0u);
}
@compute @workgroup_size(1)
fn prefix(@builtin(workgroup_id) g:vec3u){
  let b=batches[g.x];
  if(g.x>0u && batches[g.x-1u].command==b.command){return;}
  var total=0u;
  let stop=b.first+atomicLoad(&draws[b.command].count);
  if(nearFirst(b.kind)){
    for(var k=g.x;batches[k].first<stop;k++){
      masks[k].nearOffset=b.first+total;
      total+=countOneBits(atomicLoad(&masks[k].nearLo))+countOneBits(atomicLoad(&masks[k].nearHi));
      if(batches[k].first+batches[k].count>=stop){break;}
    }
  }
  let nearCount=total;
  for(var k=g.x;batches[k].first<stop;k++){
    masks[k].offset=b.first+total;
    total+=countOneBits(atomicLoad(&masks[k].lo))+countOneBits(atomicLoad(&masks[k].hi));
    if(batches[k].first+batches[k].count>=stop){break;}
  }
  atomicStore(&draws[b.command].count,total);
  // One argument per draw. Empty crowns dispatch no work, including gather.
  dispatches[b.command]=vec4u((total+127u)/128u,1u,1u,0u);
  if((b.kind&159u)==140u){
    // Visible roots are already compacted near-first. Draw twelve simple
    // blades over the full range and spend the remaining triangles only
    // on that contiguous near prefix. Slot 32 is outside all tree draws.
    let first=draws[b.command].first;
    let base=draws[b.command].base;
    let blades=u32(ceil(clamp(grassBudget.x,12.,48.)));
    let indices=min(12u,blades-12u)*9u+(max(24u,blades)-24u)*3u;
    let slot=32u+2u*b.command;
    dispatches[slot]=vec4u(36u,total,first,0u);
    dispatches[slot+1u]=vec4u(base,0u,0u,0u);
    dispatches[96u]=vec4u(indices,nearCount,first+36u,0u);
    dispatches[97u]=vec4u(base,0u,0u,0u);
  }else{publishIndexed(b.command,total);}
  if((b.kind&64u)!=0u){
    let id=16u+b.command;
    publishIndexed(id,atomicLoad(&draws[id].count));
  }
}
@compute @workgroup_size(64)
fn scatter(@builtin(workgroup_id) g:vec3u,@builtin(local_invocation_index) lane:u32){
  let bit=1u<<(lane&31u);
  var a=atomicLoad(&masks[g.x].lo);
  var bits=select(a,atomicLoad(&masks[g.x].hi),lane>=32u);
  var offset=masks[g.x].offset;
  if((bits&bit)==0u && nearFirst(batches[g.x].kind)){
    a=atomicLoad(&masks[g.x].nearLo);
    bits=select(a,atomicLoad(&masks[g.x].nearHi),lane>=32u);
    offset=masks[g.x].nearOffset;
  }
  if((bits&bit)==0u){return;}
  let rank=countOneBits(bits&(bit-1u))+select(0u,countOneBits(a),lane>=32u);
  visible[offset+rank]=plants[batches[g.x].first+lane];
}`
export async function makeHiZ(device,camera,instances,field=meadowBuffer(device)){
  const firstInstance=!!device.features?.has('indirect-first-instance')
  const U=GPUBufferUsage
  const buffer=(size,usage=0)=>device.createBuffer({size,usage:U.COPY_DST|U.COPY_SRC|U.STORAGE|usage})
  const visible=buffer(instances.size,U.VERTEX),commands=buffer(32*16,U.INDIRECT)
  const dispatches=buffer(32*16+33*32,U.INDIRECT)
  const fading=buffer(instances.size,U.VERTEX)
  const batches=buffer(3000*32),masks=buffer(3000*24)
  const levels=device.createBuffer({size:64,usage:U.UNIFORM|U.COPY_DST})
  const module=device.createShaderModule({code,label:'Terrain depth hierarchy and forest compaction'})
  const pipelines=await Promise.all(['level0','level1','level2','level3','classify','prefix','scatter'].map(entryPoint=>
    device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint}})))
  const clustered=await device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'classify',constants:{clustered:1}}})
  let z,pyramid,sizes,groups,clusterGroup,total=0,clusters=0
  const args=new Uint32Array(32*4)
  const arena=forestArena()
  const {packed,work,prepareDraw}=arena
  let workload,grassCommand,preceding,bladeDraw=-1
  function prepare(lists,gpu=false,data,smooth=false,dense=false,grassWorkload=null){
    workload=grassWorkload
    bladeDraw=-1
    clusters=0
    total=0
    // Physical batches can move without changing indirect draw IDs.
    // Process cards first so the final opaque grass range can shrink.
    let opaque=0,card=lists[0].length
    for(const list of workload?[lists[1],lists[0]]:lists)for(const draw of list){
      const id=list===lists[0]?opaque++:card++
      const [vertices,count,first,base,kind]=draw
      draw[5]=id
      // Bits 0-4 hold the model, 5 enables frustum tests, 6-7 mark
      // transition streams. The upper bits hold the reserved mesh offset.
      const split=smooth&&kind<4
      if(dense&&kind===12)bladeDraw=id
      const generated=!!workload&&kind===12
      if(generated){
        if(draw!==lists[0].at(-1))throw Error('GPU grass must end the opaque list')
        grassCommand=id
        preceding=total
      }
      const flags=(generated?base*256:0)+kind+(gpu?32:0)+(split?64+base*256:0)+(smooth&&kind===13?128:0)+(dense&&kind===12?128:0)
      // Sorted crowns are gathered at zero. Other streams retain their
      // packed base, including the reserved overlap range.
      const offset=firstInstance&&!(gpu&&list===lists[1])?base:0
      if(split)args.set([vertices,0,first,offset],4*(16+id))
      args.set([vertices,count,first,offset],4*id)
      const bounded=prepareDraw(total,base,count,id,flags,!!data&&!generated)
      if(bounded<0)throw RangeError('Vegetation draw exceeds forest arena')
      total+=Math.ceil(count/64)
      clusters+=bounded
    }
    if(total)device.queue.writeBuffer(batches,0,work,0,total*8)
  }
  function run(encoder,depth){
    if(!total)return
    if(z!==depth){
      z=depth
      pyramid?.destroy()
      const info=layout(z.width,z.height)
      sizes=info.levels
      pyramid=buffer(info.bytes)
      device.queue.writeBuffer(levels,0,new Uint32Array(sizes.flat()))
      const resources=[z.createView(),...[levels,pyramid,camera,instances,visible,batches,masks,commands,fading,dispatches,field].map(buffer=>({buffer}))]
      const bindings=[[0,1,2],[0,1,2],[0,1,2],[0,1,2],[0,1,2,3,4,6,7,8,9,11],[6,7,8,10,11],[4,5,6,7]]
      clusterGroup=device.createBindGroup({layout:clustered.getBindGroupLayout(0),
        entries:bindings[4].map(binding=>({binding,resource:resources[binding]}))})
      groups=pipelines.map((p,i)=>device.createBindGroup({layout:p.getBindGroupLayout(0),
        entries:bindings[i].map(binding=>({binding,resource:resources[binding]}))}))
    }
    device.queue.writeBuffer(commands,0,args)
    // Restore the placement count every frame. Prefix overwrites it
    // with the visible count, even when the plant upload was reused.
    if(workload){
      encoder.copyBufferToBuffer(workload,12,commands,grassCommand*16+4,4)
      // No prefix thread runs for an empty generated range.
      encoder.clearBuffer(dispatches,512+32*grassCommand,32)
      encoder.clearBuffer(dispatches,512+32*32,32)
    }
    encoder.clearBuffer(masks,0,total*24)
    const pass=encoder.beginComputePass()
    pipelines.forEach((p,i)=>{
      if(i===4&&clusters){pass.setPipeline(clustered);pass.setBindGroup(0,clusterGroup)}
      else{pass.setPipeline(p);pass.setBindGroup(0,groups[i])}
      if(i<4)pass.dispatchWorkgroups(Math.ceil(sizes[i][0]/8),Math.ceil(sizes[i][1]/8))
      else if(workload)pass.dispatchWorkgroupsIndirect(workload,0)
      else pass.dispatchWorkgroups(total)
    })
    pass.end()
  }
  function issue(pass,id){
    pass.drawIndexedIndirect(dispatches,512+id*32)
    if(id===bladeDraw)pass.drawIndexedIndirect(dispatches,512+32*32)
  }
  function draw(pass,record){
    if(!firstInstance)pass.setVertexBuffer(1,visible,record[3]*32)
    issue(pass,record[5])
  }
  // Opaque draws always occupy command slots [0,count). Only the
  // command contents change as culling and streaming update the buffers.
  const bundles=[]
  function replay(pass,count,bind,format,depthStencilFormat){
    if(!firstInstance||count<2||!device.createRenderBundleEncoder)return false
    const key=count*32+bladeDraw+1
    if(!bundles[key]){
      const encoder=device.createRenderBundleEncoder({colorFormats:[format],depthStencilFormat})
      bind(encoder)
      encoder.setVertexBuffer(1,visible)
      for(let i=0;i<count;i++)issue(encoder,i)
      bundles[key]=[encoder.finish()]
    }
    pass.executeBundles(bundles[key])
    return true
  }
  function inspect(encoder,read,offset){
    if(!total)return
    const list=[]
    // Each indirect command spans one or more adjacent physical batches.
    for(let i=0;i<total;){
      const id=work[i*8+2],flags=work[i*8+3]
      list.push([id,flags])
      do{i++}while(i<total&&work[i*8+2]===id)
    }
    const generated=!!workload
    encoder.copyBufferToBuffer(commands,0,read,offset,32*16)
    if(generated)encoder.copyBufferToBuffer(workload,12,read,offset+32*16,4)
    return data=>{
      const result={trees:0,transition:0,cards:0,grass:0,blades:0,understory:0}
      if(generated)result.placedBlades=data[128]
      for(const [id,flags] of list){
        const kind=flags&31
        const category=kind<4?'trees':kind<7?'grass':kind===12?'blades':kind===13?'cards':'understory'
        result[category]+=data[id*4+1]
        if(flags&64)result.transition+=data[(16+id)*4+1]
      }
      return result
    }
  }
  return {get extraGrass(){return Number(bladeDraw>=0)},arena,packed,prepare,run,draw,issue,replay,inspect,get preceding(){return preceding},firstInstance,commands,dispatches,visible,fading,get clusters(){return clusters},get active(){return total>0}}
}
