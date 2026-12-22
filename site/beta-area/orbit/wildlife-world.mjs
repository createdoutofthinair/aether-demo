import {assetFetch as fetch} from './encrypted-assets.mjs'
import {crossing,spray} from './trout-splash.mjs'
import { settings, applyEdits } from './wildlife-data.mjs'
import { biomes } from './biomes.mjs'

// Chart coordinates are metres east and north. Each landmark is on a
// walkable approach, looking at the first animal rather than at its feet.
function site(id,name,zone,x,z,distance,pitch,yaw=0) {
  const {lon,lat}=biomes.find(b=>b.id===zone) ?? {lon:2.65,lat:-.145}
  return {id,name,lon,lat,x,z,walk:true,agl:1.73,pitch,yaw,distance}
}
export const habitats = {
  wolf:site('wolf','Wolf ridge','taiga',0,-753.9,5.4,-.14),
  fox:site('fox','Fox prairie','prairie',-193,-660.8,3.8,-.34),
  bear:site('bear','Bear glade','deciduous',877.5,739,6,-.215),
  rabbit:site('rabbit','Rabbit hollow','steppe',6,749.6,2.4,-.60),
  bird:site('bird','Mallard bend','river',-2329,-8934,7,.21,-2.36),
  fish:site('fish','Trout shallows','river',-2329,-8934,3.8,-.46,-2.36),
}
const sites=Object.values(habitats)
const PI=Math.PI, turn=PI*2, R=1650000
const clamp=(x,a,b)=>Math.max(a,Math.min(x,b))
const wrap=x=>Math.atan2(Math.sin(x),Math.cos(x))
const traits={
  // visual length, eye-line, stride speeds in m/s, alert radius, roaming radius
  wolf:[2,.58,1.65,4.7,4.1,29],
  fox:[1,.32,1.02,3.2,2.9,18],
  bear:[2.2,.8,.91,3.95,4.6,32],
  rabbit:[.44,.15,.44,1.95,1.9,9],
  bird:[.83,0,9,13,5,21],
  fish:[.47,0,.58,2,2,7]
}

// Maintain the same physical habitats on arrival from a neighbouring
// terrain chart. No traffic or resources for unrelated parts of the planet.
function center(site,s) {
  const lon=site.lon-s.lon, a=Math.cos(site.lat), b=Math.sin(site.lat)
  if(Math.abs(site.lat-s.lat)>.012 || Math.abs(wrap(lon))>.02)return null
  const dx=site.x+Math.sin(site.yaw)*site.distance
  const dz=site.z+Math.cos(site.yaw)*site.distance
  const x=(R*a-b*dz)*Math.sin(lon)+dx*Math.cos(lon)
  const z=(R*b+a*dz)*Math.cos(s.lat)-((R*a-b*dz)*Math.cos(lon)-dx*Math.sin(lon))*Math.sin(s.lat)
  if(Math.hypot(s.x-x,s.z-z)>145)return null
  return {x,z}
}

