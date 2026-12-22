export const groups={
 Eyes:{irisDepth:['Iris fibres',100],limbal:['Iris edge',80],scleraTone:['Eye white',100],veins:['Vessels',65],cornea:['Reflections',90],tearFilm:['Tear film',85]},
 Lashes:{lashCount:['Density',85],lashLength:['Length',95],lashBend:['Curl',85],lashWidth:['Thickness',85]},
 Teeth:{ivory:['Brightness',100],dentin:['Warmth',75],transmission:['Edge translucency',80],polish:['Enamel gloss',85]},
 Gums:{gingiva:['Gum tone',90],moisture:['Moisture',80]}
}
export const detailKeys=Object.values(groups).flatMap(Object.keys)
export const lashKeys=['lashMatch','upperPopulation','lowerPopulation','lashFan']
Object.assign(groups.Lashes,{lashMatch:['Photo influence',100],upperPopulation:['Upper population',100],lowerPopulation:['Lower population',100],lashFan:['Fan spread',100]})
detailKeys.push(...lashKeys)
export const detailDefaults=Object.fromEntries(Object.values(groups).flatMap(g=>Object.entries(g).map(([k,v])=>[k,v[1]/100])))
export const detailValues=(state=detailDefaults)=>detailKeys.map(k=>state[k]??detailDefaults[k])

