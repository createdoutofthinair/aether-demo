// One group per species. Compact both attachment streams in source order,
// preserving the CPU's first-128 limit even if many trees are eligible.
export const placementCode=`
struct Plant {root:vec4f,turn:vec4f}
struct Parameters {eye:vec4f,ranges:array<vec4u,4>}
@group(0) @binding(0) var<uniform> params:Parameters;
@group(0) @binding(1) var<storage,read> roots:array<Plant>;
@group(0) @binding(2) var<storage,read_write> placed:array<Plant>;
@group(0) @binding(3) var<storage,read_write> draws:array<vec4u>;
var<workgroup> masks:array<atomic<u32>,64>;
var<workgroup> offsets:array<vec2u,32>;
var<workgroup> totals:vec2u;
@compute @workgroup_size(128)
fn place(@builtin(workgroup_id) g:vec3u,@builtin(local_invocation_index) lane:u32){
  let info=params.ranges[g.x];
  let word=lane>>5u;
  let bit=1u<<(lane&31u);
  for(var start=0u;start<info.y;start+=1024u){
    if(lane<64u){atomicStore(&masks[lane],0u);}
    workgroupBarrier();
    for(var j=0u;j<8u;j++){
      let i=start+j*128u+lane;
      if(i>=info.y){break;}
      let plant=roots[info.x+i];
      let delta=plant.root.xz-params.eye.xy;
      let r=plant.root.w*2.05+6.;
      if(dot(delta,delta)+params.eye.z*params.eye.z>r*r){continue;}
      let k=j*4u+word;
      if(info.z!=0u){atomicOr(&masks[k],bit);}
      let form=floor(plant.turn.z*.5);
      if(info.w!=0u && (form==1. || form==4. || form==5.)){atomicOr(&masks[k+32u],bit);}
    }
    workgroupBarrier();
    if(lane==0u){
      var n=totals;
      for(var k=0u;k<32u;k++){
        offsets[k]=n;
        n+=countOneBits(vec2u(atomicLoad(&masks[k]),atomicLoad(&masks[k+32u])));
      }
      totals=min(n,vec2u(128u));
    }
    workgroupBarrier();
    for(var j=0u;j<8u;j++){
      let k=j*4u+word;
      let bits=vec2u(atomicLoad(&masks[k]),atomicLoad(&masks[k+32u]));
      let rank=offsets[k]+countOneBits(bits&vec2u(bit-1u));
      let i=info.x+start+j*128u+lane;
      if((bits.x&bit)!=0u && rank.x<128u){placed[g.x*128u+rank.x]=roots[i];}
      if((bits.y&bit)!=0u && rank.y<128u){placed[(g.x+4u)*128u+rank.y]=roots[i];}
    }
    workgroupBarrier();
  }
  if(lane==0u){
    draws[g.x]=vec4u(info.z,totals.x,0u,0u);
    draws[g.x+4u]=vec4u(info.w,totals.y,0u,0u);
  }
}`
export async function makeDetailPlacement(device,roots){
  const U=GPUBufferUsage
  const pipeline=await device.createComputePipelineAsync({layout:'auto',compute:{
    module:device.createShaderModule({code:placementCode,label:'Tree detail placement'}),entryPoint:'place'}})
  const params=device.createBuffer({size:80,usage:U.UNIFORM|U.COPY_DST})
  const placed=device.createBuffer({size:8*128*32,usage:U.STORAGE|U.VERTEX|U.COPY_SRC})
  const commands=device.createBuffer({size:8*16,usage:U.STORAGE|U.INDIRECT|U.COPY_SRC})
  const group=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),
    entries:[params,roots,placed,commands].map((buffer,binding)=>({binding,resource:{buffer}}))})
  const words=new Uint32Array(20),eye=new Float32Array(words.buffer)
  let dirty=false
  function prepare(p,counts,shoots,growth){
    eye[0]=p[0];eye[1]=p[2];eye[2]=p[15]
    for(let i=0,base=0;i<4;i++){
      const k=4+4*i,n=counts(i)
      words[k]=base;words[k+1]=n
      words[k+2]=shoots?.groups[i].count??0
      words[k+3]=growth?.groups[i].count??0
      base+=n
    }
    device.queue.writeBuffer(params,0,words)
    dirty=true
  }
  function run(encoder){
    if(!dirty)return
    const pass=encoder.beginComputePass({label:'Place tree details'})
    pass.setPipeline(pipeline);pass.setBindGroup(0,group)
    pass.dispatchWorkgroups(4);pass.end()
    dirty=false
  }
  function draw(pass,source,start){
    let calls=0
    for(let i=0;i<4;i++){
      if(!words[5+4*i])continue
      pass.setVertexBuffer(0,source.groups[i].vertices)
      pass.setVertexBuffer(1,placed,(start+i)*128*32,128*32)
      pass.drawIndirect(commands,(start+i)*16)
      calls++
    }
    return calls
  }
  return {prepare,run,draw,commands,placed}
}
