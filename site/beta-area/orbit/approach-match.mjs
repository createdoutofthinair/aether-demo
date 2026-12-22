// During the high approach the clipmap and the cube share a vertex buffer.
// Read only the finished regular grids and adjust only the disjoint cube tail.
const matchCode=`
struct Vertex {p:vec4f,n:vec4f,c:vec4f}
struct Header {origin:vec2i,first:u32,count:u32,spacing:f32,weight:f32,rings:u32,pad:u32,offsets:array<vec4u,5>}
@group(0) @binding(0) var<uniform> cfg:Header;
@group(0) @binding(1) var<storage,read_write> mesh:array<Vertex>;
@compute @workgroup_size(64)
fn alignSurface(@builtin(global_invocation_id) id:vec3u){
  if(id.x>=cfg.count){return;}
  let k=cfg.first+id.x;
  let v=mesh[k];
  if(v.p.w<=80.){return;}
  let radial=v.p.xyz+vec3f(0.,1650000.,0.);
  let coord=radial.xz*(1650000./radial.y);
  let range=max(abs(coord.x-f32(cfg.origin.x)*cfg.spacing),abs(coord.y-f32(cfg.origin.y)*cfg.spacing));
  if(range>=86000.){return;}
  for(var l=0u;l<cfg.rings;l++){
    let corner=((cfg.origin>>vec2u(l))&vec2i(-2))-48;
    let pos=coord/(cfg.spacing*f32(1u<<l))-vec2f(corner);
    if(any(pos<vec2f(0.))||any(pos>=vec2f(96.))){continue;}
    let cell=vec2u(pos);
    let q=cfg.offsets[l/4u][l%4u]+cell.y*97u+cell.x;
    if(q+98u>=cfg.first){return;}
    let f=fract(pos);
    let upper=f.x+f.y>1.;
    let bary=select(f,1.-f.yx,upper);
    let a=mesh[q+select(0u,98u,upper)];
    let b=mesh[q+1u];
    let c=mesh[q+97u];
    let w=vec3f(1.-bary.x-bary.y,bary);
    let h=dot(w,vec3f(a.p.w,b.p.w,c.p.w));
    let t=cfg.weight*smoothstep(80.,400.,min(v.p.w,h))*(1.-smoothstep(32000.,86000.,range));
    let dh=clamp(h-v.p.w,-115.,115.)*t;
    let normal=a.n.xyz*w.x+b.n.xyz*w.y+c.n.xyz*w.z;
    let soil=a.c*w.x+b.c*w.y+c.c*w.z;
    mesh[k].p=v.p+vec4f(normalize(radial),1.)*dh;
    mesh[k].n=vec4f(mix(v.n.xyz,normal,t),v.n.w);
    mesh[k].c=mix(v.c,soil,t);
    return;
  }
}`
export async function makeApproachMatch(device,vertex){
  const module=device.createShaderModule({label:'Approach terrain matching',code:matchCode})
  const pipeline=await device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'alignSurface'}})
  const words=new Uint32Array(28),floats=new Float32Array(words.buffer)
  const buffer=device.createBuffer({size:words.byteLength,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST})
  const group=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:[
    {binding:0,resource:{buffer}},{binding:1,resource:{buffer:vertex}}]})
  return (encoder,pose,layout)=>{
    const {base,offsets,start,levels}=layout
    const count=(levels?.length??0)*81
    if(!count||!start||!offsets.length||offsets.length>20||pose.agl<=12000||pose.agl>=22000)return 0
    const step=.0625*2**base
    words[0]=Math.floor(Math.fround(pose.x)/step)
    words[1]=Math.floor(Math.fround(pose.z)/step)
    words[2]=start;words[3]=count
    floats[4]=step
    // Maximum agreement where both meshes contribute equally. Leave
    // the native cube untouched before it takes over the entire image.
    const u=Math.min(1,(22000-pose.agl)/5500)
    floats[5]=u*u*(3-2*u)
    words[6]=offsets.length;words.set(offsets,8)
    device.queue.writeBuffer(buffer,0,words)
    const pass=encoder.beginComputePass({label:'Align mountain surfaces'})
    pass.setPipeline(pipeline);pass.setBindGroup(0,group)
    pass.dispatchWorkgroups(Math.ceil(count/64))
    pass.end()
    return count
  }
}
