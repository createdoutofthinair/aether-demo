// The packed forest already contains the biome-filtered roots for models
// 4..6. Preserve their order and the CPU's first-8192 selection.
export const grassPlacementCode=`
struct Plant {root:vec4f,turn:vec4f}
struct Params {
  eye:vec4f,range:vec4u // source, count, destination, preceding batches
}
@group(0) @binding(0) var<uniform> p:Params;
@group(0) @binding(1) var<storage,read_write> plants:array<Plant>;
@group(0) @binding(2) var<storage,read_write> words:array<vec2u>;
@group(0) @binding(3) var<storage,read_write> workload:vec4u;
@group(0) @binding(4) var<storage,read_write> groups:array<u32>;
@group(0) @binding(5) var<storage,read_write> emit:vec4u;
fn fade(t:Plant)->f32{
  return 13.25+1.25*floor(fract(t.turn.z*32.)*4.);
}
fn center(t:Plant)->vec3f{return t.root.xyz+vec3f(0.,t.root.w*.5,0.);}
var<workgroup> votes:array<atomic<u32>,4>;
@compute @workgroup_size(128)
fn selectRoots(@builtin(global_invocation_id) id:vec3u,@builtin(local_invocation_index) lane:u32){
  if(id.x<p.range.y){
    let t=plants[p.range.x+id.x];
    let d=center(t)-p.eye.xyz;
    let r=fade(t)+4.;
    if(t.turn.w<2. && dot(d,d)<=r*r){
      atomicOr(&votes[lane>>5u],1u<<(lane&31u));
    }
  }
  workgroupBarrier();
  if((lane&31u)==0u){words[id.x>>5u]=vec2u(atomicLoad(&votes[lane>>5u]),0u);}
}
// Scan 128 adjacent chunks in parallel, then add their exclusive offsets.
var<workgroup> sums:array<u32,128>;
var<workgroup> activeWords:array<u32,128>;
@compute @workgroup_size(128)
fn prefix(@builtin(local_invocation_index) lane:u32){
  let n=(p.range.y+31u)/32u;
  let stride=(n+127u)/128u;
  let begin=lane*stride;
  let end=min(n,begin+stride);
  var count=0u;
  for(var i=begin;i<end;i++){
    let bits=words[i].x;
    words[i]=vec2u(bits,count);
    count+=countOneBits(bits);
    if(bits!=0u){activeWords[lane]++;}
  }
  sums[lane]=count;
  workgroupBarrier();
  if(lane==0u){
    var base=0u;var live=0u;
    for(var i=0u;i<128u;i++){
      let nLive=activeWords[i];activeWords[i]=live;live+=nLive;
      let size=sums[i];sums[i]=base;base+=size;
    }
    // The final physical batches are grass. Keep preceding tree and
    // crown groups even when no grass passes the placement test.
    let actual=min(base,8192u);
    for(var pad=live;pad%4u!=0u;pad++){groups[pad]=0xffffffffu;}
    emit=vec4u((live+3u)/4u,1u,1u,live);
    workload=vec4u(p.range.w+(actual+63u)/64u,1u,1u,actual);
  }
  workgroupBarrier();
  var dst=activeWords[lane];
  for(var i=begin;i<end;i++){
    words[i].y+=sums[lane];
    if(words[i].x!=0u){groups[dst]=i;dst++;}
  }
}
@compute @workgroup_size(128)
fn emitRoots(@builtin(global_invocation_id) id:vec3u){
  // Dispatch four occupied 32-root masks per group. Empty masks do
  // no placement work, and original ranks preserve the 8192-root cap.
  let word=groups[id.x>>5u];
  if(word==0xffffffffu){return;}
  let mask=words[word];
  let bit=1u<<(id.x&31u);
  if((mask.x&bit)==0u){return;}
  let rank=mask.y+countOneBits(mask.x&(bit-1u));
  if(rank>=8192u){return;}
  let t=plants[p.range.x+word*32u+(id.x&31u)];
  plants[p.range.z+rank]=t;
}`
export async function makeGrassPlacement(device,instances){
  const U=GPUBufferUsage
  const buffer=(size,usage)=>device.createBuffer({size,usage})
  const params=buffer(32,U.UNIFORM|U.COPY_DST)
  const words=buffer(Math.ceil(184000/128)*32,U.STORAGE)
  const workload=buffer(16,U.STORAGE|U.INDIRECT|U.COPY_SRC)
  const active=buffer(Math.ceil(184000/128)*16,U.STORAGE)
  const emit=buffer(16,U.STORAGE|U.INDIRECT)
  const resources=[params,instances,words,workload,active,emit]
  const module=device.createShaderModule({code:grassPlacementCode,label:'Dense grass placement'})
  const passes=await Promise.all(['selectRoots','prefix','emitRoots'].map(async(entryPoint,i)=>{
    const pipeline=await device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint}})
    const bindings=[[0,1,2],[0,2,3,4,5],[0,1,2,4]][i]
    const group=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),
      entries:bindings.map(binding=>({binding,resource:{buffer:resources[binding]}}))})
    return {pipeline,group}
  }))
  const values=new Float32Array(8),args=new Uint32Array(values.buffer,16)
  let dirty=false
  function prepare(p,base,count,dest,preceding){
    values.set(p.subarray(0,4))
    args.set([base,count,dest,preceding])
    device.queue.writeBuffer(params,0,values)
    dirty=true
  }
  function run(encoder){
    if(!dirty)return
    const pass=encoder.beginComputePass({label:'Place dense grass'})
    const groups=Math.ceil(args[1]/128)
    passes.forEach(({pipeline,group},i)=>{
      pass.setPipeline(pipeline);pass.setBindGroup(0,group)
      if(i===2)pass.dispatchWorkgroupsIndirect(emit,0)
      else if(i===1||groups)pass.dispatchWorkgroups(i===1?1:groups)
    })
    pass.end()
    dirty=false
  }
  return {prepare,run,workload}
}