// All commands use local X/Z world headings. Idle, alert, walk and run
// resolve to the four authored clips for this species.
export function population(id,home,earth,opts) {
  const [length,height,walk,run,notice,radius]=traits[id]
  let seed=12757+id.charCodeAt(0),time=0
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
  const events=[]
  const animals=[]
  const free=(x,z)=>earth.elevation(x,z)>.06&&!earth.blocked(x,z)
  const onLand=id!=='bird'&&id!=='fish'
  const spacing=length*.8
  const count=clamp(opts.count|0,0,36)
  for(let i=0;i<count;i++){
    let x=home.x,z=home.z
    if(i&&onLand) {
      // The leading animals remain in the visitor's field of view.
      for(let j=0;j<64;j++){
        const d=(j===0 && i<4)?1:0
        x=home.x+(d?((i%2)?1:-1)*spacing*1.14:(random()-.5)*radius*1.24)
        z=home.z+(d?i*spacing*.84:(random()-.28)*radius*.96)
        if(free(x,z)&&animals.every(a=>Math.hypot(a.x-x,a.z-z)>spacing))break
        if(j===63)x=NaN
      }
    }
    if(!Number.isFinite(x))continue
    const heading=i?random()*turn:-.14
    animals.push({index:i,x,z,heading,goal:heading,phase:random(),bank:0,slope:0,depth:0,
      scale:(i?.82+random()*.23:1)*opts.size,state:i?'idle':'alert',
      wait:i?random()*4+1:3.8,panic:0,clock:0,fade:0})
  }
  function command(index,clip,seconds=4,heading) {
    if(!animals[index]||!['idle','alert','walk','run'].includes(clip)||!Number.isFinite(seconds))return false
    animals[index].order={clip,until:time+clamp(seconds,.1,60),heading}
    return true
  }
  function land(a,dt,player) {
    const dx=a.x-player.x,dz=a.z-player.z
    const distance=Math.hypot(dx,dz), range=notice*opts.response
    const separation=Math.hypot(home.x-a.x,home.z-a.z)
    a.wait-=dt
    a.panic=Math.max(0,a.panic-dt)
    if(a.order) {
      a.state=a.order.clip
      if(Number.isFinite(a.order.heading))a.goal=a.order.heading
      a.wait=0
    }else if(distance<range*.72 || a.panic>0) {
      // A proximity event propagates through the pack or warren.
      if(distance<range*.72) {
        a.panic=1.5+random()*.75
        if(id==='wolf'||id==='rabbit')for(const other of animals){
          if(Math.hypot(a.x-other.x,a.z-other.z)<range*2)
            other.panic=Math.max(other.panic,.85+other.phase*.6)
        }
      }
      a.state='run'
      a.goal=Math.atan2(dz,dx)+.36*Math.sin(a.phase*turn+time*2.7)
      a.wait=0
    }else if(distance<range) {
      a.state='alert'
      a.goal=Math.atan2(-dz,-dx)
      a.wait=0
    }else if(separation>radius*.85) {
      a.goal=Math.atan2(home.z-a.z,home.x-a.x)
      a.state='walk'
      a.wait=2
    }else if(a.wait<=0) {
      const leader=animals[0]
      const pack=id==='wolf'&&a!==leader
      if(pack&&Math.hypot(leader.x-a.x,leader.z-a.z)>6){
        a.state='walk'
        a.goal=Math.atan2(leader.z-a.z,leader.x-a.x)
      }else if(a.state==='walk') {
        a.state=random()<.35?'alert':'idle'
        a.goal=a.heading
      }else{
        a.state='walk'
        a.goal=pack?leader.heading+.28*(random()-.5):a.heading+(random()-.5)*3
      }
      a.wait=a.state==='walk'?1.7+random()*3.8:1.4+random()*4
    }
    const turnSpeed=(id==='bear'?1.05:id==='rabbit'?5.4:2.9)*dt
    a.heading+=clamp(wrap(a.goal-a.heading),-turnSpeed,turnSpeed)
    const velocity=(a.state==='run'?run:a.state==='walk'?walk:0)*a.scale
    if(velocity>0) {
      const step=velocity*dt
      const x=a.x+step*Math.cos(a.heading),z=a.z+step*Math.sin(a.heading)
      const collision=animals.find(b=>b!==a&&Math.hypot(b.x-x,b.z-z)<spacing*.86&&
        (b.x-a.x)*(x-a.x)+(b.z-a.z)*(z-a.z)>0)
      if(!collision && free(x,z)) {
        a.x=x; a.z=z
      }else{
        a.goal=collision?Math.atan2(a.z-collision.z,a.x-collision.x):a.heading+1.84
        a.wait=.85
        a.panic=0
        a.state='alert'
      }
    }
    if(a.lastX!==a.x||a.lastZ!==a.z||a.lastHeading!==a.heading){
      const offset=length*.21
      const x=Math.cos(a.heading)*offset,z=Math.sin(a.heading)*offset
      const fore=earth.elevation(a.x+x,a.z+z), hind=earth.elevation(a.x-x,a.z-z)
      a.slope=clamp((fore-hind)/(2*offset),-.45,.45)
      a.y=(fore+hind)*.5
      a.lastX=a.x;a.lastZ=a.z;a.lastHeading=a.heading
    }
  }
  // The school follows the diagonal of the channel. The river surface
  // is already shaded by the terrain pass; fish use its measured depth.
  function swim(a,dt,player) {
    const i=a.index
    const threat=Math.hypot(a.x-player.x,a.z-player.z)<notice*opts.response
    const forced=a.order?.clip
    const speed=forced==='idle'?.12:forced==='run'||(!forced&&threat)?run:walk
    a.path=(a.path??0)+dt*speed
    const theta=a.path/2.1+(i%6)*.81+Math.floor(i/6)*.37+(i?.34*Math.sin(1.63*i+.41*time):0)
    const cross=2.1*Math.sin(theta)
    const inland=(i%6)*.57+Math.floor(i/6)*.68+.46*(1-Math.cos(theta))
      +(i?.22*Math.cos(i*3.1+time*.76):0)
    const offset=Math.SQRT1_2
    a.x=home.x+(cross-inland)*offset
    a.z=home.z-(cross+inland)*offset
    const k=2.1*Math.cos(theta),r=.46*Math.sin(theta)
    a.heading=Math.atan2(-k-r,k-r)
    let depth=Math.min(earth.riverDepth(a.x,a.z)*.65,.115+.06*a.phase+.025*Math.cos(theta))
    // Individual feeding rises, followed by short ballistic breaches.
    const u=((time+3.4*i+1.25)%(7+i%4)-1.9)*1.23
    const jump=u>0&&u<1&&!forced
    if(jump)depth-=2.84*u*(1-u)
    crossing(events,a,a.x,a.z,depth,time,dt,earth)
    a.depth=depth
    a.slope=jump?(1-2*u)*1.54:0
    a.y=earth.elevation(a.x,a.z)-depth
    a.state=forced??(jump||threat?'run':Math.abs(k)<.64?'alert':'walk')
  }
  // Two staggered arms with a phase lag, banking on tighter turns.
  function fly(a,dt,player) {
    const i=a.index, row=Math.ceil(i/2)%6, side=i%2?1:-1
    const leader=animals[0]
    if(i===0){
      const alarm=Math.hypot(leader.x-player.x,leader.z-player.z)<notice*opts.response
      leader.lift=clamp((leader.lift??0)+(alarm?dt:-dt*.26),0,1.6)
      const speed=a.order?.clip==='run'?run:walk+leader.lift*1.5
      leader.angle=(leader.angle??.075)+speed*dt/16
    }
    const t=leader.angle-row*.11-Math.floor(i/11)*1.67
    const radius=16+row*side*1.13
    const cross=radius*Math.sin(t),inland=16-radius*Math.cos(t)
    a.x=home.x+(cross-inland)*Math.SQRT1_2
    a.z=home.z-(cross+inland)*Math.SQRT1_2
    a.heading=-PI*.25-t
    const c=1.3*time+a.phase*turn
    a.y=earth.elevation(a.x,a.z)+3.42+leader.lift+.28*Math.sin(c)+row*.13+1.3*(1-Math.cos(t))
    a.bank=-.24-.17*Math.sin(t)
    a.slope=.065*Math.sin(t)
    a.state=a.order?.clip??(leader.lift>.12?'run':Math.cos(t)>.7?'walk':Math.sin(t)>.62?'alert':'idle')
  }
  function tick(dt,player) {
    time+=dt
    while(events.length&&time-events[0].start>1.6)events.shift()
    for(const a of animals){
      if(a.order&&time>=a.order.until) a.order=null
      if(onLand)land(a,dt,player)
      else if(id==='bird')fly(a,dt,player)
      else swim(a,dt,player)
      if(a.state!==a.clip){
        a.previous=a.clip
        a.previousTime=a.clock
        a.clip=a.state
        a.clock=0;a.fade=0
      }
      a.clock+=dt;a.fade+=dt
      const scale=(R+a.y)/Math.hypot(R,a.x,a.z)
      a.wx=a.x*scale;a.wy=(scale-1)*R;a.wz=a.z*scale
    }
  }
  return {id,events,now:()=>time,animals,tick,command,length,height,speed:opts.speed}
}

