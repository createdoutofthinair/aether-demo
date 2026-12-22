// Sort only surviving translucent cards. Keys carry an index, not a 32-byte
// plant. Identical depths are ordered by input slot to avoid unstable ties.
export const crownSortCode=`
struct Plant {root:vec4f,turn:vec4f}
@group(0) @binding(0) var<uniform> eye:vec4f;
@group(0) @binding(1) var<storage,read> plants:array<Plant>;
@group(0) @binding(2) var<storage,read> draws:array<vec4u>;
@group(0) @binding(3) var<uniform> info:vec4u;
@group(0) @binding(4) var<storage,read> src:array<vec2u>;
@group(0) @binding(5) var<storage,read_write> dst:array<vec2u>;
@group(0) @binding(6) var<storage,read_write> sorted:array<Plant>;
var<workgroup> tile:array<vec2u,128>;
fn beforeKey(a:vec2u,b:vec2u)->bool{
  return a.x>b.x || (a.x==b.x && a.y<b.y);
}
@compute @workgroup_size(64)
fn blocks(@builtin(workgroup_id) g:vec3u,@builtin(local_invocation_index) lane:u32){
  let base=g.x*128u;
  let n=draws[info.x].y;
  for(var i=lane;i<128u;i+=64u){
    let j=base+i;
    var key=vec2u(0u,0xffffffffu);
    if(j<n){
      let t=plants[info.y+j];
      let d=t.root.xyz+vec3f(0.,t.root.w*.5,0.)-eye.xyz;
      key=vec2u(bitcast<u32>(dot(d,d)),j);
    }
    tile[i]=key;
  }
  workgroupBarrier();
  for(var size=2u;size<=128u;size*=2u){
    for(var gap=size/2u;gap>0u;gap/=2u){
      let a=lane*2u-(lane&(gap-1u));
      let b=a+gap;
      let left=tile[a];
      let right=tile[b];
      if(beforeKey(right,left)==((a&size)==0u)){tile[a]=right;tile[b]=left;}
      workgroupBarrier();
    }
  }
  for(var i=lane;i<128u;i+=64u){
    if(base+i<n){dst[base+i]=tile[i];}
  }
}
// Find this key's insertion rank in its neighbouring run. Unique keys
// make all output slots disjoint, including a partial final run.
@compute @workgroup_size(128)
fn combine(@builtin(global_invocation_id) id:vec3u){
  let n=draws[info.x].y;
  let i=id.x;
  if(i>=n){return;}
  let width=info.z;
  let own=(i/width)*width;
  let other=own^width;
  let key=src[i];
  var lo=other;
  var hi=min(other+width,n);
  while(lo<hi){
    let mid=(lo+hi)/2u;
    if(beforeKey(src[mid],key)){lo=mid+1u;}else{hi=mid;}
  }
  dst[min(own,other)+(i-own)+(lo-other)]=key;
}
@compute @workgroup_size(128)
fn gather(@builtin(global_invocation_id) id:vec3u){
  if(id.x<draws[info.x].y){sorted[id.x]=plants[info.y+src[id.x].y];}
}`
export async function makeCrownSort(device,camera,hiz){
  const U=GPUBufferUsage
  const module=device.createShaderModule({code:crownSortCode,label:'Crown ordering'})
  const pipelines=await Promise.all(['blocks','combine','gather'].map(entryPoint=>
    device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint}})))
  const stride=256,params=device.createBuffer({size:stride*12,usage:U.UNIFORM|U.COPY_DST})
  const data=new Uint32Array(12*stride/4)
  const storage=(size,extra=0)=>device.createBuffer({size,usage:U.STORAGE|extra})
  const sorted=storage(86000*32,U.VERTEX|U.COPY_SRC),keys=[storage(86000*8),storage(86000*8)]
  const tables=new Map()
  function group(stage,step){
    const id=stage*16+step
    if(!tables.has(id)){
      const buffers=[camera,hiz.visible,hiz.commands,params,keys[1-step%2],keys[step%2],sorted]
      const bindings=[[0,1,2,3,5],[2,3,4,5],[1,2,3,4,6]][stage]
      tables.set(id,device.createBindGroup({layout:pipelines[stage].getBindGroupLayout(0),
        entries:bindings.map(binding=>({binding,resource:binding===3?
          {buffer:params,offset:step*stride,size:16}:{buffer:buffers[binding]}}))}))
    }
    return tables.get(id)
  }
  function run(encoder,draw,indirect=true){
    const n=draw[1],groups=Math.ceil(n/128)
    const pass=encoder.beginComputePass()
    let step=0
    function dispatch(stage,width){
      data.set([draw[5],draw[3],width,0],step*stride/4)
      pass.setPipeline(pipelines[stage])
      pass.setBindGroup(0,group(stage,step++))
      // Keep the same merge widths and ping-pong parity for partial runs.
      if(indirect&&hiz.dispatches)pass.dispatchWorkgroupsIndirect(hiz.dispatches,draw[5]*16)
      else pass.dispatchWorkgroups(groups)
    }
    dispatch(0,0)
    for(let width=128;width<n;width*=2)dispatch(1,width)
    dispatch(2,0)
    device.queue.writeBuffer(params,0,data,0,step*stride/4)
    pass.end()
  }
  return {run,sorted}
}
