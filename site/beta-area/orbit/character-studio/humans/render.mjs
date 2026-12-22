import {expressionSurface} from './expression-surface.mjs?v=240'
import {calibration} from './emotions.mjs?v=240'
import {refineSkin} from './portrait-subdivision.mjs?v=238'
import {skinSource,sourceShader,sourceValues,portraitTone} from './skin-source.mjs'
const defaultSource=sourceValues()
import {makeDetail,detailValues} from './portrait-detail.mjs?v=239'
const neutralFringe=Array(16).fill(1)
const defaultFace=detailValues()
import {makeVellus} from './vellus.mjs?v=224'
import {skinUniforms,complexionShader,reliefTile} from './complexion.mjs?v=188'
const defaultSkin=skinUniforms()
import {lateralShader,skinToneTile} from './lateral-detail.mjs'
import {lidAnchors} from './lid-anchors.mjs'
import {signage} from './gravity-sign.mjs?v=3'
import {display} from '../studio-display.mjs'
import {course,paint} from './course.mjs'
import {poreTile,surfaceShader} from './surfaces.mjs?portraits=1&pigment=2&eye=193'
import {deform} from './model.mjs'
import {motionWeights,palette,sub,add,mul,unit,cross,dot} from './rig.mjs?motion=240'
export function frame(r,view,aspect,pose){
 const {yaw=0,pitch=0,zoom=1,pan=0,mode='Face'}=view
 const head=r.at['eye.L'],h=head[1]+.135
 const [height,z,span]=mode==='Face'?[head[1]-.061,head[2]-.046,.426]:mode==='Portrait'?[head[1]-.215,.105,.825]:[h*.495,.08,h*1.14]
 let center=[0,height+pan,z],d=span*2.35/zoom*Math.max(1,.74/aspect)
 if(mode==='Body'&&pose?.strideLift!=null&&!pose.course){
   center[1]+=pose.strideLift*.5
   d*=1.13+pose.strideLift/span
 }
 if(mode==='Eyes'){
   center=[0,head[1]+pan,head[2]+.012]
   if(pose){
     const M=palette(r,pose,{jaw:0,tongue:0},0),j=r.names.indexOf('head')*16
     center=center.map((v,k)=>center.reduce((a,x,i)=>a+x*M[j+4*i+k],M[j+12+k]))
   }
   d=.315/zoom*Math.max(1,.96/aspect)
 }
 if(mode==='Hands'&&pose){
   const key='finger3-1.R',j=16*r.names.indexOf(key)
   const M=palette(r,pose,{jaw:0,tongue:0},0)
   center=r.at[key].map((x,k)=>r.at[key].reduce((s,c,a)=>s+c*M[j+4*a+k],M[j+12+k]))
   center[1]+=pan
   d=.73/zoom*Math.max(1,.91/aspect)
 }
 if(pose?.course){
   const {y,z}=pose.course
   center=[pose.course.stage==="Ragdoll"?pose.root[0]:0,.86+y*.94+pan,z+.24]
   d=8.85/zoom*Math.max(1,.82/aspect)
 }
 const dir=[Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),Math.cos(yaw)*Math.cos(pitch)]
 const eye=add(center,mul(dir,d)),right=unit(cross([0,1,0],dir)),up=cross(dir,right)
 return {eye,dir,right,up,fov:4.7,aspect,center,course:pose?.course,mode,lighting:view.lighting}
}
export function geometry(model,core){
 const heap=new Float32Array(core.memory.buffer)
 const face=model.parts[0]
 const surface=expressionSurface(model,calibration(model))
 const eye=model.r.at['eye.L']
 // Sample both eyelid margins on the live morph stream. The cornea follows
 // gaze independently of these lids, including during blinks and squints.
 // Lift the cheek pad under the orbit, without moving the lid or lip edges.
 const pads=[[],[]]
 for(let j=0;j<face.v.length;j+=8){
   const x=face.v[j],y=(face.v[j+1]-eye[1])*1000,z=(face.v[j+2]-eye[2])*1000
   if(y> -10||y< -47||z< -12)continue
   const d=((Math.abs(x)*1000-Math.abs(eye[0])*1000-5)/23)**2+((y+27)/17)**2
   if(d<1)pads[x>0?0:1].push(j,(1-d)**2*Math.min(1,(z+12)/13))
 }
 const margins=lidAnchors(model).map(index=>8*index+1)
 let n=0
 const pieces=model.parts.map(p=>{
   const off=n
   n+=p.v.length/8
   if(n>core.capacity())throw Error('Recompile skin.cpp for more vertices')
   heap.set(p.skin,core.weights()/4+8*off)
   heap.set(p.v,core.input()/4+8*off)
   return {p,off}
 })
 // Damped inertia relative to animated anchors. The same sparse mask drives
 // the tail shell and its guide ribbons. Cloth only moves outside the body.
 const nodes=[]
 for(const {p,off} of pieces){
   const tail=p.targets.find(x=>x.key==='tail-sway'&&!x.offset)
   if(tail)tail.indices.forEach((v,i)=>nodes.push([8*(off+v),tail.delta[i*3]/.051,true]))
   if(p.name==='Uniform')for(let j=0;j<p.v.length;j+=8){
     const x=Math.abs(p.v[j]),y=p.v[j+1]/eye[1]
     const mask=Math.max(0,1-Math.abs(y-.59)*19,x>.21?1-Math.abs(y-.685)*15:0)
     if(mask>0)nodes.push([8*off+j,mask,false])
   }
 }
 const state=new Float32Array(nodes.length*9)
 let last=-1
 function settle(data,t){
   const dt=t-last,reset=last<0||dt<0||dt>.1
   last=t
   const steps=Math.ceil(dt*120),h=dt/steps
   for(let i=0;i<nodes.length;i++){
     const [j,w,hair]=nodes[i],rate=hair?18:32
     let lift=0
     for(let k=0;k<3;k++){
       const a=i*9+k,x=data[j+k]
       let d=state[a+3],v=state[a+6]
       if(reset||!Number.isFinite(state[a]+d+v)){d=0;v=0}
       else if(dt>0){
         d+=state[a]-x
         for(let m=0;m<steps;m++){
           v-=(rate*rate*d+1.45*rate*v+(hair&&k===1?2:0))*h
           d+=v*h
         }
       }
       state[a]=x;state[a+3]=d;state[a+6]=v
       if(hair)data[j+k]+=w*.018*Math.tanh(d*4)
       else lift+=d*data[j+3+k]
     }
     if(!hair){
       const depth=.003*w*(1+Math.tanh(22*lift))
       for(let k=0;k<3;k++)data[j+k]+=depth*data[j+3+k]
     }
   }
 }
 return (pose,f,t,interactive=false)=>{
   const matrices=palette(model.r,pose,f,t)
   // Convert avatar-local handedness once for left-handed scene cameras.
   // Reflect the full palette so normals, eye axes and shadow geometry agree.
   if(pose.mirrorAxis){
     const [x,z]=pose.mirrorAxis
     for(let i=0;i<matrices.length;i+=4){
       const w=matrices[i+3]
       const d=2*(x*(matrices[i]-w*pose.root[0])+z*(matrices[i+2]-w*pose.root[2]))
       matrices[i]-=x*d;matrices[i+2]-=z*d
     }
   }
   heap.set(matrices,core.palette()/4)
   const weights=motionWeights(f,pose)
   let drive=0
   for(const {p,off} of pieces)if(p.targets.length){
     const live=deform(p,weights)
     if(p===face)for(const [i,side] of ['left','right'].entries()){
       const lift=f.get('mouth-corner-puller-'+side)*(f.cheek??1)
       if(!lift)continue
       const pad=pads[i]
       for(let j=0;j<pad.length;j+=2){
         const k=pad[j],w=lift*pad[j+1]
         live[k+1]+=.0031*w;live[k+2]+=.0019*w
       }
     }
     if(p===face&&f.correctives!==false)drive=surface.correct(live,f)
     heap.set(live,core.input()/4+8*off)
   }
   if(!core.deform(0,n))throw Error('Invalid skin palette')
   const data=heap.subarray(core.output()/4,core.output()/4+n*8)
   if(interactive)settle(data,t)
   surface.normals(data,drive)
   const axes=name=>matrices.subarray(model.r.names.indexOf(name)*16,model.r.names.indexOf(name)*16+12)
   data.orientation=[...axes('eye.L'),...axes('eye.R'),...axes('head')]
   const amount=(...names)=>Math.min(1,Math.max(...names.map(f.get)))
   data.tension=[amount('eyebrows-up','eyebrows-extern-up','eyebrows-inner-up'),amount('eye-slit','mouth-corner-puller'),amount('eyebrows-down','nose-compression'),amount('mouth-corner-puller','mouth-elevation')]
   data.eyelids=f.get('eye-closure')
   data.margins=margins.map(j=>(face.live[j]-eye[1])*1000)
   return data
 }
}
export const lights={
 Studio:[[-.56,.63,.79],[1.18,1.08,.97],[.8,.47,-.51]],
 Daylight:[[.52,.62,.9],[1.02,1.1,1.26],[-.69,.55,-.58]],
 Sunset:[[-1,.29,.34],[1.67,.88,.53],[.68,.37,-.66]],
 Backlight:[[.68,.44,-.9],[1.42,1.16,.94],[-.93,.32,.5]]
}
// A single world-space light volume for the entire course. Fit the long
// texture axis to the projected runway, including both ends and overhead rigs.
export function courseShadow(vertices,lighting){
 const [key]=(lights[lighting]||lights.Studio)
 const z=unit(key),y=unit(cross(z,[0,0,1])),x=cross(y,z)
 let end=0,top=3
 for(let j=0;j<vertices.length;j+=8){
   end=Math.max(end,vertices[j+2])
   top=Math.max(top,vertices[j+1])
 }
 const centre=[0,(top+2)/2,(end-3.5)/2]
 const span=axis=>1.15*(Math.abs(axis[0])*5+Math.abs(axis[1])*(top+3)+Math.abs(axis[2])*(end+4.5))
 return {centre,width:span(x),height:span(y),depth:span(z)}
}
function materialMatch(id,pigment){
 const rgb=id===3?pigment?.iris:id===6?pigment?.brow:null
 const amount=pigment?.gain??1
 if(!Array.isArray(rgb)||rgb.length!==3||!rgb.every(Number.isFinite)||!Number.isFinite(amount)||amount<=0)return null
 const gain=Math.min(1,amount)
 const density=id===6&&Number.isFinite(pigment.density)?Math.min(1.12,Math.max(.84,pigment.density)):1
 return {colour:[...rgb.map(x=>Math.max(0,Math.min(.48,x))),gain],density:1+gain*(density-1)}
}
// The fitted nasal recess stores a linear RGB multiplier in glTF COLOR_0.
// Return the bytes unchanged so the GPU and fallback use the same gradient.
function skinColours({g,data,parts}){
 const index=g.meshes[0].primitives[0].attributes.COLOR_0
 if(index==null)return null
 const a=g.accessors[index],v=g.bufferViews[a?.bufferView]
 if(!v||a.componentType!==5121||a.type!=='VEC4'||!a.normalized||a.count!==parts[0].pos.length/3)return null
 const start=(v.byteOffset??0)+(a.byteOffset??0),stride=v.byteStride??4
 if(stride<4||start<0||start+stride*(a.count-1)+4>data.length)return null
 if(stride===4)return data.subarray(start,start+4*a.count)
 const rgb=new Uint8Array(4*a.count)
 for(let i=0,j=start;i<rgb.length;i+=4,j+=stride)rgb.set(data.subarray(j,j+4),i)
 return rgb
}
const unmatched=[0,0,0,0],legacySurface=new Float32Array(20)
const surfaceKeys=['pupilSize','irisSize','browDensity','hairDarkness','eyeFill','lipColour','stubble','skinSheen']
// Resolve material edits once per frame. A drag overrides the baked values
// without writing to the original GLB or allocating any new GPU resources.
function surfaceValues(saved,preview,mira,margins){
 if(!saved)return legacySurface
 const get=k=>{
   const v=preview?.[k]??saved[k]
   return Number.isFinite(v)?Math.max(-1,Math.min(1,v)):0
 }
 const edits=surfaceKeys.map(get),lids=['lidOpen','lidArc','lidTilt','lowerLid'].map(k=>
   get(k)*get(k==='lidTilt'?'bone':'tissue'))
 if(edits.every(x=>!x)&&lids.every(x=>!x))return legacySurface
 const gain=Math.min(1,Math.max(0,get('likeness')))
 return [...edits,gain,(mira?65.6:71)-4.4*get('mouthHeight'),get('upperLip'),get('lowerLip'),...lids,...margins]
}
function uniforms(cam,id,data,mira,portrait,eyeOffset,skinDetail,match,surface){
 const camera=[...cam.eye,id,...cam.dir,cam.fov,...cam.right,cam.aspect,...cam.up,cam.course?2:cam.mode==='Body'?1:0]
 if(!data)return new Float32Array(camera)
 const [key,tint,rim]=cam.inspection||lights[cam.lighting]||lights.Studio
 const field=cam.course&&cam.field
 const span=field?field.width:cam.mode==='Body'?4.8:cam.mode==='Portrait'?1.29:cam.mode==='Hands'?.73:.62
 // rim.w is padding. Its scalar controls skin detail or brow coverage,
 // depending on the material. All other draws receive the neutral value.
 const src=cam.sourceFX??defaultSource
 const fx=cam.faceFX??defaultFace
 const gain=id===5?(cam.edgeLight??0):id===0?skinDetail*(1+.12*(cam.photoMaterial?.[1]??0)):match?.density??1
 return new Float32Array([...camera,...data.orientation,mira,data.eyelids,portrait,eyeOffset,...unit(key),field?field.height:span,...tint,field?field.depth:cam.mode==="Body"?16:4,...(field?field.centre:cam.center),span,...unit(rim),gain,...data.margins,...data.tension,...(match?.colour??unmatched),...surface,cam.sideDetail??1,cam.fillScale??1,cam.hairShade??0,cam.hairTint??0,...(cam.complexion??defaultSkin).slice(0,11),cam.pixelHeight??1,...fx.slice(0,6),cam.oldFace?0:1,0,...fx.slice(6,16),cam.lashStart??0,cam.browStart??0,...src.slice(0,7),cam.roomStrength??1,src[7],src[8],cam.mapView||0,cam.lighting==='Reference'?1:0,...(id===5&&cam.rootTone?cam.rootTone:cam.baseTone||[0,0,0,0]),...fx.slice(16,20),...(cam.fringe||neutralFringe),...(cam.photoMaterial||[0,0,0,0])])
}
// Bake short roots in head-local millimetres. No UV seam at the temples.
function rootVolume(fit,rest,strength){
 const volume=new Uint8Array(96**3*4)
 if(!fit||!strength)return volume
 const g=fit.guides
 for(let k=0;k<fit.paths.length;k+=4){
   const j=fit.paths[k]*4,i=k*5
   if(j<0||!Number.isFinite(rest[j]))continue
   const x=rest[j],y=rest[j+1],z=rest[j+2]
   if(y< -47||z< -177||y<12&&z> -26||y<36&&z> -8)continue
   const front=Math.min(1,Math.max(0,(z+54)/44)),side=Math.min(1,Math.abs(x)/70)
   const a=x/2.5+48,b=(y+9*front+2)/2.5+32,c=(z-6*side)/2.5+76
   const r=2.8+1.5*Math.min(1,Math.max(0,(y-34)/27)),r2=r*r
   for(let h=Math.max(0,Math.floor(c-r));h<96&&h<c+r;h++)
   for(let v=Math.max(0,Math.floor(b-r));v<96&&v<b+r;v++)
   for(let u=Math.max(0,Math.floor(a-r));u<96&&u<a+r;u++){
     const d=((u-a)**2+(v-b)**2+(h-c)**2)/r2
     if(d>=1)continue
     const offset=4*(u+96*(v+96*h)),w=(1-d)**2,old=volume[offset+3]/255
     for(let q=0;q<3;q++)volume[offset+q]=Math.min(255,Math.round((volume[offset+q]*old+255*w*(.64*fit.mean[q]+.36*g[i+14+q]))/(old+w)))
     volume[offset+3]=Math.round(255*Math.min(1,old+(1-old)*w*.55*strength))
   }
 }
 return volume
}
const wgsl=`
override inWorld:bool=false;
struct Params {
 eye:vec4f,dir:vec4f,right:vec4f,up:vec4f,
 lx:vec4f,ly:vec4f,lz:vec4f,rx:vec4f,ry:vec4f,rz:vec4f,hx:vec4f,hy:vec4f,hz:vec4f,
 actor:vec4f,key:vec4f,keyColor:vec4f,focus:vec4f,rim:vec4f,margins:vec4f,tension:vec4f,pigment:vec4f,
 // pupil, iris, brows, hair / eye fill, lip tint, stubble, sheen / match, seam, lip heights
 features:vec4f,finish:vec4f,fit:vec4f,lids:vec4f,bindMargins:vec4f,side:vec4f,pores:vec4f,material:vec4f,motion:vec4f,eyes:vec4f,wet:vec4f,lash:vec4f,teeth:vec4f,gums:vec4f,source:vec4f,maps:vec4f,extra:vec4f,base:vec4f,hairControl:vec4f,fringe:array<vec4f,4>,photo:vec4f
}
@group(0) @binding(0) var<uniform> p:Params;
@group(0) @binding(1) var img:texture_2d<f32>;
@group(0) @binding(2) var samp:sampler;
@group(0) @binding(3) var detail:texture_2d<f32>;
@group(0) @binding(4) var shadow:texture_depth_2d;
@group(0) @binding(5) var compare:sampler_comparison;
@group(0) @binding(17) var rootsTex:texture_3d<f32>;
fn scalpBase(rgb:vec3f,r:vec3f,n:vec3f,mm:f32)->vec3f{
 let coord=(r*.4+vec3f(48.5,32.5,76.5))/96.;
 let root=textureSampleLevel(rootsTex,samp,clamp(coord,vec3f(.006),vec3f(.994)),0.);
 if(root.a<.004||any(coord<vec3f(0.))||any(coord>vec3f(1.))){return rgb;}
 let line=r.x+.33*r.z+1.2*sin(.24*r.y+.11*r.z);
 let fibre=sin(5.1*line+.53*sin(line*2.7))*(1.-smoothstep(.15,.64,mm));
 let grain=.15*sin(1.42*line+.21*r.y)+.17*fibre;
 let shade=pow(max(root.rgb,vec3f(.022)),vec3f(2.2))*exp2(p.side.z)*exp(p.side.w*vec3f(.44,.12,-.16));
 let base=shade*(.69+grain+.48*max(0.,dot(n,p.key.xyz)));
 return mix(rgb,base,.96*smoothstep(.03,1.,root.a+grain*.42));
}
${surfaceShader}
${lateralShader}
${complexionShader}
${sourceShader}
// UV pore gradients are zero-centred. The roughness signal has a neutral
// level of .21 after decoding. Keep its DC level as pore strength changes.
fn skinSignal(value:vec3f)->vec3f{
 if(p.rim.w==1.){return value;}
 return vec3f(value.xy*p.rim.w,.21+(value.z-.21)*p.rim.w);
}
// Rest derivatives are in mm, animated derivatives in m. The surface
// area ratio is independent of head rotation and perspective.
fn strain(q:vec3f,rx:vec3f,ry:vec3f,dx:vec3f,dy:vec3f)->f32{
 let area=length(cross(rx,ry));
 let ratio=length(cross(dx,dy))*1e6/max(area,.000001);
 let mask=p.actor.z*smoothstep(-42.,4.,q.z)*(1.-smoothstep(66.,92.,abs(q.y)));
 return mask*p.motion.z*p.rim.w*clamp(1.-ratio,-.32,.42)*smoothstep(.000001,.00001,area);
}
fn tension(pt:vec3f)->f32{
 let x=abs(pt.x);
 let y=pt.y;
 let side=sign(pt.x);
 let phase=.62*sin(.19*pt.x)+.33*sin(.43*pt.x+.9);
 let a=p.tension*p.rim.w;
 var line=0.;
 for(var j=0;j<3;j++){
   let k=f32(j);
   let dy=y-21.-6.4*k+.004*x*x+phase+.62*side;
   line+=a.x*region(vec2f(x-12.,dy),vec2f(30.-3.*k,.71+.1*k));
   let fan=y-1.+(x-44.)*(.46*k-.36)+.25*sin(.77*x);
   line+=a.y*region(vec2f(x-51.,fan),vec2f(6.,.59));
 }
 line+=a.z*region(vec2f(x-4.-.18*(y-14.)+.26*sin(y),y-13.),vec2f(.98,9.));
 let lip=mix(72.,65.,p.actor.x);
 let fold=x-17.+.47*(y+lip-22.)+.008*(y+lip-22.)*(y+lip-22.);
 line+=a.w*region(vec2f(fold,y+lip-9.),vec2f(1.48,15.));
 let arch=y-28.+.004*x*x+.48*phase;
 let eyeFold=y+10.-.015*(x-31.)*(x-31.)+.23*phase;
 let smile=x-27.+.34*(y+lip-4.)+.18*phase;
 var extra=.56*a.x*region(vec2f(x-16.,arch-3.1),vec2f(24.,.59));
 extra+=.67*a.y*region(vec2f(x-35.,eyeFold),vec2f(12.,.69));
 extra+=.51*a.y*region(vec2f(x-39.,eyeFold+2.6),vec2f(9.,.52));
 extra+=.77*a.w*region(vec2f(smile,y+lip-4.),vec2f(1.05,9.));
 extra+=.55*a.z*region(vec2f(x-7.+.22*(y-12.),y-12.),vec2f(.81,6.));
 return (line+p.motion.y*p.actor.z*(1.35*extra+.47*line))*smoothstep(-9.,11.,pt.z);
}

fn fromLight(pos:vec3f)->vec3f{
 let d=pos-p.focus.xyz;
 let z=p.key.xyz;
 var x=normalize(cross(vec3f(0.,1.,0.),z));
 if(p.up.w==2.){x=normalize(cross(cross(z,vec3f(0.,0.,1.)),z));}
 let y=cross(z,x);
 return vec3f(2.*vec2f(dot(d,x),dot(d,y))/vec2f(p.focus.w,p.key.w),.5-dot(d,z)/p.keyColor.w);
}
fn offsetMark(inst:u32)->vec3f{ return vec3f(0.,0.,select(0.,2.65*(f32(inst)-2.),inst>0u)); }
struct ShadowPoint {@builtin(position) clip:vec4f,@location(0) uv:vec2f}
@vertex fn lightVertex(@builtin(instance_index) inst:u32,@location(0) x:vec3f,@location(1) n:vec3f,@location(2) uv:vec2f,@location(3) rest:vec3f)->ShadowPoint{
 return ShadowPoint(vec4f(fromLight(reliefPosition(x,n,uv,rest)+offsetMark(inst)),1.),uv);
}
@fragment fn lightFragment(i:ShadowPoint){
 let a=textureSample(img,samp,i.uv).a;
 if(a<.37){discard;}
 // Thin fringe cutouts cast a softer, narrower shadow than solid hair.
 if(p.eye.w==5.&&p.rim.w>0.){
   if(a<.86){discard;}
 }
}
fn occlusion(pos:vec3f,n:vec3f)->f32{
 let dims=textureDimensions(shadow);
 let extent=vec2f(p.focus.w,p.key.w);
 let footprint=extent/vec2f(dims);
 let scale=max(footprint.x,footprint.y);
 let offset=scale*(1.25-abs(dot(n,p.key.xyz))*.71);
 let q=fromLight(pos+n*offset+p.key.xyz*(.00035+.32*scale));
 let uv=q.xy*vec2f(.5,-.5)+.5;
 let edge=max(abs(q.x),abs(q.y));
 if(edge>=1.||q.z<=0.||q.z>=1.){return 1.;}
 let fade=smoothstep(.92,.995,edge);
 let depth=q.z;
 let limit=vec2i(dims)-vec2i(1);
 let pixel=vec2i(uv*vec2f(dims));
 var gap=0.;
 // Estimate penumbra width from the gap between the receiving surface and
 // the blocker. Distant shadows soften while contact at the eyelid stays tight.
 for(var j=-1;j<=1;j++){
   for(var k=-1;k<=1;k++){
     let at=clamp(pixel+vec2i(j,k)*5,vec2i(0),limit);
     gap=max(gap,depth-textureLoad(shadow,at,0));
   }
 }
 // Fully exposed pixels need only one filtered depth test.
 if(gap<.00004){return mix(textureSampleCompareLevel(shadow,compare,uv,depth),1.,fade);}
 let spread=clamp(select(.39,1.05,p.up.w>0.)*gap*select(1.,p.keyColor.w/16.,p.up.w==2.)+scale*1.25,scale*1.25,scale*18.)/extent;
 var sum=0.;
 var offsetDir=vec2f(.71,.71);
 for(var i=0;i<16;i++){
   let tap=uv+spread*sqrt((f32(i)+.5)/16.)*offsetDir;
   sum+=textureSampleCompareLevel(shadow,compare,tap,depth);
   offsetDir=mat2x2f(-.73737,.67549,-.67549,-.73737)*offsetDir;
 }
 return mix(sum/16.,1.,fade);
}
struct V {@builtin(position) clip:vec4f,@location(0) w:vec3f,@location(1) n:vec3f,@location(2) uv:vec2f,@location(3) rest:vec3f,@location(4) skinColour:vec3f}
@vertex fn vs(@builtin(vertex_index) vertex:u32,@builtin(instance_index) inst:u32,@location(0) localPos:vec3f,@location(1) n:vec3f,@location(2) uv:vec2f,@location(3) rest:vec3f,@location(4) colour:vec4f)->V{
 let x=reliefPosition(localPos,n,uv,rest)+offsetMark(inst);
 if(p.eye.w==10. && p.up.w==1.){
   let corners=array<vec2f,6>(vec2f(-1.,-1.),vec2f(1.,-1.),vec2f(1.,1.),vec2f(-1.,-1.),vec2f(1.,1.),vec2f(-1.,1.));
   let a=corners[vertex%6u]*6.;
   let floorPos=vec3f(a.x,0.,a.y);
   let ray=floorPos-p.eye.xyz;
   let depth=-dot(ray,p.dir.xyz);
   return V(vec4f(dot(ray,p.right.xyz)*p.dir.w/p.right.w,dot(ray,p.up.xyz)*p.dir.w,depth-.025,depth),floorPos,vec3f(0.,1.,0.),vec2f(.0625,.5),vec3f(0.),vec3f(1.));
 }
 let d=x-p.eye.xyz;let z=-dot(d,p.dir.xyz);
 let clipZ=select(z-.025,(95000.-z)*.025/(95000.-.025),inWorld);
 return V(vec4f(dot(d,p.right.xyz)*p.dir.w/p.right.w,dot(d,p.up.xyz)*p.dir.w,clipZ,z),x,n,uv,rest,colour.rgb);
}
@fragment fn fs(i:V)->@location(0) vec4f{
 let id=i32(p.eye.w);
 let t=textureSample(img,samp,i.uv);
 let bump=textureSample(detail,samp,i.uv*select(1.,24.,id==0)).xyz*2.-1.;
 let pigment=(textureSample(detail,samp,i.uv*2.85).z-.61)*p.rim.w;
 let dx=dpdx(i.w);let dy=dpdy(i.w);let du=dpdx(i.uv);let dv=dpdy(i.uv);
 let footprint=1000.*max(length(dx),length(dy));
 let restDx=dpdx(i.rest);let restDy=dpdy(i.rest);
 if(id!=3 && t.a<select(.20,.05,id>=5)){discard;}
 let view=normalize(p.eye.xyz-i.w);
 let n0=normalize(i.n);
 let key=p.key.xyz;
 let rim=p.rim.xyz;
 let s=sign(du.x*dv.y-du.y*dv.x);
 let tangent=normalize(dx*dv.y-dy*du.y+vec3f(1e-14))*s;
 let bitangent=normalize(dy*du.x-dx*dv.x+vec3f(1e-14))*s;
 let vis=occlusion(i.w,n0);
 if(id==10){
   if(p.up.w==1.){
     let dist=length(i.w.xz);
     let shade=vec3f(.175,.235,.275);
     return vec4f(shade*(.46+.54*vis),1.);
   }
   let grid=abs(fract(i.w.xz*2.+.5)-.5);
   let seam=(1.-smoothstep(.0,.012,min(grid.x,grid.y)))*max(0.,n0.y);
   let glow=select(0.,.32,abs(i.uv.x-.4375)<.04);
   let light=.66+.24*n0.y+.2*sat(dot(n0,key))+.24*sat(dot(n0,rim));
   return vec4f(t.rgb*(light*(.48+.52*vis)+glow-.10*seam),1.);
 }
 let face=mat3x3f(p.hx.xyz,p.hy.xyz,p.hz.xyz);
 let albedo=pow(t.rgb,vec3f(2.2));
 var color=vec3f(0.);
 var coverage=1.;
 if(id==0){
   if(i.rest.z> -98. && i.uv.y>.85 && i.uv.x>.74){return vec4f(vec3f(.038,.011,.015)+t.rgb*.30,1.);}
   var furrow=0.;
   var slope=vec3f(0.);
   if(i.rest.z> -10. && abs(i.rest.y)<99. && footprint<1.6){
     furrow=tension(i.rest);
     let gradient=vec3f(tension(i.rest+vec3f(.42,0.,0.))-furrow,tension(i.rest+vec3f(0.,.42,0.))-furrow,0.);
     slope=face*gradient*.48*(1.-smoothstep(.55,1.6,footprint));
   }
   let squeeze=strain(i.rest,restDx,restDy,dx,dy);
   let skinMap=complexion(i.rest,n0,restDx,restDy,footprint);
   let side=sideSkin(i.rest,n0,restDx,restDy,footprint);
   let src=sourceSkin(t.rgb,i.uv,i.rest,du,dv);
   if(p.extra.z>0. && p.base.w>0.){return vec4f(src.debug,1.);}
   let pores=skinSignal(bump);
   let n=normalize(n0+tangent*src.normal.x+bitangent*src.normal.y+side.slope+(slope+skinMap.normal)*(1.+1.45*squeeze)+.19*(tangent*pores.x+bitangent*pores.y));
   let mottled=pow(src.rgb,vec3f(2.2))*side.tint*skinMap.colour*(1.-squeeze*vec3f(.047,.094,.103))*(vec3f(1.)+pigment*vec3f(.067,.097,.088));
   color=skinSurface(mottled*(1.-.22*furrow),i.rest,n0,n,view,key,rim,vis,pores.z+skinMap.gloss-src.rough,footprint,src.rgb.r);
   if(p.actor.z>.5 && abs(i.rest.y)<14. && i.rest.z>7.){color*=portraitLid(i.rest);}
   let fuzz=pow(1.-sat(dot(view,n0)),4.)*region(vec2f(abs(i.rest.x)-52.,i.rest.y+32.),vec2f(29.,51.));
   color+=vec3f(.96,.72,.54)*fuzz*(.19+.16*pigment)*sat(dot(n0,rim));
   color=scalpBase(color*i.skinColour,i.rest,n0,footprint);
 }else if(id==3){
   if(p.actor.z>.5){color=portraitEye(i.rest,view,key,vis,footprint);}
   else{color=eyeSurface(i.rest,view,key,vis,footprint);}
 }else if(id==5 || id==9){
   var axis=bitangent;
   if(id==5){
     let cap=i.rest-vec3f(0.,43.,-190.);
     let tail=i.rest.z< -159. && abs(i.rest.x)<45. && i.rest.y<41.;
     let fall=select(normalize(-cap+vec3f(.0001)),vec3f(0.,-1.,0.),tail);
     let flow=select(vec3f(.33,-.77,.18),fall,p.actor.x>.5)+vec3f(.55*p.photo.w,0.,0.);
     let d=face*flow;
     axis=normalize(d-dot(d,n0)*n0+vec3f(1e-5));
   }
   let groom=id==9;
   let grazing=pow(1.-sat(dot(view,n0)),3.);
   let hair=albedo*mix(1.,.51,smoothstep(145.,195.,-i.rest.z)*p.actor.x*select(0.,1.,p.side.z!=0.))*exp2(.7*p.photo.z+p.side.z)*exp(p.side.w*vec3f(.44,.12,-.16))*(1.+.27*grazing)*select(vec3f(.68,.6,.54),vec3f(1.2,1.08,.96),groom);
   color=hairSurface(hair,n0,axis,view,key,rim,vis,select(.55,1.,groom));
   if(id==5&&p.rim.w>0.){
     // The support mesh has a generic tangent. Keep directional highlights
     // on the photo-traced fibres to avoid a second stripe on the cap.
     let underlying=hair*(vec3f(.44,.40,.37)+p.keyColor.xyz*(.24+.98*sat(dot(n0,key)))*(.52+.48*vis));
     let line=i.rest.x*.85+i.rest.z*.46+1.6*sin(i.rest.y*.16);
     let strand=.13*sin(line*2.7)+.12*sin(line*5.4)*(1.-smoothstep(.15,.55,footprint));
     let base=pow(max(p.base.rgb,vec3f(.022)),vec3f(2.2))*exp2(p.side.z)*exp(p.side.w*vec3f(.44,.12,-.16));
     let foundation=base*(.74+strand+.46*sat(dot(n0,key)));
     let warm=smoothstep(.04,.19,t.r-t.g);
     color=mix(mix(color,underlying,.77),foundation,sat(p.base.w)*(.28+.55*warm));
   }
   if(p.features.w!=0.){
     // Deep pigment attenuates transmitted red more strongly, while
     // strands at grazing angles retain part of the reflected sky.
     let d=p.features.w;
     let tone=exp2(-d*vec3f(3.92,3.10,2.52));
     color*=mix(tone,vec3f(1.),.24*grazing*sat(d));
   }
   coverage=select(smoothstep(.04,.77,t.a),smoothstep(.035,.77,t.a)*.94,groom);
   if(id==5&&p.rim.w>0.){
     let boundary=1.-smoothstep(.28,.99,t.a);
     let outer=1.-smoothstep(.045,.46,abs(dot(view,n0)));
     let permeability=p.rim.w*max(boundary,.42*outer);
     coverage*=1.-.73*permeability;
     let transmitted=sat(-dot(view,key))*permeability;
     color+=sqrt(max(hair,vec3f(.001)))*p.keyColor.xyz*transmitted*.115;
   }
 }else{
   var n=n0;
   var spec=.022;
   var rough=34.;
   var base=albedo;
   if(id==1){
     n=normalize(n+.46*(bump.x*tangent+bump.y*cross(n,tangent)*s));
     let hardware=smoothstep(.47,.67,t.r)*(1.-smoothstep(.02,.13,abs(t.r-t.b)));
     rough=mix(13.,83.,hardware);
     spec=mix(.014,.092,hardware);
   }
   let l=dot(n,key);
   let edge=pow(1.-sat(dot(n,view)),3.);
   let diffuse=sat((l+.14)/1.14);
   var light=vec3f(.32,.384,.48)*(.9+.28*n.y)+1.08*p.keyColor.xyz*diffuse*(.18+.82*vis);
   light+=vec3f(.26,.64,.8)*sat(dot(n,rim))*.92;
   if(id==1){light+=vec3f(.25,.32,.34)*edge;}
   if(id==4){
     let enamel=smoothstep(.03,.34,t.g);
     let exposure=.21+.43*sat(dot(n,face[2]));
     light=mix(vec3f(.23,.14,.12),(.54*light+vec3f(.28))*exposure,enamel);
     spec=.022*enamel;rough=72.;
   }
   if(id==8){light*=.46;spec=.009;rough=47.;}
   if(id==6 || id==7){
     spec=.012;rough=47.;base=select(vec3f(.086,.042,.026),vec3f(.060,.033,.024),id==7);
     if(id==6 && p.pigment.w>0.){base=mix(base,p.pigment.rgb,p.pigment.w);}
     base*=.74+.48*t.a;
     coverage=smoothstep(.035,select(.75,.56,id==7),t.a);
     if(id==6 && p.pigment.w>0.){coverage=sat(coverage*p.rim.w*(.93+.18*p.photo.x));}
     if(id==6 && p.features.z!=0.){
       let density=p.features.z;
       coverage=sat(coverage+1.6*density*coverage*(1.-coverage)+min(0.,density)*coverage*.52);
       base*=exp2(-.84*density);
     }
     if(id==7 && p.fit.x>0.){
       // Respect the integrated coverage of the mip chain. Sharpening
       // its alpha produces thick triangular lashes at portrait distance.
       let lash=smoothstep(.025,.55,t.a)*select(1.09,.73,i.uv.y>.63);
       coverage=mix(coverage,sat(lash),p.fit.x);
       base*=1.-.27*p.fit.x;
     }
   }
   let intensity=spec*pow(sat(dot(n,normalize(key+view))),rough)*smoothstep(-.2,.35,l)*vis;
   color=base*light+vec3f(1.,.945,.84)*intensity;
   if(id<3){color+=vec3f(.25,.68,.9)*edge*sat(dot(rim,n))*.29;}
 }
 color=max(color,vec3f(0.));
 if(inWorld){
   if(coverage<.45){discard;}
   return vec4f(color*(.065+.935*p.maps.w)+albedo*sceneIrradiance(i.w,n0),2.);
 }
 color=color/(vec3f(1.)+.245*color);
 return vec4f(pow(color,vec3f(1./2.2)),coverage);
}`