// The template has 32 disconnected crowns. Derive a local crown frame
// from each connected component, independent of atlas islands and lighting.
export function dentalMesh(part,start){
 const {ind,pos}=part,n=pos.length/3,parents=Array.from({length:n},(_,i)=>i)
 function find(i){while(i!==parents[i])i=parents[i]=parents[parents[i]];return i}
 for(let k=0;k<ind.length;k+=3){
   const a=find(ind[k])
   parents[find(ind[k+1])]=a;parents[find(ind[k+2])]=a
 }
 const sets=new Map()
 for(let i=0;i<n;i++){
   const k=find(i)
   if(!sets.has(k))sets.set(k,[])
   sets.get(k).push(i)
 }
 const meta=[],tri=[],edges=new Map()
 let crowns=0
 for(const indices of sets.values()){
   const tooth=indices.length<120
   if(tooth)crowns++
   const xx=indices.map(i=>pos[i*3]),yy=indices.map(i=>pos[i*3+1])
   const left=Math.min(...xx),bottom=Math.min(...yy),w=Math.max(...xx)-left,h=Math.max(...yy)-bottom
   // The upper incisors extend down from the maxilla, the lower ones up.
   const upper=tooth?indices[0]>=3446:h<.021
   for(const i of indices){
     const height=(pos[i*3+1]-bottom)/Math.max(h,.00001)
     meta[i]=[tooth?1:0,(pos[i*3]-left)/Math.max(w,.00001),upper?height:1-height,pos[i*3]*1000]
   }
 }
 // Soften the gum scallops in bind space. Preserve the midline seam
 // and exclude long edges to the back of the mouth.
 const near=parents.map(()=>new Set())
 for(let i=0;i<ind.length;i+=3)for(let k=0;k<3;k++){
   const a=ind[i+k],b=ind[i+(k+1)%3]
   near[a].add(b);near[b].add(a)
 }
 const smooth=meta.map(([tooth,,,x],i)=>{
   if(tooth||Math.abs(x)<.1)return [0,0]
   let dx=0,dy=0,w=0
   for(const j of near[i]){
     const a=pos[j*3]-pos[i*3],b=pos[j*3+1]-pos[i*3+1],c=pos[j*3+2]-pos[i*3+2]
     const weight=Math.max(0,1-Math.hypot(a,b,c)/.004)
     dx+=weight*a;dy+=weight*b;w+=weight
   }
   const gain=Math.min(.48/Math.max(1,w),.00039/Math.max(.00001,Math.hypot(dx,dy)))
   return [dx*gain,dy*gain]
 })
 const vertices=[]
 function emit(a,b){
   const id=vertices.length/8
   vertices.push(start+a,start+b,...meta[a].map((x,i)=>(x+meta[b][i])*.5),...smooth[a].map((x,i)=>(x+smooth[b][i])*.5))
   return id
 }
 for(let i=0;i<n;i++)emit(i,i)
 function midpoint(i,j){
   const k=Math.min(i,j)*n+Math.max(i,j)
   if(!edges.has(k))edges.set(k,emit(i,j))
   return edges.get(k)
 }
 for(let i=0;i<ind.length;i+=3){
   const a=ind[i],b=ind[i+1],c=ind[i+2],x=midpoint(a,b),y=midpoint(b,c),z=midpoint(c,a)
   tri.push(a,x,z,x,b,y,z,y,c,x,y,z)
 }
 return {vertices:new Float32Array(vertices),indices:new Uint32Array(tri),crowns}
}
const detailShader=`
@group(0) @binding(10) var<storage,read> deformed:array<f32>;
@group(0) @binding(11) var<storage,read> dental:array<f32>;
fn pointAt(j:u32)->vec3f{return vec3f(deformed[j],deformed[j+1],deformed[j+2]);}
fn projectDetail(pos:vec3f)->vec4f{
 let ray=pos-p.eye.xyz;
 let z=-dot(ray,p.dir.xyz);
 return vec4f(dot(ray,p.right.xyz)*p.dir.w/p.right.w,dot(ray,p.up.xyz)*p.dir.w,z-.025,z);
}
struct Oral { @builtin(position) clip:vec4f,@location(0) pos:vec3f,@location(1) n:vec3f,@location(2) info:vec4f }
@vertex fn dentalVS(@builtin(vertex_index) id:u32)->Oral{
 let j=id*8u;
 let a=u32(dental[j])*8u;
 let b=u32(dental[j+1])*8u;
 let A=pointAt(a);let B=pointAt(b);
 let na=pointAt(a+3);let nb=pointAt(b+3);
 let n=normalize(na+nb+vec3f(.000001));
 // Project the edge midpoint toward both tangent planes. Limit curvature
 // along long edges so the gingiva cannot bulge through the lip.
 let offset=clamp(dot(B-A,nb-na)*.105,-.00028,.00028);
 let pos=.5*(A+B)+n*offset+p.hx.xyz*dental[j+6]+p.hy.xyz*dental[j+7];
 return Oral(projectDetail(pos),pos,n,vec4f(dental[j+2],dental[j+3],dental[j+4],dental[j+5]));
}
@fragment fn dentalFS(i:Oral)->@location(0) vec4f{
 let n=normalize(i.n);let v=normalize(p.eye.xyz-i.pos);
 let h=normalize(v+p.key.xyz);
 let frontal=sat(dot(n,p.hz.xyz));
 let nl=sat(.34+.66*dot(n,p.key.xyz));
 let nh=sat(dot(h,n));
 let x=abs(i.info.w);
 let light=(1.-.93*smoothstep(5.,22.,x))*(.36+.40*frontal+.24*nl);
 let y=i.info.z;let u=i.info.y;
 let ridge=.45*sin(37.*u+3.*y)+.32*sin(59.*u+sin(7.*y))+.23*sin(17.*u);
 let gap=smoothstep(.30,.58,abs(u-.5));
 let cervical=smoothstep(.21,.76,y);
 let edge=1.-smoothstep(.015,.25,y+.018*ridge);
 let tint=vec3f(.68,.631,.542)*vec3f(1.,1.-.064*cervical,1.-.16*cervical);
 let enamel=mix(vec3f(.665),tint,p.teeth.y)*(.63+.37*p.teeth.x);
 let incisal=mix(enamel,vec3f(.37,.414,.44),.59*edge*p.teeth.z);
 let cardUV=vec2f(u-.33+.08*y+.42*dot(h,p.hx.xyz),y-.43+.23*dot(h,p.hy.xyz));
 let studio=exp(-pow(abs(cardUV.x*8.),4.)-pow(abs(cardUV.y*12.),4.));
 let sheen=.24*studio+.032*exp(-abs(u-.62)*21.)+pow(nh,61.)*.094+pow(nh,196.)*.22;
 var c=incisal*(1.+.026*ridge-.47*gap-.47*cervical)*(.52+.48*frontal);
 c+=vec3f(.93,.96,1.)*sheen*p.teeth.w*(.65+.35*ridge);
 if(i.info.x<.5){
   let tissue=vec3f(.39,.102,.092)*exp2((p.gums.x-1.)*1.35);
   let stipple=sin(14.*i.info.w+sin(321.*y))*sin(239.*y+4.*i.info.w);
   c=tissue*(.53+.38*frontal+.024*stipple)*(.24+.76*smoothstep(.45,.99,1.-y))+p.gums.y*vec3f(1.,.79,.74)*(.047*(1.+.32*stipple)*exp(-abs(y-.093)*10.)*pow(abs(sin(.43*x)),8.)+.052*pow(nh,35.)+.19*pow(nh,153.));
 }
 c*=mix(1.,.88+.055*sin(i.info.w*.62)-.115*smoothstep(.3,.76,y),smoothstep(.2,.8,i.info.x));
 c*=light*mix(vec3f(1.,.84,.77),vec3f(1.),light);
 return vec4f(pow(max(c,vec3f(0.))/(vec3f(1.)+.245*c),vec3f(1./2.2)),1.);
}
// Both templates use the same animated lash strips. Interpolate the actual
// roots and generate separate curved, tapered ribbons along each lid.
struct Lash { @builtin(position) clip:vec4f,@location(0) rgba:vec4f,@location(1) across:f32 }
fn randomLash(x:u32)->f32{
 var v=x*747796405u+2891336453u;
 v=((v>>((v>>28u)+4u))^v)*277803737u;
 return f32((v>>22u)^v)/4294967296.;
}
@vertex fn lashVS(@builtin(vertex_index) id:u32,@builtin(instance_index) index:u32)->Lash{
 let upper=index%300u<190u;
 let side=select(1.,-1.,index>=300u);
 let root=u32(p.gums.z)+select(0u,125u,index>=300u);
 var row=array<u32,10>(23,17,16,15,14,13,12,11,10,9);if(upper){row=array<u32,10>(24,20,19,18,1,0,2,3,4,5);}
 let line=select(index%300u-190u,index%300u,upper);
 let r=randomLash(index+91u);
 let f=(f32(line)+.21+.58*r)/select(110.,190.,upper);
 // The first strip is on positive model X (picture right).
 let profile=p.fringe[select(2u,0u,index>=300u)+select(1u,0u,upper)];
 let influence=min(1.5,p.hairControl.x);
 let zone=mix(mix(profile.x,profile.y,smoothstep(.12,.48,f)),profile.z,smoothstep(.52,.9,f));
 let density=mix(1.,zone,influence)*select(p.hairControl.z,p.hairControl.y,upper);
 let clump=randomLash(index/5u+843u)-.5;
 let tuft=(2.-f32(line%5u))*.084;
 let q=.77+7.86*f;
 let k=u32(q);
 let t=fract(q);
 let a=pointAt(8u*(root+row[max(1u,k)-1u]));
 let b=pointAt(8u*(root+row[k]));
 let c=pointAt(8u*(root+row[k+1u]));
 let d=pointAt(8u*(root+row[min(9u,k+2u)]));
 let base=mix(b,c,t)+.5*t*(1.-t)*((b-a-c+b)*(1.-t)+(c-d+c-b)*t);
 let S=select(-1.,1.,upper);
 let H=mat3x3f(p.hx.xyz,p.hy.xyz,p.hz.xyz);
 let lengthMM=select(3.65,7.05,upper)*mix(1.,profile.w,influence)*p.lash.y*(.36+.64*sin(2.78*f))*(.55+.69*randomLash(index+312u));
 let fan=side*p.hairControl.w*((1.32*f-.38)+.31*(r-.5)+.44*clump+tuft);
 let bend=select(.13,.41,upper)+.18*(randomLash(index+153u)-.5);
 let close=sat(p.actor.y);
 let lift=S*bend-select(.04,.89,upper)*close;
 let curl=S*p.lash.z*(.36+.32*r+.24*clump)*(1.-.42*close);
 let s=(f32(id/6u)+array<f32,6>(0.,0.,1.,0.,1.,1.)[id%6u])*.2;
 let dir=normalize(vec3f(fan,lift+curl*s,1.-.43*s));
 let axis=normalize(cross(p.eye.xyz-base,H*dir)+vec3f(1e-10));
 let across=array<f32,6>(-1.,1.,1.,-1.,1.,-1.)[id%6u];
 let pixel=2.*length(p.eye.xyz-base)/(p.dir.w*p.motion.w);
 let radius=select(.000041,.000066,upper)*p.lash.w*(1.-.88*s)*(.68+.55*r);
 let width=max(.68*pixel,radius);
 let outer=smoothstep(.57,.86,f);
 let seat=select(.00012,.00004+.00102*outer,upper);
 let offset=vec3f(.00010*side*(r-.5),S*(.00046*(r-.65)-seat*(1.-.52*close)),.00147+.00132*outer)+dir*s*lengthMM*.001;
 let pos=base+H*offset+axis*width*across;
 let alive=select(0.,1.,randomLash(index+752u)<p.lash.x*density*select(.54,.79,upper)*smoothstep(.0,.19,f) && p.lash.y>.001);
 let alpha=alive*sat(1.65*radius/width)*(1.-.30*s);
 return Lash(projectDetail(pos),vec4f(vec3f(.081,.051,.041)*(.71+.69*r),alpha),across);
}
// Interpolate two rows of the animated brow mesh. Each root follows
// expressions through the same GPU position buffer as the skin.
@vertex fn browVS(@builtin(vertex_index) id:u32,@builtin(instance_index) index:u32)->Lash{
 let root=u32(p.gums.w)+select(0u,63u,index>=320u);
 let r=randomLash(index+501u);
 let f=(f32(index%320u)+r)/320.;
 let q=.18+8.04*f;
 let k=u32(q);
 let t=fract(q);
 let low=array<u32,11>(25,24,26,27,28,29,30,31,32,33,34);
 let high=array<u32,11>(46,36,37,38,39,40,41,42,43,44,45);
 let a=pointAt(8u*(root+low[k]));
 let b=pointAt(8u*(root+low[k+1u]));
 let c=pointAt(8u*(root+high[k]));
 let d=pointAt(8u*(root+high[k+1u]));
 let h=.04+.83*randomLash(index+873u);
 let base=mix(mix(a,b,t),mix(c,d,t),h);
 let forward=normalize(mix(b-a,d-c,h));
 let up=normalize(mix(c-a,d-b,t));
 let out=normalize(cross(forward,up))*select(1.,-1.,index>=320u);
 let s=(f32(id/6u)+array<f32,6>(0.,0.,1.,0.,1.,1.)[id%6u])*.25;
 let lift=(1.-smoothstep(.0,.68,f))*.72+.36*(r-.5)-.28*h;
 let dir=normalize(forward+up*(lift-.29*s));
 let pixel=2.*length(p.eye.xyz-base)/(p.dir.w*p.motion.w);
 let width=.000056*(1.-.84*s)*(.72+.56*r);
 let radius=max(width,.68*pixel);
 let across=array<f32,6>(-1.,1.,1.,-1.,1.,-1.)[id%6u];
 let arch=mat3x3f(p.hx.xyz,p.hy.xyz,p.hz.xyz)*vec3f(0.,mix(.0029,.00015,p.actor.x),0.);
 let pos=base+arch+out*(.00019+.00032*s*(1.-s))+s*dir*(.0022+.0026*r)+up*radius*across;
 let density=sat(.67+.28*p.photo.x+.45*p.features.z);
 let alive=select(0.,1.,randomLash(index+211u)<density);
 let tint=mix(vec3f(.063,.036,.025),p.pigment.xyz,p.pigment.w);
 return Lash(projectDetail(pos),vec4f(pow(tint,vec3f(.68))*(.62+.59*r),alive*sat(1.12*width/radius)),across);
}
@fragment fn lashFS(i:Lash)->@location(0) vec4f{
 return vec4f(i.rgba.rgb,i.rgba.a*(1.-smoothstep(.47,1.,abs(i.across))));
}
`
export async function makeDetail(device,source,format,samples){
 const module=device.createShaderModule({code:source+detailShader})
 const pipe=(v,f,blend)=>device.createRenderPipelineAsync({
   label:v,layout:'auto',vertex:{module,entryPoint:v},
   fragment:{module,entryPoint:f,targets:[{format,blend}]},
   depthStencil:{depthWriteEnabled:!blend,depthCompare:'less-equal',format:'depth24plus'},multisample:{count:samples}
 })
 const teeth=await pipe('dentalVS','dentalFS')
 const brows=await pipe('browVS','lashFS',{color:{srcFactor:'src-alpha',dstFactor:'one-minus-src-alpha'},alpha:{srcFactor:'one',dstFactor:'one-minus-src-alpha'}})
 const lashes=await pipe('lashVS','lashFS',{color:{srcFactor:'src-alpha',dstFactor:'one-minus-src-alpha'},alpha:{srcFactor:'one',dstFactor:'one-minus-src-alpha'}})
 let vertices,indices,count,oral,lash,brow
 function upload(data,usage){
   const buf=device.createBuffer({size:data.byteLength,usage:usage|GPUBufferUsage.COPY_DST})
   device.queue.writeBuffer(buf,0,data);return buf
 }
 return {
   reset(model,parts,vb){
     vertices?.destroy();indices?.destroy();oral=lash=brow=null
     if(!model||model.parts[4].pos.length!==4712*3||model.parts[7].pos.length!==250*3)return
     const m=dentalMesh(model.parts[4],parts[4].start)
     if(m.crowns!==32)return
     vertices=upload(m.vertices,GPUBufferUsage.STORAGE)
     indices=upload(m.indices,GPUBufferUsage.INDEX);count=m.indices.length
     const group=(pipeline,part,extra=[])=>device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:[
       {binding:0,resource:{buffer:parts[part].ub}},{binding:10,resource:{buffer:vb}},...extra]})
     oral=group(teeth,4,[{binding:11,resource:{buffer:vertices}}])
     lash=group(lashes,7)
     if(model.parts[6].pos.length===378)brow=group(brows,6)
   },
   get ready(){return !!oral},
   draw(pass){
     pass.setPipeline(teeth);pass.setBindGroup(0,oral);pass.setIndexBuffer(indices,'uint32');pass.drawIndexed(count)
     if(brow){pass.setPipeline(brows);pass.setBindGroup(0,brow);pass.draw(24,640)}
     pass.setPipeline(lashes);pass.setBindGroup(0,lash);pass.draw(30,600)
   }
 }
}
