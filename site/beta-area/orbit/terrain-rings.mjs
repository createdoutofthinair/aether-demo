// Match the 96x96 clipmap in land.cpp. Stop before any adaptive split,
// since its extra vertices change the base of every subsequent ring.
export function ringPlan(s,[base,last,n],first){
  if(n!==48||s.agl>=12000)return null
  const stop=(s.terrainFlags&2)?Math.min(8,last+1):last+1
  const count=stop-base
  if(count<=0||count>20)return null
  const indices=6*(9216+(count-1)*6912)
  if(indices>first||(stop===last+1&&indices!==first))return null
  const step=.0625*2**base
  return {count,indices,x:Math.floor(Math.fround(s.x)/step),z:Math.floor(Math.fround(s.z)/step)}
}

export const ringCode=`
@group(0) @binding(0) var<uniform> jobs:array<vec4u,20>;
@group(0) @binding(1) var<storage,read_write> indices:array<u32>;

// One group per 8x8 block, with the original triangle winding and diagonal.
// Count skipped cells analytically, including partially clipped blocks.
@compute @workgroup_size(8,8)
fn generate(@builtin(workgroup_id) g:vec3u,@builtin(local_invocation_id) lane:vec3u){
  let job=jobs[g.z];
  let ring=job.x;
  let start=g.xy*8u;
  let cell=start+lane.xy;
  var skipped=0u;
  var prior=0u;
  if(ring>0u){
    let lo=vec2u(24u)+job.yz;
    let hi=lo+48u;
    if(all(cell>=lo)&&all(cell<hi)){return;}
    let before=clamp(start,lo,hi)-lo;
    let inside=clamp(start+8u,lo,hi)-lo-before;
    let partial=clamp(cell,lo,hi)-lo-before;
    skipped=before.y*48u+before.x*inside.y+partial.y*inside.x;
    if(cell.y>=lo.y && cell.y<hi.y){skipped+=partial.x;}
    prior=9216u+(ring-1u)*6912u;
  }
  let quad=(g.y*12u+g.x)*64u+lane.y*8u+lane.x;
  let i=(prior+quad-skipped)*6u;
  let k=ring*9409u+cell.y*97u+cell.x;
  indices[i]=k;indices[i+1u]=k+97u;indices[i+2u]=k+1u;
  indices[i+3u]=k+1u;indices[i+4u]=k+97u;indices[i+5u]=k+98u;
}`
export async function makeRingMesh(device,index){
  const module=device.createShaderModule({code:ringCode,label:'Clipmap triangles'})
  const pipeline=await device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'generate'}})
  const data=new Uint32Array(20*4)
  const jobs=device.createBuffer({size:data.byteLength,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST})
  const group=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),
    entries:[jobs,index].map((buffer,binding)=>({binding,resource:{buffer}}))})
  let last=null,pending=0
  function prepare(plan){
    pending=0
    // A translated ring has identical connectivity until its hole shifts.
    for(let i=0;i<(plan?.count??0);i++){
      const x=(plan.x>>i)&1,z=(plan.z>>i)&1
      if(last&&i<last.count&&(i===0||(((last.x^plan.x)|(last.z^plan.z))>>i&1)===0))continue
      const k=4*pending++
      data[k]=i;data[k+1]=x;data[k+2]=z
    }
    last=plan
    if(pending)device.queue.writeBuffer(jobs,0,data,0,pending*4)
    return (plan?.indices??0)*4
  }
  function run(encoder){
    if(!pending)return
    const pass=encoder.beginComputePass({label:'Generate terrain triangles'})
    pass.setPipeline(pipeline);pass.setBindGroup(0,group)
    pass.dispatchWorkgroups(12,12,pending)
    pass.end()
    pending=0
  }
  return {prepare,run,get count(){return last?.count??0}}
}
