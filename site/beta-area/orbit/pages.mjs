import {core} from './flight-runtime.mjs'
import {distantCache,distantSlots} from './distant.mjs'
// Three camera-centred page tables, each with a toroidal 8x8 cache.
// A 100 km material wrap contains an integral multiple of eight tiles.
export const scales=[1,5,25]
const side=8,slots=side*side*scales.length,budget=8
const scratch=new Int32Array(core.memory.buffer,core.materialTable(),slots*4)
const output=new Int32Array(core.memory.buffer,core.materialJobs(),budget*4)
const priority=new Float64Array(core.memory.buffer,core.materialPriority(),budget)
export function pagePlan(){
  // Each camera owns its own residency table. Scratch is synchronous only.
  const table=new Int32Array(slots*4).fill(-1)
  const batch=new Int32Array(budget*4)
  let clock=-1,lastX=0,lastY=0,lastLon,lastLat,tracking=false
  function prepare(x,y,time,agl,s){
    if(time<clock)table.fill(-1)
    const enabled=!!(s?.streamTerrain&&s.predictTerrain)
    const dt=enabled&&tracking&&lastLon===s.lon&&lastLat===s.lat?time-clock:0
    tracking=enabled
    lastLon=s?.lon;lastLat=s?.lat
    clock=time
    scratch.set(table)
    const n=core.planMaterials(x,y,agl,Math.floor(time*1000),x-lastX,y-lastY,dt)
    lastX=x;lastY=y
    if(n){table.set(scratch);batch.set(output)}
    return n
  }
  // Inspection API. The renderer uses the packed batch directly.
  function request(...args){
    const n=prepare(...args)
    return Array.from({length:n},(_,i)=>({tx:batch[4*i],ty:batch[4*i+1],
      slot:batch[4*i+2],period:batch[4*i+3],priority:priority[i]}))
  }
  return {table,batch,prepare,request}
}
const source=`
@group(0) @binding(0) var pages:texture_storage_2d_array<rgba8unorm,write>;
@group(0) @binding(1) var<storage,read> jobs:array<vec4i>;
fn hashAt(q:vec2i,period:i32)->f32{
  let p=vec2u((q+vec2i(period))%vec2i(period));
  var h=(p.x*0x85ebca77u)^(p.y*0xc2b2ae3du);
  h=(h^(h>>16u))*0x7feb352du;
  h=(h^(h>>15u))*0x846ca68bu;
  return f32(h>>8u)/16777216.;
}
fn field(q:vec2i,period:i32,scale:i32)->f32{
  let u=vec2f(q)/f32(scale);
  let p=vec2i(floor(u));
  let n=period/scale;
  let t=smoothstep(vec2f(0.),vec2f(1.),fract(u));
  return mix(mix(hashAt(p,n),hashAt(p+vec2i(1,0),n),t.x),
    mix(hashAt(p+vec2i(0,1),n),hashAt(p+vec2i(1,1),n),t.x),t.y);
}
fn relief(q:vec2i,n:i32)->f32{
  let grains=field(q,n,4);
  let veins=1.-abs(2.*field(q,n,16)-1.);
  return .38*grains+.24*veins*veins+.28*field(q,n,64)+.1*hashAt(q,n);
}
@compute @workgroup_size(8,8)
fn bake(@builtin(global_invocation_id) id:vec3u){
  if(any(id.xy>=vec2u(130u))){return;}
  let job=jobs[id.z];
  let p=job.xy*128+vec2i(id.xy)-vec2i(1);
  let period=job.w*128;
  let h=relief(p,period);
  let gradient=vec2f(relief(p-vec2i(1,0),period)-relief(p+vec2i(1,0),period),
    relief(p-vec2i(0,1),period)-relief(p+vec2i(0,1),period));
  textureStore(pages,vec2i(id.xy),job.z,vec4f(.5+gradient,h,field(p,period,32)));
}`
export async function makePages(device){
  const plan=pagePlan()
  const texture=device.createTexture({size:[130,130,slots+distantSlots],format:'rgba8unorm',
    usage:GPUTextureUsage.COPY_DST|GPUTextureUsage.STORAGE_BINDING|GPUTextureUsage.TEXTURE_BINDING})
  const view=texture.createView({dimension:'2d-array'})
  const buffer=size=>device.createBuffer({size,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST})
  const table=buffer(plan.table.byteLength+distantSlots*16),batch=buffer(budget*16)
  const pipeline=await device.createComputePipelineAsync({layout:'auto',
    compute:{module:device.createShaderModule({code:source,label:'Terrain page synthesis'}),entryPoint:'bake'}})
  const group=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:[
    {binding:0,resource:view},{binding:1,resource:{buffer:batch}}]})
  const distant=distantCache(device,texture,table,slots)
  // Material tiles are only sampled below 400 m. Loan their first 128
  // layers to the approach cache, invalidating both tables on transfer.
  let borrowed=false
  function update(enc,p,s){
    const high=!!(s?.distantFlags && s.agl>=5000 && s.agl<190000)
    if(high!==borrowed){
      plan.table.fill(-1)
      device.queue.writeBuffer(table,0,plan.table)
      borrowed=high
    }
    if(s)distant(s)
    if(p[15]>400)return
    const dot=i=>p[i]*p[0]+p[i+1]*p[1]+p[i+2]*p[2]
    const y=dot(40)
    const count=plan.prepare(dot(36)+.43*y+p[32],dot(44)+.36*y+p[33],p[11],p[15],s)
    if(!count)return
    device.queue.writeBuffer(table,0,plan.table)
    device.queue.writeBuffer(batch,0,plan.batch,0,count*4)
    const pass=enc.beginComputePass()
    pass.setPipeline(pipeline);pass.setBindGroup(0,group)
    pass.dispatchWorkgroups(17,17,count);pass.end()
  }
  return {view,table,update}
}
