// Stable barycentric roots. The GPU follows the three skinned vertices,
// including facial morphs. No strand positions need CPU updates per frame.
export function follicles(part,rest){
 const ids=part.ind,out=[]
 for(let i=0;i<ids.length;i+=3){
   const a=ids[i],b=ids[i+1],c=ids[i+2]
   const x=4*a,y=4*b,z=4*c
   if(Math.abs(rest[x])>86||Math.abs(rest[x+1])>115||rest[x+2]<-94)continue
   const u=rest[y]-rest[x],v=rest[y+1]-rest[x+1],w=rest[y+2]-rest[x+2]
   const l=rest[z]-rest[x],m=rest[z+1]-rest[x+1],n=rest[z+2]-rest[x+2]
   const area=.5*Math.hypot(v*n-w*m,w*l-u*n,u*m-v*l)
   let seed=Math.imul(i+3,747796405)>>>0
   const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
   const count=Math.min(96,Math.floor(area*1.35+rand()))
   for(let j=0;j<count;j++){
     const r=Math.sqrt(rand()),s=rand()*r,t=r-s
     const at=k=>rest[x+k]*(1-r)+rest[y+k]*s+rest[z+k]*t
     const X=Math.abs(at(0)),Y=at(1),Z=at(2)
     const fade=d=>Math.min(1,Math.max(0,d))
     const cheek=fade((X-19)/16)*fade((-Y-6)/17)
     const temple=fade((X-44)/12)*fade((36-Y)/28)
     const density=Math.max(cheek,temple)*fade((72-X)/9)*fade((Y+96)/21)*fade((Z+71)/27)
     if(rand()>=density)continue
     out.push(a,b,c,s,t,.22+.76*rand()**1.65,rand()-.5,rand())
   }
 }
 // Shuffle whole root records so all density levels cover both cheeks.
 let seed=403
 for(let k=out.length/8-1;k>0;k--){
   seed=(Math.imul(seed,1664525)+1013904223)>>>0
   const j=seed%(k+1)
   for(let b=0;b<8;b++){
     const x=8*k+b,y=8*j+b,tmp=out[x];out[x]=out[y];out[y]=tmp
   }
 }
 return new Float32Array(out)
}
const strands=`
@group(0) @binding(10) var<storage,read> mesh:array<f32>;
@group(0) @binding(11) var<storage,read> roots:array<f32>;
fn triplet(id:u32)->vec3f{return vec3f(mesh[id],mesh[id+1],mesh[id+2]);}
struct Strand { @builtin(position) pos:vec4f, @location(0) rgba:vec4f, @location(1) across:f32 }
@vertex fn hairVertex(@builtin(vertex_index) k:u32,@builtin(instance_index) index:u32)->Strand{
 let j=index*8u;
 let a=u32(roots[j])*8u;
 let b=u32(roots[j+1])*8u;
 let c=u32(roots[j+2])*8u;
 let u=roots[j+3];
 let v=roots[j+4];
 let base=triplet(a)*(1.-u-v)+triplet(b)*u+triplet(c)*v;
 let n=normalize(triplet(a+3)*(1.-u-v)+triplet(b+3)*u+triplet(c+3)*v);
 let fall=-p.hy.xyz+roots[j+6]*p.hx.xyz-.22*p.hz.xyz;
 let dir=normalize(fall-n*dot(n,fall)+n*(.42+.7*roots[j+7]));
 let view=normalize(p.eye.xyz-base);
 let facing=dot(n,view);
 let side=normalize(cross(view,dir)+vec3f(1e-6));
 let t=array<f32,6>(0.,0.,1.,0.,1.,1.)[k];
 let signX=array<f32,6>(-1.,1.,1.,-1.,1.,-1.)[k];
 let pixel=2.*length(p.eye.xyz-base)/(p.dir.w*p.motion.w);
 let width=max(.000012,pixel*.67);
 let world=base+n*.000006+dir*t*roots[j+5]*.001+side*signX*width*(1.-.72*t);
 let ray=world-p.eye.xyz;
 let depth=-dot(ray,p.dir.xyz);
 let clip=vec4f(dot(ray,p.right.xyz)*p.dir.w/p.right.w,dot(ray,p.up.xyz)*p.dir.w,depth-.025,depth);
 let edge=1.-smoothstep(.0,.82,abs(facing));
 let light=.23+.66*sat(dot(n,p.key.xyz))+.53*sat(dot(n,p.rim.xyz));
 let alpha=p.motion.x*p.rim.w*(.21+.94*edge)*smoothstep(-.23,.12,facing)*min(1.,.000022/width)*(1.-.64*t)*(1.-smoothstep(.00017,.00039,pixel));
 return Strand(clip,vec4f(vec3f(1.,.91,.79)*min(1.,.55+light*.61),alpha),signX);
}
@fragment fn hairFragment(i:Strand)->@location(0) vec4f{
 return vec4f(i.rgba.rgb,i.rgba.a*(1.-smoothstep(.36,1.,abs(i.across))));
}
`
export async function makeVellus(device,source,format,samples){
 const module=device.createShaderModule({code:source+strands})
 const pipeline=await device.createRenderPipelineAsync({
   label:'Vellus hair',layout:'auto',vertex:{module,entryPoint:'hairVertex'},
   fragment:{module,entryPoint:'hairFragment',targets:[{format,blend:{
     color:{srcFactor:'src-alpha',dstFactor:'one-minus-src-alpha'},
     alpha:{srcFactor:'one',dstFactor:'one-minus-src-alpha'}}}]},
   depthStencil:{depthWriteEnabled:false,depthCompare:'less-equal',format:'depth24plus'},multisample:{count:samples}
 })
 let buffer,group,count=0
 return {
   reset(part,rest,ub,vb){
     buffer?.destroy();buffer=null;count=0
     if(!part)return
     const data=follicles(part,rest)
     count=data.length/8
     if(!count)return
     buffer=device.createBuffer({size:data.byteLength,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST})
     device.queue.writeBuffer(buffer,0,data)
     group=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:[
       {binding:0,resource:{buffer:ub}},{binding:10,resource:{buffer:vb}},{binding:11,resource:{buffer}}]})
   },
   draw(pass,flesh){
     if(!count)return
     const visible=Math.round(count*(flesh?[0,.65,1][flesh[0]]*flesh[10]:1))
     if(!visible)return
     pass.setPipeline(pipeline);pass.setBindGroup(0,group);pass.draw(6,visible)
   }
 }
}
