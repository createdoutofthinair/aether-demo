// One workgroup reads 64 consecutive quads from the fitted clipmap.
// A two-word ballot keeps surviving pairs in source order inside each batch.
// The 8 metre guard covers the largest possible displaced ocean vertex.
const code=`
struct View { eye:vec4f, right:vec4f, up:vec4f, look:vec4f }
struct Command {
  count:atomic<u32>, instances:u32, first:u32, base:i32, instance:u32, sourceCount:u32,
  mirrorCount:u32, mirrorInstances:atomic<u32>, mirrorFirst:u32, mirrorBase:i32, mirrorStart:u32, checkWater:u32, fine:u32, bottom:f32
}
@group(0) @binding(0) var<uniform> view:View;
@group(0) @binding(1) var<storage,read> vertices:array<vec4f>;
@group(0) @binding(2) var<storage,read> indices:array<u32>;
@group(0) @binding(3) var<storage,read_write> kept:array<u32>;
@group(0) @binding(4) var<storage,read_write> command:Command;
var<workgroup> votes:array<atomic<u32>,2>;
var<workgroup> wet:atomic<u32>;
var<workgroup> start:u32;
fn codeFor(id:u32) -> u32 {
  let vertexData=vertices[id*3u];
  let v=vertexData.xyz-view.eye.xyz;
  let z=dot(v,view.look.xyz);
  let xy=vec2f(dot(v,view.right.xyz),dot(v,view.up.xyz));
  let slope=vec2f(view.right.w,1.)*view.eye.w;
  let limit=z*slope+8.*(1.+slope);
  // Test the banked camera plane, not world height. The same guard as
  // the side planes keeps displaced water and near-plane crossings.
  let bottom=command.bottom*slope.y;
  let below=xy.y< -(z*bottom+8.*(1.+bottom));
  return select(0u,1u,xy.x>limit.x)|select(0u,2u,xy.x< -limit.x)|
         select(0u,4u,xy.y>limit.y)|select(0u,8u,below)|
         select(0u,16u,z< -8.)|select(0u,32u,vertexData.w>=1.4);
}
@compute @workgroup_size(64)
fn compact(@builtin(workgroup_id) group:vec3u,@builtin(local_invocation_index) lane:u32){
  let first=group.x*384u;
  let count=min(384u,command.sourceCount-first);
  let i=first+lane*6u;
  // Workgroup storage starts zeroed. The mixed chart/cube interval can
  // include building triangles, so verify the diagonal before sharing it.
  let bit=1u<<(lane&31u);
  let word=lane>>5u;
  if(lane*6u<count){
    let a=indices[i+1u];
    let b=indices[i+2u];
    var mask=codeFor(indices[i]) & codeFor(a) & codeFor(b) & codeFor(indices[i+5u]);
    if(indices[i+3u]!=b || indices[i+4u]!=a){
      mask=mask & codeFor(indices[i+3u]) & codeFor(indices[i+4u]);
    }
    if(mask==0u && command.checkWater==1u){atomicStore(&wet,1u);}
    if(command.fine==0u){
      // Batch mode keeps the group unless all corners fail a common plane.
      atomicOr(&votes[0],(~mask)&31u);
    }else if((mask&31u)==0u){atomicOr(&votes[word],bit);}
  }
  workgroupBarrier();
  let lo=atomicLoad(&votes[0]);
  let hi=atomicLoad(&votes[1]);
  let size=select(6u*(countOneBits(lo)+countOneBits(hi)),select(0u,count,lo==31u),command.fine==0u);
  let whole=size==count;
  if(lane==0u){
    if(atomicLoad(&wet)!=0u){atomicStore(&command.mirrorInstances,1u);}
    if(size!=0u){start=atomicAdd(&command.count,size);}
  }
  workgroupBarrier();
  if(size==0u){return;}
  if(whole){
    for(var j=lane;j<count;j+=64u){kept[start+j]=indices[first+j];}
  }else{
    let bits=select(lo,hi,word!=0u);
    if((bits&bit)==0u){return;}
    let rank=countOneBits(bits&(bit-1u))+select(0u,countOneBits(lo),word!=0u);
    for(var j=0u;j<6u;j++){kept[start+rank*6u+j]=indices[i+j];}
  }
}`
export async function terrainVisibility(device,camera,vertex,index){
  const usage=GPUBufferUsage
  const output=device.createBuffer({size:index.size,usage:usage.INDEX|usage.STORAGE})
  const args=device.createBuffer({size:56,usage:usage.INDIRECT|usage.COPY_SRC|usage.STORAGE|usage.COPY_DST})
  const module=device.createShaderModule({code,label:'Terrain visibility'})
  const pipeline=await device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'compact'}})
  const group=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),
    entries:[camera,vertex,index,output,args].map((buffer,binding)=>({binding,resource:{buffer}}))})
  let last,lastFine,lastWater,lastClip
  return {
    args,output,
    update(encoder,count,dirty,pose,total,checkWater,fine=true,clip=1){
      if(!dirty&&lastClip===clip&&lastFine===fine&&lastWater===checkWater&&last&&last.every((v,i)=>i===11||v===pose[i]))return
      lastClip=clip;lastFine=fine;lastWater=checkWater
      last=pose.slice(0,16)
      const data=new Uint32Array([0,1,0,0,0,count,total,checkWater?0:1,0,0,0,+checkWater,+fine,0])
      new Float32Array(data.buffer)[13]=2*clip-1
      device.queue.writeBuffer(args,0,data)
      if(!count)return
      const pass=encoder.beginComputePass()
      pass.setPipeline(pipeline)
      pass.setBindGroup(0,group)
      pass.dispatchWorkgroups(Math.ceil(count/384))
      pass.end()
    },
    mirror(pass){
      pass.setIndexBuffer(index,'uint32')
      pass.drawIndexedIndirect(args,24)
    },
    draw(pass,count,total){
      pass.setIndexBuffer(output,'uint32')
      pass.drawIndexedIndirect(args,0)
      if(total>count){
        pass.setIndexBuffer(index,'uint32')
        pass.drawIndexed(total-count,1,count)
      }
    }
  }
}