const shader=`
struct SprayOut { @builtin(position) clip:vec4f, @location(0) uv:vec2f, @location(1) tint:vec4f }
@vertex fn splashVertex(@builtin(vertex_index) i:u32,@location(0) center:vec4f,@location(1) style:vec4f)->SprayOut{
 let uv=vec2f(f32(i&1u),f32(i>>1u))*2.-1.;
 let rim=vec3f(.28,.50,.53);
 let rgb=mix(vec3f(.79,1.03,1.15),rim,style.w)*style.z;
 return SprayOut(vec4f(center.xy+uv*vec2f(center.w,style.x),center.z,1.),uv,vec4f(rgb,style.y));
}
@fragment fn splashColor(i:SprayOut)->@location(0) vec4f{
 let r2=dot(i.uv,i.uv);
 let spec=pow(max(0.,1.-length(i.uv-vec2f(-.22,.34))),5.);
 let edge=smoothstep(.32,.85,r2);
 return vec4f(i.tint.rgb*(.54+.59*edge+3.1*spec),i.tint.a*(.46+.45*edge+spec)*(1.-smoothstep(.62,1.,r2)));
}

@group(0) @binding(0) var<uniform> cam:array<vec4f,18>;
@group(0) @binding(1) var<storage,read> poses:array<mat4x4f>;
@group(0) @binding(2) var coat:texture_2d<f32>;
@group(0) @binding(3) var linearCoat:sampler;

struct Out {
  @builtin(position) clip:vec4f,
  @location(0) uv:vec2f,
  @location(1) normal:vec3f,
  @location(2) rel:vec3f,
  @location(3) submersion:f32,
}
fn skin(j:vec4u,w:vec4f,b:u32)->mat4x4f{
  return poses[b+j.x]*w.x+poses[b+j.y]*w.y+poses[b+j.z]*w.z+poses[b+j.w]*w.w;
}
fn project(p:vec3f,sub:f32)->vec4f{
  let d=dot(p,cam[3].xyz);
  let a=cam[6].w; let b=cam[7].w;
  // River shading is opaque. Test at the surface intersection of the
  // underwater ray and retain the actual projected silhouette.
  let bias=select(0.,(sub+.045)/max(.21,-normalize(p).y),sub>-.02);
  let z=max(a,d-bias);
  return vec4f(dot(p,cam[1].xyz)/(cam[0].w*cam[1].w),dot(p,cam[2].xyz)/cam[0].w,(b-z)*a/(b-a)*d/z,d);
}
fn orientation(heading:f32,slope:f32,bank:f32)->mat3x3f{
  let f=normalize(vec3f(cos(heading),slope,sin(heading)));
  let s=normalize(cross(f,vec3f(0,1,0)));
  let u=cross(s,f);
  return mat3x3f(f,cos(bank)*u+sin(bank)*s,cos(bank)*s-sin(bank)*u);
}
@vertex fn animal(@location(0) pos:vec3f,@location(1) normal:vec3f,@location(2) uv:vec2f,
 @location(3) joints:vec4f,@location(4) weights:vec4f,@location(5) place:vec4f,
 @location(6) motion:vec4f,@location(7) tilt:vec4f)->Out{
  let j=vec4u(joints);
  let m=skin(j,weights,u32(motion.y))*(1.-motion.w)+skin(j,weights,u32(motion.z))*motion.w;
  let rot=orientation(motion.x,tilt.x,tilt.y);
  let delta=rot*(m*vec4f(pos,1)).xyz*place.w;
  let p=place.xyz+delta-cam[0].xyz;
  let sub=tilt.z-delta.y;
  return Out(project(p,sub),uv,rot*(m*vec4f(normal,0)).xyz,p,sub);
}
@fragment fn fur(i:Out)->@location(0) vec4f{
  let look=normalize(-i.rel);
  let n0=normalize(i.normal);
  let n=select(-n0,n0,dot(n0,look)>0.);
  let albedo=textureSample(coat,linearCoat,i.uv).rgb;
  let sun=cam[4].xyz;
  let daylight=smoothstep(-.19,.25,sun.y);
  let direct=max(0.,dot(n,sun))*cam[12].w;
  let light=vec3f(.32,.36,.4)*(.8+.2*n.y)*(.08+.92*daylight)+vec3f(1.35,1.23,1.04)*direct*daylight;
  let fresnel=pow(1.-clamp(dot(n,look),0.,1.),3.);
  let rim=vec3f(.09,.092,.10)*fresnel*daylight;
  let under=smoothstep(-.016,.057,i.submersion);
  let tint=mix(vec3f(1.),vec3f(.36,.86,.89),under);
  let c=albedo*light*tint+rim+vec3f(.002,.033,.036)*under;
  return vec4f(c,1.-under*(.21+clamp(i.submersion,0.,.35)));
}
struct Footprint { @builtin(position) pos:vec4f, @location(0) q:vec2f }
@vertex fn contact(@builtin(vertex_index) v:u32,@location(5) place:vec4f,@location(6) motion:vec4f,@location(7) tilt:vec4f)->Footprint{
  let q=vec2f(f32(v&1u),f32((v>>1u)&1u))*2.-1.;
  let rot=orientation(motion.x,tilt.x,0.);
  let p=place.xyz-cam[0].xyz+vec3f(0.,.025,0.)+rot*vec3f(q.x*.47,0.,q.y*.20)*place.w*tilt.w;
  return Footprint(project(p,-10.),q);
}
@fragment fn occlusion(i:Footprint)->@location(0) vec4f{
  let k=1.-smoothstep(.0,1.,dot(i.q,i.q));
  return vec4f(.005,.008,.01,.46*k*k);
}`