export async function gpuRenderer(device,format,enableSkin=true,worldDepth=null,sceneLight='fn sceneIrradiance(point:vec3f,normal:vec3f)->vec3f{return vec3f(0.);}'){
 const samples=worldDepth||display.aa==="off"?1:4
 const constants={inWorld:!!worldDepth}
 const module=device.createShaderModule({code:wgsl+'\n'+sceneLight})
 const info=await module.getCompilationInfo()
 for(const e of info.messages)if(e.type==='error')throw Error(e.message+' at '+e.lineNum)
 const layout=[{arrayStride:32,attributes:['float32x3','float32x3','float32x2'].map((format,i)=>({format,shaderLocation:i,offset:i*12}))},
               {arrayStride:16,attributes:[{format:'float32x3',shaderLocation:3,offset:0},{format:'unorm8x4',shaderLocation:4,offset:12}]}]
 const pipeline=await device.createRenderPipelineAsync({
  layout:'auto',vertex:{module,entryPoint:'vs',buffers:layout,constants},
  fragment:{module,entryPoint:'fs',targets:[{format}],constants},primitive:{topology:'triangle-list'},
  depthStencil:worldDepth??{depthWriteEnabled:true,depthCompare:'less',format:'depth24plus'},multisample:{count:samples,alphaToCoverageEnabled:samples>1}
 })
 const shadowPass=await device.createRenderPipelineAsync({
  layout:'auto',vertex:{module,entryPoint:'lightVertex',buffers:layout},
  fragment:{module,entryPoint:'lightFragment',targets:[]},primitive:{topology:'triangle-list'},
  depthStencil:{depthWriteEnabled:true,depthCompare:'less',format:'depth24plus'}
 })
 const shade=device.createTexture({size:[4096,2048],format:'depth24plus',usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.TEXTURE_BINDING})
 const shadowMap=shade.createView()
 const compare=device.createSampler({compare:'less-equal',minFilter:'linear',magFilter:'linear'})
 const sampler=device.createSampler({minFilter:'linear',magFilter:'linear',mipmapFilter:'linear',maxAnisotropy:display.anisotropy,addressModeU:'repeat',addressModeV:'repeat'})
 const faceDetail=enableSkin?await makeDetail(device,wgsl,format,samples):null
 let groomPass
 if(enableSkin)try{
   const {makeGroom}=await import('./groom-gpu.mjs?v=236')
   groomPass=await makeGroom(device,wgsl,format,samples)
 }catch(e){console.warn('Groom unavailable',e)}
 const hairs=enableSkin?await makeVellus(device,wgsl,format,samples):null
 let skinPass=null
 if(enableSkin){
   try{
     const {makeSkin}=await import('./skin-lighting.mjs?v=236')
     skinPass=await makeSkin(device,wgsl,layout,format,samples,shadowMap,compare,sampler)
   }catch(e){console.warn('Skin lighting unavailable',e)}
 }
 // Generate the mip chain once on upload. A trilinear footprint keeps seams,
 // weave and skin detail stable while the character moves across the screen.
 const downsample=device.createShaderModule({code:`@group(0) @binding(0) var src:texture_2d<f32>;
 @group(0) @binding(1) var linear:sampler;
 @vertex fn vs(@builtin(vertex_index) i:u32)->@builtin(position) vec4f{
   let tri=array<vec2f,3>(vec2f(-1.,-1.),vec2f(3.,-1.),vec2f(-1.,3.));
   return vec4f(tri[i],0.,1.);
 }
 @fragment fn fs(@builtin(position) pos:vec4f)->@location(0) vec4f{
   return textureSampleLevel(src,linear,2.*pos.xy/vec2f(textureDimensions(src)),0.);
 }`})
 const reduce=await device.createRenderPipelineAsync({layout:'auto',vertex:{module:downsample,entryPoint:'vs'},fragment:{module:downsample,entryPoint:'fs',targets:[{format:'rgba8unorm'}]}})
 const linear=device.createSampler({magFilter:'linear',minFilter:'linear'})
 const create=(size,usage)=>device.createBuffer({size:(size+3)&~3,usage:usage|GPUBufferUsage.COPY_DST})
 let fields
 let refined,extraOffset
 const rootsTex=device.createTexture({dimension:'3d',size:[96,96,96],format:'rgba8unorm',usage:GPUTextureUsage.COPY_DST|GPUTextureUsage.TEXTURE_BINDING})
 let rootRest,lastFit=null,lastStrength=0
 let pieces=[],vb,bind,depth,color,mira,portrait,eyeOffset,portraitControls,bindMargins
   function uploadTexture(im,encoder){
     const mipLevelCount=1+Math.floor(Math.log2(Math.min(im.width,im.height)))
     const tex=device.createTexture({size:[im.width,im.height],mipLevelCount,format:'rgba8unorm',usage:GPUTextureUsage.COPY_DST|GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.RENDER_ATTACHMENT})
     device.queue.writeTexture({texture:tex},im.data,{bytesPerRow:4*im.width},[im.width,im.height])
     const mip=baseMipLevel=>tex.createView({baseMipLevel,mipLevelCount:1})
     for(let level=1;level<mipLevelCount;level++){
       const pass=encoder.beginRenderPass({colorAttachments:[{view:mip(level),loadOp:'clear',storeOp:'store',clearValue:[0,0,0,0]}]})
       const group=device.createBindGroup({layout:reduce.getBindGroupLayout(0),entries:[{binding:0,resource:mip(level-1)},{binding:1,resource:linear}]})
       pass.setPipeline(reduce);pass.setBindGroup(0,group);pass.draw(3);pass.end()
     }
     return tex
   }
 function load(model,textures,lane=course,index=0,boxes){
   fields=Object.fromEntries(Object.keys(lights).map(k=>[k,courseShadow(lane.v,k)]))
   lane=signage(lane,index,boxes)
   skinPass?.release()
   refined?.release()
   if(pieces[0]?.original)Object.assign(pieces[0],pieces[0].original)
   vb?.destroy();bind?.destroy()
   mira=model.r.at['eye.L'][1]<1.65?1:0
   portrait=model.g.asset.extras?.aetherPortrait?1:0
   eyeOffset=portrait?1000*model.r.at['eye.L'][0]:0
   for(const o of pieces){o.ub.destroy();o.ib.destroy();o.tex.destroy();o.photoTex?.destroy();o.bump?.destroy();o.relief?.destroy();o.bands?.destroy();o.response?.destroy();o.low?.destroy()}
   const encoder=device.createCommandEncoder()
   const upload=im=>uploadTexture(im,encoder)
   let start=0
   pieces=[...model.parts,lane].map((p,id)=>{
     const ub=create(720,GPUBufferUsage.UNIFORM),ib=create(p.ind.byteLength,GPUBufferUsage.INDEX)
     device.queue.writeBuffer(ib,0,p.ind)
     const tile=id===0?poreTile():null
     if(tile&&portrait){
       const tone=skinToneTile()
       for(let j=0;j<tone.length;j++)tile.data[j*4+3]=tone[j]
     }
     const tex=upload((p===lane?paint:textures[id])),bump=id===0?upload(tile):id===1&&textures.bump?upload(textures.bump):null
     const groupFor=(pass,resources)=>device.createBindGroup({layout:pass.getBindGroupLayout(0),entries:resources.map((resource,binding)=>({binding,resource}))})
     const input=[{buffer:ub},tex.createView(),sampler]
     const relief=id===0&&portrait?upload(reliefTile(textures[0])):null
     const maps=id===0&&enableSkin&&portrait?skinSource(textures[0],p,model.r.at['eye.L']):null
     const bands=maps?upload(maps.bands):null,response=maps?upload(maps.surface):null
     const heightEntry={binding:12,resource:(bands||tex).createView()}
     const resources=[...input,(bump||tex).createView(),shadowMap,compare]
     const entries=resources.map((resource,binding)=>({binding,resource}))
     entries.push({binding:17,resource:rootsTex.createView()},heightEntry,{binding:13,resource:(response||tex).createView()},{binding:9,resource:(relief||tex).createView()})
     const group=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries})
     const caster=device.createBindGroup({layout:shadowPass.getBindGroupLayout(0),entries:[...entries.slice(0,3),heightEntry]})
     const obj={rootsTex,id,ub,ib,tex,bump,relief,bands,response,tone:maps?[...maps.tone,1]:null,group,caster,count:p.count??p.ind.length,marks:p.marks,repeats:p.repeats,start}
     if(id===0&&portrait&&!maps)obj.tone=[...portraitTone(textures[0],p,model.r.at['eye.L']),0]
     if(id===5)obj.withPhoto=photoTex=>device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:entries.map(e=>e.binding===1?{binding:1,resource:photoTex.createView()}:e)})
     const coarse=model.g.meshes[id]?.extras?.coarseView
     if(coarse!==undefined){
       const entry=model.g.bufferViews[coarse]
       obj.low=create(entry.byteLength,GPUBufferUsage.INDEX)
       obj.lowCount=entry.byteLength/2
       device.queue.writeBuffer(obj.low,0,model.data.subarray(entry.byteOffset,entry.byteOffset+entry.byteLength))
     }
     start+=p.v.length/8
     return obj
   })
   device.queue.submit([encoder.finish()])
   extraOffset=start
   refined=portrait&&enableSkin?refineSkin(device,model.parts[0],start,model.r.at["eye.L"]):null
   pieces[0].original={ib:pieces[0].ib,count:pieces[0].count,indexType:'uint16'}
   vb=create((start+(refined?.count||0))*32,GPUBufferUsage.VERTEX|GPUBufferUsage.STORAGE)
   device.queue.writeBuffer(vb,start*32-lane.v.byteLength,lane.v)
   bind=create((start+(refined?.count||0))*16,GPUBufferUsage.VERTEX)
   faceDetail?.reset(portrait?model:null,pieces,vb)
   updateAnatomy(model)
 }
 // The fitter preserves topology, indices, textures, rig and course. A
 // comparison needs new bind positions and the optional material settings.
 let fringe,photoMaterial,optics
 function updateAnatomy(model){
   const metrics=model.g.asset.extras?.aetherAnatomy?.photoMaterial
   photoMaterial=Array.isArray(metrics)&&metrics.length===4&&metrics.every(v=>Number.isFinite(v)&&Math.abs(v)<=1)?metrics:null
   const eyes=model.g.asset.extras?.aetherAnatomy?.eyeMask?.eyes
   optics=null
   if(eyes?.length===2&&eyes.every(e=>Number.isFinite(e.radius)&&e.radius>4&&e.radius<7)&&Math.abs(eyes[0].radius-eyes[1].radius)<.65){
     const radius=(eyes[0].radius+eyes[1].radius)*.5
     const ratio=eyes.every(e=>Number.isFinite(e.ratio)&&e.ratio>.18&&e.ratio<.56)&&Math.abs(eyes[0].ratio-eyes[1].ratio)<.095?(eyes[0].ratio+eyes[1].ratio)*.5:0
     optics={radius,ratio}
   }
   const measured=model.g.asset.extras?.aetherAnatomy?.eyeMask?.rows?.flat?.()
   fringe=measured?.length===16&&measured.every(v=>Number.isFinite(v)&&v>=.5&&v<=1.6)?measured:neutralFringe
   const rest=new Float32Array(pieces.at(-1).start*4),origin=model.r.at['eye.L']
   const bytes=new Uint8Array(rest.buffer),colours=skinColours(model)
   // Reset to white on every refit, including comparison with the original.
   bytes.fill(255)
   const structure=enableSkin&&portrait?model.g.asset.extras?.aetherAnatomy?.structure:null
   const pigment=structure?.pigment
   portraitControls=structure?.version>=3?structure.controls:null
   bindMargins=portraitControls?lidAnchors(model).map(j=>1000*(model.parts[0].pos[3*j+1]-origin[1])):unmatched
   for(const p of pieces)p.match=materialMatch(p.id,pigment)
   for(const {start,id} of pieces){
     if(id===model.parts.length)break
     const positions=model.parts[id].pos
     for(let k=0,j=start*4;k<positions.length;k+=3,j+=4){
       rest[j]=positions[k]*1000
       rest[j+1]=(positions[k+1]-origin[1])*1000
       rest[j+2]=(positions[k+2]-origin[2])*1000
       if(id===0&&colours){
         const i=j*4+12
         bytes[i]=colours[j];bytes[i+1]=colours[j+1];bytes[i+2]=colours[j+2]
       }
     }
   }
   rootRest=rest;lastFit=undefined;device.queue.writeBuffer(bind,0,bytes)
   if(refined)device.queue.writeBuffer(bind,extraOffset*16,refined.rest(rest))
   hairs?.reset(portrait?model.parts[0]:null,rest,pieces[0].ub,vb)
 }
 function render(target,data,cam){
   if(worldDepth&&cam.renderHeight){
     const distance=Math.max(.01,Math.hypot(...sub(cam.eye,cam.center)))
     const pixels=.25*cam.renderHeight*cam.fov/(2*distance)
     const threshold=[108,82,60][cam.meshTier??2]
     worldDistant=pixels<threshold*(worldDistant?1.12:.88)
   }
   cam.baseTone=pieces[0]?.tone
   cam.field=fields[cam.lighting]||fields.Studio
   const {width,height}=target
   cam.pixelHeight=height
   cam.photoMaterial=cam.oldFace?null:photoMaterial
   cam.fringe=fringe
   cam.lashStart=pieces[7].start;cam.browStart=pieces[6].start
   const closeFace=portrait&&faceDetail?.ready&&!cam.oldFace&&cam.mode!=='Body'
   if(!worldDepth&&(!color||color.width!==width||color.height!==height)){
     color?.destroy();depth?.destroy()
     const make=f=>device.createTexture({size:[width,height],format:f,sampleCount:samples,usage:GPUTextureUsage.RENDER_ATTACHMENT})
     depth=make('depth24plus');color=make(format)
   }
   device.queue.writeBuffer(vb,0,data)
   const enc=device.createCommandEncoder()
   const groomOn=portrait&&groomPass?.prepare(enc,cam,height,vb,pieces[5])
   const fitRoots=groomOn?cam.groom.fit:null,strength=groomOn?(cam.groom.values[37]??1):0
   if(lastFit!==fitRoots||lastStrength!==strength){
     device.queue.writeTexture({texture:rootsTex},rootVolume(fitRoots,rootRest,strength),{bytesPerRow:384,rowsPerImage:96},[96,96,96])
     lastFit=fitRoots;lastStrength=strength
   }
   cam.rootTone=fitRoots?[...fitRoots.mean,strength]:null
   if(groomOn){
     const ctrl=cam.groom.values
     cam.edgeLight=ctrl[32]??.74
     const mean=cam.groom.fit.mean
     const cap=pieces[5],photo=cam.groom.fit.photo
     if(photo&&photo!==cap.photo){
       cap.photoTex?.destroy();cap.photo=photo
       cap.photoTex=uploadTexture(photo,enc);cap.photoGroup=cap.withPhoto(cap.photoTex)
     }
     cam.hairShade=Math.max(-2,Math.min(1.7,-ctrl[11]*1.3+ctrl[13]*1.45+ctrl[30]*Math.log2(Math.max(.04,mean[1])/.155)))
     cam.hairTint=ctrl[12]+ctrl[30]*Math.min(.62,Math.max(-.35,Math.log((mean[0]+.01)/(mean[2]+.01))-.28))
     const {offsets}=cam.groom.fit,first=pieces[5].start*8
     const shell=data.slice(first,first+offsets.length*8)
     for(let i=0;i<offsets.length;i++){
       const x=cam.groom.fit.positions[3*i],y=cam.groom.fit.positions[3*i+1],z=cam.groom.fit.positions[3*i+2]
       const edge=Math.max(0,Math.min(1,(z+.075)*12,(.093-y)*26))
       const contact=ctrl[34]??1
       const fade=1-contact*.87*edge
       const volume=cam.groom.fit.volume
       if(volume){
         const axes=data.orientation
         for(let j=0;j<3;j++)shell[8*i+j]+=fade*(ctrl[31]??1)*(axes[24+j]*volume[3*i]+axes[28+j]*volume[3*i+1]+axes[32+j]*volume[3*i+2])
       }
       const rise=(cam.groom.fit.fringe?.[i]??0)*(.95-.38*contact)+.001*edge*(ctrl[27]+ctrl[28]*Math.min(1,Math.abs(x)*15)+ctrl[29]*x*75)
       for(let j=0;j<3;j++)shell[8*i+j]+=shell[8*i+j+3]*(offsets[i]*fade*ctrl[4]+.003*Math.max(0,ctrl[4]-1))+rise*data.orientation[28+j]
     }
     device.queue.writeBuffer(vb,first*4,shell)
   }
   if(refined&&cam.mode!=='Body'&&cam.subdivision!==false&&!cam.oldFace){
     const level=cam.detailLevel||((cam.mode==='Face'||cam.mode==='Eyes')?2:1)
     const patch=refined.run(enc,vb,cam.flesh?.[0]>0?cam.flesh[9]:0,level)
     Object.assign(pieces[0],{ib:patch.ib,count:patch.length,indexType:'uint32'})
   }else Object.assign(pieces[0],pieces[0].original)
   const distant=cam.mode==='Body'&&Math.hypot(...sub(cam.eye,cam.center))>3.1
   function labels(pass,p){
     if(!p.marks)return
     const m=p.marks[cam.world||0]
     if(m.extra)pass.drawIndexed(m.extra,1,m.top,p.start)
     pass.drawIndexed(m.count,p.repeats,m.first,p.start,1)
   }
   const light=enc.beginRenderPass({colorAttachments:[],depthStencilAttachment:{view:shadowMap,depthLoadOp:'clear',depthClearValue:1,depthStoreOp:'store'}})
   light.setPipeline(shadowPass);light.setVertexBuffer(0,vb);light.setVertexBuffer(1,bind)
   const detail=enableSkin&&portrait&&Number.isFinite(cam.skinDetail)?Math.min(1.5,Math.max(0,cam.skinDetail)):1
   const surface=surfaceValues(portraitControls,cam.portraitControls,mira,bindMargins).slice()
   if(optics&&!cam.oldFace&&surface[8]>0){
     const adjust=(i,d)=>{surface[i]=Math.max(-1,Math.min(1,surface[i]+surface[8]*Math.max(-.32,Math.min(.32,d))))}
     adjust(1,(optics.radius-(mira?5.81:5.71))*.52)
     if(optics.ratio)adjust(0,(optics.ratio*optics.radius-(mira?1.42:1.48))*.65)
   }
   for(const p of pieces){
     device.queue.writeBuffer(p.ub,0,uniforms(cam,p.id,data,mira,portrait,eyeOffset,detail,p.match,surface))
     if((p.id===10&&!cam.course)||p.id===9||p.id===3||p.id===6||p.id===7||p.id===8)continue
     // A coarse cheek can project in front of the visible temple, leaving
     // a square of false shadow. Match the portrait skin in both passes.
     const coarse=(p.id!==0||!portrait||distant)&&p.low
     light.setBindGroup(0,p.caster);light.setIndexBuffer(coarse||p.ib,coarse?'uint16':p.indexType||'uint16');light.drawIndexed(coarse?p.lowCount:p.count,1,0,p.start);labels(light,p)
   }
   light.end()
   if(worldDepth){device.queue.submit([enc.finish()]);return}
   const skinOn=skinPass&&portrait&&cam.skin
   if(skinOn)skinPass.prepare(enc,pieces[0],vb,bind,width,height,cam,distant)
   else skinPass?.release()
   const pass=enc.beginRenderPass({colorAttachments:[{view:samples===1?target.createView():color.createView(),resolveTarget:samples===1?undefined:target.createView(),clearValue:[.12,.17,.21,1],loadOp:'clear',storeOp:samples===1?'store':'discard'}],depthStencilAttachment:{view:depth.createView(),depthLoadOp:'clear',depthClearValue:1,depthStoreOp:'discard'}})
   pass.setPipeline(pipeline);pass.setVertexBuffer(0,vb);pass.setVertexBuffer(1,bind)
   for(const p of pieces){
     if(closeFace&&(p.id===4||p.id===7))continue
     if(skinOn&&p.id===0){skinPass.draw(pass,p,distant);pass.setPipeline(pipeline);continue}
     if(p.id===10&&!cam.course){
       if(cam.mode==='Body'){pass.setBindGroup(0,p.group);pass.draw(6)}
       continue
     }
     if((distant||groomOn)&&p.id===9)continue
     const low=distant&&p.low
     pass.setBindGroup(0,groomOn&&p.id===5&&cam.groom.values[30]>0&&cam.groom.fit.photo&&p.photoGroup?p.photoGroup:p.group);pass.setIndexBuffer(low||p.ib,low?'uint16':p.indexType||'uint16');pass.drawIndexed(low?p.lowCount:p.count,1,0,p.start);labels(pass,p)
   }
   if(groomOn)groomPass.draw(pass)
   if(closeFace)faceDetail.draw(pass)
   if(portrait&&!distant&&cam.mode!=='Body'&&detail>0&&(cam.complexion??defaultSkin)[8]>0)hairs?.draw(pass,cam.flesh)
   pass.end();device.queue.submit([enc.finish()])
 }
 let worldDistant=false
 function drawWorld(pass,cast=false){
   if(!cast){pass.setPipeline(pipeline);pass.setVertexBuffer(1,bind)}
   pass.setVertexBuffer(0,vb)
   let count=0
   for(const piece of pieces){
     if(piece.id>=10||(cast&&piece.id>=6)||(worldDistant&&piece.id===9))continue
     if(!cast)pass.setBindGroup(0,piece.group)
     const low=worldDistant&&piece.low
     pass.setIndexBuffer(low||piece.ib,low?'uint16':piece.indexType||'uint16')
     pass.drawIndexed(low?piece.lowCount:piece.count,1,0,piece.start)
     count++
   }
   return count
 }
 return {load,render,drawWorld,get worldDistant(){return worldDistant},updateAnatomy,groomAvailable:!!groomPass,skinAvailable:!!skinPass}
}
export async function decode(model,read){
 const imgs=await Promise.all(model.parts.map(p=>read(p.tex)))
 const g=model.g,normal=g.materials[1].normalTexture?.index
 if(normal!==undefined){
   const v=g.bufferViews[g.images[g.textures[normal].source].bufferView]
   imgs.bump=await read(model.data.subarray(v.byteOffset,v.byteOffset+v.byteLength))
 }
 return imgs
}
export function software(canvas,core){
 const ctx=canvas.getContext('2d')
 const heap=new Uint8Array(core.memory.buffer)
 let draws=[],laneMesh=course,skin
 const touched=[]
 function load(model,textures,lane=course){
   laneMesh=lane
   skin=textures[0]
   touched.length=0
   let i=0,v=0,t=0
   draws=[...model.parts,lane].map((p,id)=>{
     const im=(p===lane?paint:textures[id])
     if(t+im.data.length>96*1024*1024||i+p.ind.length>480000)throw Error('Software viewport limit exceeded')
     heap.set(im.data,core.textures()+t)
     new Uint16Array(heap.buffer,core.indices()+i*2,p.ind.length).set(p.ind)
     const draw=[v,i,p.ind.length,t,im.width,im.height,id]
     t+=im.data.length;i+=p.ind.length;v+=p.v.length/8
     return draw
   })
   updateAnatomy(model)
 }
 // The software rasterizer samples a fixed RGBA atlas. Project only
 // triangles with non-white vertex colours into its private copy. Restore
 // touched texels from the decoded image before applying a different fit.
 function updateAnatomy(model){
   const {data,width:w,height:h}=skin,base=core.textures()
   for(const i of touched)for(let k=0;k<3;k++)heap[base+i+k]=data[i+k]
   touched.length=0
   const rgb=skinColours(model)
   if(!rgb)return
   const {uv,ind}=model.parts[0]
   const white=i=>rgb[i]===255&&rgb[i+1]===255&&rgb[i+2]===255
   for(let j=0;j<ind.length;j+=3){
     const a=4*ind[j],b=4*ind[j+1],c=4*ind[j+2]
     if(white(a)&&white(b)&&white(c))continue
     const ax=w*uv[a/2]-.5,ay=h*uv[a/2+1]-.5
     const bx=w*uv[b/2]-.5,by=h*uv[b/2+1]-.5
     const cx=w*uv[c/2]-.5,cy=h*uv[c/2+1]-.5
     const det=(by-cy)*(ax-cx)+(cx-bx)*(ay-cy)
     if(Math.abs(det)<1e-8)continue
     const x0=Math.max(0,Math.ceil(Math.min(ax,bx,cx))),x1=Math.min(w-1,Math.max(ax,bx,cx))
     const y0=Math.max(0,Math.ceil(Math.min(ay,by,cy))),y1=Math.min(h-1,Math.max(ay,by,cy))
     for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
       const u=((by-cy)*(x-cx)+(cx-bx)*(y-cy))/det
       const v=((cy-ay)*(x-cx)+(ax-cx)*(y-cy))/det,t=1-u-v
       if(Math.min(u,v,t)<-1e-6)continue
       const i=4*(y*w+x)
       touched.push(i)
       for(let k=0;k<3;k++){
         const gain=(u*rgb[a+k]+v*rgb[b+k]+t*rgb[c+k])/255
         heap[base+i+k]=Math.round(data[i+k]*Math.pow(Math.max(0,gain),1/2.2))
       }
     }
   }
 }
 function render(target,data,cam){
   const {width:w,height:h}=canvas
   const [key,tint,rim]=cam.inspection||lights[cam.lighting]||lights.Studio
   new Float32Array(heap.buffer,core.camera(),25).set([...uniforms(cam,0),...unit(key),...tint,...unit(rim)])
   if(cam.course)heap.set(new Uint8Array(laneMesh.v.buffer),core.output()+data.byteLength)
   if(!core.begin(w,h,(data.length+(cam.course?laneMesh.v.length:0))/8))return
   for(const args of draws)if(cam.course||args[6]!==10)core.draw(...args)
   ctx.putImageData(new ImageData(new Uint8ClampedArray(heap.buffer,core.surface(),4*w*h),w,h),0,0)
 }
 return {load,render,updateAnatomy}
}