const modelAttributes=[0,12,24,32,48].map((offset,i)=>({
  offset,shaderLocation:i,format:['float32x3','float32x3','float32x2','float32x4','float32x4'][i]
}))
const instanceLayout={arrayStride:48,stepMode:'instance',
  attributes:[0,16,32].map((offset,i)=>({offset,shaderLocation:5+i,format:'float32x4'}))}

export function wildlifeRenderer(device,camera,format,depthStencil,earth){
  const U=GPUBufferUsage
  const meshCache=new Map(), active=new Map()
  let splashPass,splashBuffer,particles,used=0
  let pipeline, shadow, shadowGroup, compiling
  function buffer(data,usage){
    const value=device.createBuffer({size:Math.ceil(data.byteLength/4)*4,usage:usage|U.COPY_DST})
    if(data.byteLength%4){
      const aligned=new Uint8Array(value.size)
      aligned.set(new Uint8Array(data.buffer,data.byteOffset,data.byteLength))
      device.queue.writeBuffer(value,0,aligned)
    }else device.queue.writeBuffer(value,0,data)
    return value
  }
  async function prepare(){
    const module=device.createShaderModule({code:shader,label:'Wildlife • skin and contact'})
    const targets=[{format,blend:{color:{srcFactor:'src-alpha',dstFactor:'one-minus-src-alpha'},
      alpha:{srcFactor:'one',dstFactor:'one-minus-src-alpha'}}}]
    const build=(vertex,fragment,buffers,primitive,depth)=>device.createRenderPipelineAsync({
      layout:'auto',depthStencil:depth,vertex:{module,entryPoint:vertex,buffers},primitive,
      fragment:{module,entryPoint:fragment,targets}
    })
    ;[splashPass,pipeline,shadow]=await Promise.all([
      build('splashVertex','splashColor',[{arrayStride:32,stepMode:'instance',attributes:[
        {shaderLocation:0,offset:0,format:'float32x4'},{shaderLocation:1,offset:16,format:'float32x4'}
      ]}],{topology:'triangle-strip'},{...depthStencil,depthWriteEnabled:false}),
      build('animal','fur',[{arrayStride:64,attributes:modelAttributes},instanceLayout],{},depthStencil),
      build('contact','occlusion',[instanceLayout],{topology:'triangle-strip'},{...depthStencil,depthWriteEnabled:false})
    ])
    shadowGroup=device.createBindGroup({layout:shadow.getBindGroupLayout(0),entries:[{binding:0,resource:{buffer:camera}}]})
  }
  async function load(id){
    const read=async ext=>{
      const response=await fetch(id+'.'+ext)
      if(!response.ok)throw Error(id+'.'+ext+' HTTP '+response.status)
      return response
    }
    const [raw,blob]=await Promise.all([read('bin').then(r=>r.arrayBuffer()),read('jpg').then(r=>r.blob()),compiling??=prepare()])
    const meta=JSON.parse(new TextDecoder().decode(raw.slice(0,512)).split('\0')[0])
    await applyEdits(id,raw,meta)
    // The source atlas has five-pixel gutters. Stop at an eightfold
    // reduction to avoid merging UV islands. Only the studio needs 2K.
    let image=await createImageBitmap(blob,{resizeWidth:1024,resizeHeight:1024,resizeQuality:'high'})
    const texture=device.createTexture({
      size:[image.width,image.height],mipLevelCount:3,format:'rgba8unorm-srgb',
      usage:GPUTextureUsage.COPY_DST|GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.RENDER_ATTACHMENT})
    for(let mipLevel=0;mipLevel<3;mipLevel++){
      if(mipLevel>0){
        const prev=image
        image=await createImageBitmap(prev,{resizeWidth:prev.width/2,resizeHeight:prev.height/2,resizeQuality:'high'})
        prev.close()
      }
      device.queue.copyExternalImageToTexture({source:image},{texture,mipLevel},[image.width,image.height])
    }
    image.close()
    const start=512+meta.matrixBytes,end=start+meta.vertices*64
    const poses=buffer(new Uint8Array(raw,512,meta.matrixBytes),U.STORAGE)
    const vertices=buffer(new Uint8Array(raw,start,end-start),U.VERTEX)
    const indices=buffer(new Uint8Array(raw,end),U.INDEX)
    const instances=new Float32Array(36*12)
    const records=buffer(instances,U.VERTEX)
    const group=device.createBindGroup({
      layout:pipeline.getBindGroupLayout(0),
      entries:[{buffer:camera},{buffer:poses},texture.createView(),
        device.createSampler({magFilter:'linear',minFilter:'linear',mipmapFilter:'linear'})].map((resource,binding)=>({binding,resource}))
    })
    meshCache.set(id,{meta,vertices,indices,instances,records,group})
  }
  function update(s,p){
    used=0
    for(const site of sites) {
      const id=site.id,origin=s.agl<150?center(site,s):null
      if(!origin){active.delete(id);continue}
      const mesh=meshCache.get(id)
      if(!mesh){
        if(!meshCache.has(id)){
          meshCache.set(id,null)
          load(id).catch(error=>console.error('Wildlife asset unavailable:',id,error))
        }
        continue
      }
      let group=active.get(id)
      if(!group||group.visit!==s.deerVisit||group.last>s.time||group.lon!==s.lon||group.lat!==s.lat){
        group=population(id,origin,earth,settings(id))
        Object.assign(group,{visit:s.deerVisit,last:s.time,lon:s.lon,lat:s.lat,levels:[[],[],[]]})
        active.set(id,group)
      }
      const {levels,length,height}=group
      levels.forEach(a=>a.length=0)
      let dt=clamp(s.time-group.last,0,.25)*group.speed
      group.last=s.time
      const player=s.agl<6?s:{x:1e6,z:1e6}
      do {const step=Math.min(.05,dt);group.tick(step,player);dt-=step}while(dt>0)
      if(id==='fish'&&group.events.length){
        particles??=new Float32Array(8192*8)
        splashBuffer??=buffer(particles,U.VERTEX)
        spray(group,p,(x,y,z,rx,ry,opacity,light,dark)=>{
          if(used+8>particles.length)return
          particles[used++]=x;particles[used++]=y;particles[used++]=z;particles[used++]=rx
          particles[used++]=ry;particles[used++]=opacity;particles[used++]=light;particles[used++]=dark
        })
        if(used)device.queue.writeBuffer(splashBuffer,0,particles,0,used)
      }
      const visible=[]
      for(const a of group.animals) {
        const x=a.wx-p[0],y=a.wy+height*a.scale-p[1],z=a.wz-p[2]
        const dot=i=>x*p[i]+y*p[i+1]+z*p[i+2]
        const depth=dot(12),extent=length*a.scale
        if(depth< -extent||Math.abs(dot(4))>depth*p[3]*p[7]+extent||Math.abs(dot(8))>depth*p[3]+extent)continue
        a.distance=Math.hypot(x,y,z)
        a.pixels=extent/(p[55]*Math.max(1,a.distance))
        if(a.pixels>=5)visible.push(a)
      }
      visible.sort((a,b)=>a.distance-b.distance)
      for(const [i,a] of visible.entries()){
        a.level=i<4&&a.pixels>(a.level===0?78:103)?0:i<15&&a.pixels>(a.level===1?20:26)?1:2
        levels[a.level].push(a)
      }
      const {meta,instances,records}=mesh
      let index=0
      for(const a of levels.flat()){
        const frame=(clip,clock)=>clip.base+((clock/clip.duration+a.phase)%1)*clip.count
        const clip=meta.clips[a.clip]
        const f=frame(clip,a.clock)
        let first=Math.floor(f),second=clip.base+((first+1-clip.base)%clip.count),mix=f-first
        const transition=a.fade/(a.clip==='run'?.12:.25)
        if(transition<1&&a.previous){
          second=first
          first=Math.floor(frame(meta.clips[a.previous],a.previousTime))
          mix=transition*transition*(3-2*transition)
        }
        instances.set([a.wx,a.wy,a.wz,a.scale,a.heading,first*meta.bones,second*meta.bones,mix,
          a.slope,a.bank,id==='fish'?a.depth:-10,length],12*index++)
      }
      if(index)device.queue.writeBuffer(records,0,instances,0,index*12)
    }
  }
  function draw(pass){
    let calls=0
    for(const [id,group] of active){
      const count=group.levels.reduce((sum,list)=>sum+list.length,0)
      if(!count)continue
      const {meta,vertices,indices,records,group:binding}=meshCache.get(id)
      if(id!=='fish'&&id!=='bird'){
        pass.setPipeline(shadow);pass.setBindGroup(0,shadowGroup);pass.setVertexBuffer(0,records)
        pass.draw(4,count);calls++
      }
      pass.setPipeline(pipeline);pass.setBindGroup(0,binding)
      pass.setVertexBuffer(0,vertices);pass.setVertexBuffer(1,records);pass.setIndexBuffer(indices,'uint16')
      let base=0,offset=0
      group.levels.forEach((list,i)=>{
        if(list.length){pass.drawIndexed(meta.counts[i],list.length,offset,0,base);calls++}
        base+=list.length;offset+=meta.counts[i]
      })
    }
    if(used){
      pass.setPipeline(splashPass);pass.setVertexBuffer(0,splashBuffer)
      pass.draw(4,used/8);calls++
    }
    return calls
  }
  // Inspect or direct an individual in the current encounter from scripts.
  globalThis.wildlife=active
  return {update,draw,fish:()=>active.get("fish")}
}
