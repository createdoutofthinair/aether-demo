import {assetFetch as fetch} from './encrypted-assets.mjs'
import {applyEye,eyeOrbit} from './vr-math.mjs'
import {clarityFrame} from './clarity.mjs'
import {meadowBuffer,meadowFrame} from './meadow.mjs'
import {roadside} from './verge.mjs'
import {detailMask} from './detail.mjs'
import {cameraData} from './bodies.mjs'
import {cycleRenderer,riders} from './cycle.mjs'
import {timed,stage} from './startup.mjs'
import {useCanopyWeather} from './canopy-weather.mjs'
import {makeApproachMatch} from './approach-match.mjs'
import {terrainLayout as approachLayout} from './terrain-layout.mjs'
import {gridClearance,summitSamples,changedSamples,makeTerrainMorph,adaptivePlan,morphPlan,ringBytes,sameTerminalRing} from './terrain-morph.mjs'
import {makeRingMesh,ringPlan} from './terrain-rings.mjs'
import {renderView} from './render-views.mjs'
import {brushedMetal} from './emblem-metal.mjs'
import {deerRenderer} from './deer.mjs?wild=1'
import {wildlifeRenderer} from './wildlife-world.mjs'
import {planetMaterials,materialOptions} from './planet-materials.mjs'
import {studioShader} from './studio-rock.mjs'
import {graphicsOptions} from './graphics.mjs'
import {renderSize,makeUpscaler} from './upscale.mjs'
import {sharedLand} from './shared-land.mjs'
import {flightStream,nearGround,flightTreeMode} from './stream.mjs'
import {profiler} from './profiler.mjs'
import {uploadMesh} from './performance.mjs'
import {renderPlan,RIDGE,SHADOW,COVER,PLANTS,REFLECT,WATER_VISIBLE} from './render-plan.mjs'
import {makeTemporal} from './temporal.mjs'
import {makePages} from './pages.mjs'
import {terrainVisibility} from './visibility.mjs'
import {loadGround,loadStone} from './soil.mjs'
import {loadSea} from './ocean.mjs'
import {atmosphere,hdr} from './atmosphere.mjs'
import {nursery} from './botany.mjs'
import {axes,spaceCamera,meridianTurn} from './flight.mjs'
export const R=1650000
export const clamp=(a,b,c)=>Math.min(c,Math.max(a,b))
export const ease=k=>{const x=clamp(k,0,1);return x*x*(3-2*x)}
export function basis(lon,lat){
  const c=Math.cos(lon),s=Math.sin(lon),a=Math.cos(lat),b=Math.sin(lat)
  return [[s*a,b,c*a],[c,0,-s],[-s*b,a,-c*b]]
}
export function localToGlobal(lon,lat,x,z){
  const [o,e,n]=basis(lon,lat)
  const p=o.map((v,i)=>v*R+e[i]*x+n[i]*z)
  return [Math.atan2(p[0],p[2]),Math.atan2(p[1],Math.hypot(p[0],p[2]))]
}
// Minimal rotation from chart up to the radial at the eye. This removes
// the small but visible pitch/roll step on a 12.5 km origin crossing.
export function tangent(x,z){
  const inv=1/Math.hypot(R,x,z),u=x*inv,h=R*inv,v=z*inv
  return ([a,b,c])=>{
    const d=a*u+c*v,shift=b-d/(1+h)
    return [a+u*shift,b*h-d,c+v*shift]
  }
}
function horizontalFrame(lon,lat,x,z){
  const [o,e,n]=basis(lon,lat),tilt=tangent(x,z)
  return [[1,0,0],[0,0,1]].map(axis=>{
    const [a,b,c]=tilt(axis)
    return e.map((v,i)=>a*v+b*o[i]+c*n[i])
  })
}
export function recenter(s){
  // Translate by whole coarse cells so all the finer grids retain their
  // phase. Project back from the same surface point to preserve position.
  const snap=a=>Math.round(a/2048)*2048
  const [lon,lat]=localToGlobal(s.lon,s.lat,snap(s.x),snap(s.z))
  const [o,e,n]=basis(lon,lat),[p]=basis(...localToGlobal(s.lon,s.lat,s.x,s.z))
  const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
  const k=R/dot(p,o),x=k*dot(p,e),z=k*dot(p,n)
  const [,oldNorth]=horizontalFrame(s.lon,s.lat,s.x,s.z)
  const [east,north]=horizontalFrame(lon,lat,x,z)
  const turn=Math.atan2(dot(oldNorth,east),dot(oldNorth,north))
  Object.assign(s,{lon,lat,x,z,yaw:s.yaw+turn})
  const a=Math.sin(turn),b=Math.cos(turn)
  if(s.velocity){
    const [vx,,vz]=s.velocity
    s.velocity[0]=b*vx+a*vz
    s.velocity[2]=b*vz-a*vx
  }
  return turn
}
// Render the cube in a longer-lived tangent chart than movement uses.
// Reproject from the absolute footpoint, never accumulate camera deltas.
// Keep simulation, landing grids and replay data in their original chart.
export function cubeView(){
  let anchor
  return function project(s){
    if(s.agl<24000||s.agl>=190000){anchor=null;return s}
    if(!anchor)anchor={lon:s.lon,lat:s.lat}
    if(anchor.lon===s.lon&&anchor.lat===s.lat)return s
    const [o,e,n]=basis(anchor.lon,anchor.lat)
    const [p]=basis(...localToGlobal(s.lon,s.lat,s.x,s.z))
    const dot=a=>p[0]*a[0]+p[1]*a[1]+p[2]*a[2]
    const facing=dot(o)
    const x=R*dot(e)/facing,z=R*dot(n)/facing
    if(facing<=0||Math.hypot(x,z)>96000){
      anchor={lon:s.lon,lat:s.lat}
      return s
    }
    const pose={...anchor,x,z}
    pose.yaw=s.yaw+meridianTurn(s)-meridianTurn(pose)
    return pose
  }
}
export function setAnchor(earth,lon,lat){
  earth.anchor(Math.cos(lon),Math.sin(lon),Math.cos(lat),Math.sin(lat))
}
export function seedChart(world,s,frame){
  const {earth}=world,plan=frame.morph
  if(!frame.handoff||!earth.seedRing||!plan?.table||
     frame.samples?.byteLength!==plan.count*ringBytes)return
  const base=Math.round(Math.log2(plan.step*16))
  setAnchor(earth,s.lon,s.lat)
  earth.setTerrainFlags(s.terrainFlags??1)
  world.lon=s.lon;world.lat=s.lat;world.key=null
  for(let i=0;i<=plan.count;i++){
    const source=i===plan.count?frame.vertices.subarray(0,ringBytes):
      frame.samples.subarray(i*ringBytes,(i+1)*ringBytes)
    const ptr=earth.seedRing(base+i,plan.x>>i,plan.z>>i)
    new Uint8Array(earth.memory.buffer,ptr,ringBytes).set(source)
  }
}
const flightThreshold=s=>Math.min(145,Math.max(28,1.42*(14+.92*s.agl)))
// Filter ground speed in simulation seconds. Only the two existing resident
// layouts affect terrain jobs. Intermediate density never invalidates a tile.
export function flightVegetation(){
  let last,pressure=0,fast=false,recovery=0
  return (s,bypass=false)=>{
    if(bypass)return {fast:false,pressure:0,recovery:0}
    const speed=s.velocity?Math.hypot(s.velocity[0],s.velocity[2]):0
    const enabled=s.fastFlight!==false&&s.agl>=2&&s.agl<3200
    const target=enabled?ease((speed/flightThreshold(s)-.28)/1.22):0
    const reset=last==null||s.time<last||s.time-last>1
    const dt=reset?0:Math.min(.1,s.time-last)
    last=s.time
    if(reset){pressure=target;fast=false;recovery=0}
    const rate=target>pressure?2.8:.64
    pressure+=clamp(target-pressure,-rate*dt,rate*dt)
    const wasFast=fast
    fast=flightDetail(s)&&(fast||pressure>=.54)
    if(fast)pressure=Math.max(.54,pressure)
    // Only blend actual layout changes, never a cold start or replay seek.
    recovery=reset?0:fast!==wasFast?1:Math.max(0,recovery-dt/(fast ? .5:1.65))
    return {fast,pressure,recovery}
  }
}
// Ground speed, not camera rotation or vertical takeoff. Hysteresis keeps
// normal cruise and boost from repeatedly rebuilding each other's forests.
export function flightDetail(s,capture=false){
  if(capture||s.fastFlight===false||!s.velocity||s.agl<2||s.agl>=(s.cruiseLOD?3200:2900))return false
  const enter=flightThreshold(s)
  return Math.hypot(s.velocity[0],s.velocity[2])>enter*(s.cruiseLOD ? .79:1)
}
// The windscreen ends above 66%. Reflected scene samples reach 77%
// and unreflected translucent instrument glass ends just below 85%.
export function cockpitLimit(s,unmasked=false){
  if(!s.cockpitVisible||s.fastFlight===false||unmasked)return 1
  return s.deckLight ? .81 : .88
}
export function chooseLevels(s,low){
  const n=low?24:48,spacing=low?.125:.0625
  const base=clamp(Math.floor(Math.log2((low?s.agl:gridClearance(s))/(spacing*n*1.52)))+Number(!low&&!!s.cruiseLOD&&!(s.terrainFlags&18432)),0,16)
  const extent=Math.max(63000+s.agl*3,1.22*Math.sqrt(2*R*(s.agl+4600)))
  const far=clamp(Math.ceil(Math.log2(extent/(spacing*n))),base+1,19)
  return [base,far,n]
}
export function getMesh(world,s,low){
  const levels=chooseLevels(s,low)
  const mode=low?0:flightTreeMode(s)
  if(world.treeMode!==mode){
    world.treeMode=mode
    world.earth.setFastFlight?.(mode)
    world.key=null
  }
  const cell=(low?.25:.125)*(2**levels[0])
  const globalMesh=!!world.cubeSphere&&!low&&s.agl>=12000
  const spacingEnabled=s.smartSpacing!==false
  if(world.smartSpacing!==spacingEnabled){
    world.earth.setSmartSpacing?.(+spacingEnabled)
    world.smartSpacing=spacingEnabled
    world.key=null
  }
  const density=s.vegetation??100
  if(world.vegetation!==density){
    world.earth.setVegetation(density/100)
    world.vegetation=density
  }
  const flags=s.terrainFlags??1
  if(world.terrainFlags!==flags){
    world.earth.setTerrainFlags(flags)
    world.terrainFlags=flags
  }
  // This flag travels with both local builds and worker predictions.
  const enabled=!!(flags&0x200000)
  if(world.rockMode!==enabled || world.rockLon!==s.lon || world.rockLat!==s.lat){
    const f=weatherFrame(s.lon,s.lat)
    const plane=(start,k)=>[0,1,2,3].map(i=>{
      const a=f[start+i]+k*f[4+i]
      return i===3?a-Math.round(a/100000)*100000:a
    })
    world.earth.rockFrame?.(+enabled,...plane(0,.43),...plane(8,.36))
    world.rockMode=enabled;world.rockLon=s.lon;world.rockLat=s.lat
  }
  const key=[flags,density,globalMesh,s.lon,s.lat,...levels,Math.floor(s.x/cell),Math.floor(s.z/cell),s.agl<960?Math.floor(Math.log2(s.agl+1)*32):0].join('/')
  if(world.key===key&&world.pose[0]===s.x&&world.pose[1]===s.z&&world.pose[2]===s.agl)return false
  // The clipmap is in a curved chart. Centre both light maps on the
  // actual footpoint, including the radial drop near chart boundaries.
  const k=(R+s.floor)/Math.hypot(R,s.x,s.z)
  world.center=[k*s.x,(k-1)*R,k*s.z]
  world.pose=[s.x,s.z,s.agl]
  world.topologyChanged=globalMesh||world.key!==key
  if(!world.topologyChanged){
    world.earth.refit(s.x,s.z,s.agl)
    return true
  }
  if(world.lon!==s.lon||world.lat!==s.lat){
    setAnchor(world.earth,s.lon,s.lat)
    world.lon=s.lon;world.lat=s.lat
  }
  world.key=key
  world.vertexCount=globalMesh
    ?world.earth.buildFlight(s.x,s.z,s.agl,s.floor,...levels)
    :world.earth.build(s.x,s.z,s.agl,...levels)
  if(world.vertexCount<0)throw Error('Cube terrain exceeds the mesh budget')
  world.indexCount=world.earth.indexCount()
  return true
}
// Express each local point in the same planet-fixed 3D noise volume.
// Reanchoring the terrain, even across the meridian, leaves clouds in place.
const [zenith,east,north]=basis(2.638,-.112)
export function weatherFrame(lon,lat){
  const [up,e,n]=basis(lon,lat)
  return [east,zenith,north].flatMap((axis,i)=>{
    const dot=v=>axis[0]*v[0]+axis[1]*v[1]+axis[2]*v[2]
    return [dot(e),dot(up),dot(n),R*(dot(up)-(i===1?1:0))]
  })
}
// Keep all four effects neutral when the master switch is off.
export function lensOptions(s){
  return s.cinematic?[+!!s.bloom,+!!s.grade,+!!s.vignette,+!!s.grain]:[0,0,0,0]
}
// Constant fractional descent speed needs a log-height lighting ramp.
const orbitLight=h=>ease(Math.log(Math.max(6000,h)/6000)/Math.log(110000/6000))
export function optics(s){
  const fade=1-orbitLight(s.agl)
  return s.cinematic?[s.adapt?fade:0,s.flare?fade:0,s.scattering?fade:0,0]:[0,0,0,0]
}
// Project before snapping. A 4096 m cascade at 1024² has 4 m texels.
// Cache in blocks of eight texels and retain the prior block near a seam.
export function ridgeAnchor(center,east,north,light,previous){
  return [east,north,light].map((axis,i)=>{
    const projected=axis[0]*center[0]+axis[1]*center[1]+axis[2]*center[2]
    const snapped=Math.round(projected/32)*32
    return previous&&Math.abs(projected-previous[i])<20?previous[i]:snapped
  })
}
export function uniforms(s,width,height,center,earth,priorRidge){
  const {x,z,agl,floor,yaw,pitch}=s
  const [right,up,look]=axes(yaw,pitch,s.bank).map(tangent(x,z))
  const eyeHeight=floor+agl
  const k=(R+eyeHeight)/Math.hypot(R,x,z)
  const az=s.sun??-.88
  const high=s.sunSize?0:orbitLight(agl)
  const delta=-1.07564-az
  const angle=s.sunSize?az:az+high*Math.atan2(Math.sin(delta),Math.cos(delta))-ease((agl-12000)/12000)*meridianTurn(s)
  const el=s.sunSize?s.sunHeight:s.night?-.31:clamp(s.sunHeight??.49,.035,1.43)
  const altitude=el+high*((s.orbitElevation??el)-el)
  const sx=Math.sin(angle),sz=Math.cos(angle),sc=Math.cos(altitude),sv=Math.sin(altitude)
  const near=clamp(agl*.003,.025,1000),far=Math.max(95000+agl*9,1.35*Math.sqrt(2*R*(agl+4600)))
  const radius=clamp(agl*2.35,47,190)
  // Every terrain frequency repeats after 100 km. Reduce the planet
  // offset in double precision to keep centimetre-scale detail usable.
  const frame=weatherFrame(s.lon,s.lat)
  const wrap=v=>v-Math.round(v/100000)*100000
  const eye=[k*x,(k-1)*R+(s.bob||0),k*z]
  const turnLight=s.sunSize?v=>v:tangent(x*ease((agl-12000)/12000),z*ease((agl-12000)/12000))
  const light=turnLight([sx*sc,sv,sz*sc])
  const eastAxis=turnLight([sz,0,-sx]),northAxis=turnLight([-sx*sv,sc,-sz*sv])
  const disc=earth?earth.solarVisibility(x,z,...eye,...light):1
  return new Float32Array([
    ...eye,s.tan??.638,
    ...right,width/height,
    ...up,s.time,
    ...look,agl,
    ...light,Number(s.clouds),
    ...center,radius,
    ...eastAxis,near,
    ...northAxis,far,
    wrap(frame[3]+frame[7]*.43),wrap(frame[11]+frame[7]*.36),s.mist??1,s.exposure??1,
    ...frame,...ridgeAnchor(center,eastAxis,northAxis,light,priorRidge),disc,(s.windTime??0)*9.1,0,(s.windTime??0)*2.7,2*(s.tan??.638)/height])
}
// Unpopulated scenes still bind the shader's leaf and canopy texture slots.
// Zero-initialized textures mean no canopy occlusion, with no forest upload.
function emptyForest(device){
  const usage=GPUTextureUsage.TEXTURE_BINDING
  const leafView=device.createTexture({size:[1,1,1],format:'rgba8unorm',usage}).createView({dimension:'2d-array'})
  const coverView=device.createTexture({size:[1,1],format:'rg8unorm',usage}).createView()
  return {leafView,coverView,hiz:{active:false,clusters:0},depthReady:()=>false,ready:()=>false,
    draw:()=>0,profileOpaque:()=>0,submitted:()=>0,shadows:()=>0,update(){}}
}
export async function makeLandRenderer(device,format,earth,code,planet,orbit,{forest=true,pip=false,hq=null,structure=null}={}){
  // Studio shader hooks match multiline WGSL even on Windows checkouts.
  code=planet.shader+'\n'+planetMaterials(studioShader(code.replaceAll('\r\n','\n')))
  if(hq&&!structure){
    const [{offshore},{expedition}]=await Promise.all([import('./crescent/offshore.mjs'),import('./cargo/nerea.mjs')])
    const tower=await offshore(hq),yard=hq.expedition=expedition(earth,code)
    const campusFloor=hq.floor
    hq.floor=(s,x,z,walk)=>yard.base?.floor(s,x,z,walk)??campusFloor(s,x,z,walk)
    structure={
      shader:tower.shader,
      prepare(resources){yard.prepare(resources);return tower.prepare(resources)},
      update(s,p){tower.update(s);yard.update(s,p)},
      draw(pass,kind){return tower.draw(pass,kind)+yard.draw(pass,kind)}
    }
  }
  // Optional Studio structure uses the same camera, depth, sun, shadows and HDR pass.
  if(structure)code+='\n'+structure.shader
  const world={earth,cubeSphere:true}
  const mem=earth.memory.buffer
  device.pushErrorScope('validation')
  const module=device.createShaderModule({code,label:'Nerea • ground'})
  const errors=(await timed('groundShader',()=>module.getCompilationInfo())).messages.filter(m=>m.type==='error')
  if(errors.length)throw Error(errors.map(e=>e.lineNum+' '+e.message).join('\n'))
  const buf=(size,usage)=>device.createBuffer({size,usage:usage|GPUBufferUsage.COPY_DST})
  const camera=buf(320,GPUBufferUsage.UNIFORM)
  // Keep the entire vegetation path on the pixel-centre projection. The
  // terrain jitter would otherwise move blades, cutouts, LOD overlap and
  // the depth replay together every frame, even when the wind is still.
  const plantCamera=forest?buf(320,GPUBufferUsage.UNIFORM):null
  const vertex=buf(380000*48,GPUBufferUsage.VERTEX|GPUBufferUsage.STORAGE)
  const index=buf(1700000*4,GPUBufferUsage.INDEX|GPUBufferUsage.STORAGE)

  const textures=GPUTextureUsage.TEXTURE_BINDING
  const pattern=device.createTexture({size:[1024,1024],mipLevelCount:11,format:'rgba8unorm',usage:textures|GPUTextureUsage.COPY_DST})
  for(let n=1024,mipLevel=0,offset=earth.texturePtr();n>0;n>>=1,mipLevel++){
    device.queue.writeTexture({texture:pattern,mipLevel},new Uint8Array(mem,offset,n*n*4),{bytesPerRow:n*4},[n,n])
    offset+=n*n*4
  }
  const vapor=device.createTexture({size:[64,64,64],dimension:'3d',format:'rg8unorm',usage:textures|GPUTextureUsage.COPY_DST})
  device.queue.writeTexture({texture:vapor},new Uint8Array(mem,earth.vaporPtr(),64**3*2),{bytesPerRow:128,rowsPerImage:64},[64,64,64])
  const shadow=device.createTexture({size:[1536,1536],format:'depth32float',usage:textures|GPUTextureUsage.RENDER_ATTACHMENT})
  const ridges=device.createTexture({size:[1024,1024],format:'depth32float',usage:textures|GPUTextureUsage.RENDER_ATTACHMENT})
  const ridgeView=ridges.createView()
  const linear=device.createSampler({addressModeU:'repeat',addressModeV:'repeat',addressModeW:'repeat',minFilter:'linear',magFilter:'linear',mipmapFilter:'linear'})
  const compare=device.createSampler({compare:'greater-equal',minFilter:'linear',magFilter:'linear'})
  const buffers=[{arrayStride:48,attributes:[0,1,2].map(i=>({shaderLocation:i,offset:i*16,format:'float32x4'}))}]
  const depthStencil={format:'depth32float',depthWriteEnabled:true,depthCompare:'greater'}
  stage('Compiling terrain and lighting')
  const surface=Promise.all([
    device.createRenderPipelineAsync({layout:'auto',vertex:{module,entryPoint:'landVertex',buffers},
      fragment:{module,entryPoint:'landFragment',targets:[{format:hdr}]},depthStencil}),
    device.createRenderPipelineAsync({layout:'auto',vertex:{module,entryPoint:'skyVertex'},
      fragment:{module,entryPoint:'skyFragment',targets:[{format:hdr}]},depthStencil:{...depthStencil,depthWriteEnabled:false,depthCompare:'greater-equal'}}),
    device.createRenderPipelineAsync({layout:'auto',vertex:{module,entryPoint:'castShadow',buffers},
      depthStencil:{...depthStencil,depthBias:-1,depthBiasSlopeScale:-1.75}}),
    device.createRenderPipelineAsync({layout:'auto',vertex:{module,entryPoint:'castRidges',buffers},
      depthStencil:{...depthStencil,depthBias:-1,depthBiasSlopeScale:-1.15}})])
  const drawGravel=roadside(device,earth)
  const field=meadowBuffer(device),grassFrame=meadowFrame()
  const routes=buf(32768*16,GPUBufferUsage.STORAGE)
  const resources=[{buffer:camera},linear,pattern.createView(),shadow.createView(),compare]
  const group=(pipeline,n)=>device.createBindGroup({layout:pipeline.getBindGroupLayout(0),
    entries:resources.slice(0,n).map((resource,binding)=>({binding,resource}))})
  const mirrorJob=device.createRenderPipelineAsync({layout:'auto',
    vertex:{module,entryPoint:'mirrorVertex',buffers},
    fragment:{module,entryPoint:'mirrorFragment',targets:[{format:'rgba8unorm'}]},depthStencil})
  const reflection=device.createTexture({size:[672,384],format:'rgba8unorm',usage:textures|GPUTextureUsage.RENDER_ATTACHMENT})
  const mirrorDepth=device.createTexture({size:[672,384],format:'depth32float',usage:GPUTextureUsage.RENDER_ATTACHMENT})
  resources.push(null,reflection.createView(),vapor.createView())
  // The shadow, water, sky, atmosphere and vegetation pipelines share
  // inputs, but none needs a finished land pipeline to start compiling.
  const [[land,sky,cast,castRidges],mirror,visible,pages,[seaView,ground,stone],
    campus,drawPip,grove,air,temporal,upscaler]=await timed('renderResources',()=>Promise.all([
    surface,mirrorJob,terrainVisibility(device,camera,vertex,index),makePages(device),
    timed('materials',()=>Promise.all([loadSea(earth,device),loadGround(device),loadStone(earth,device)])),
    hq?import('./headquarters.mjs').then(m=>m.campusRenderer(device,hq,camera,hdr,depthStencil)):null,
    pip||hq?import('./pip.mjs').then(m=>m.makePip(device,camera,hdr,depthStencil,pattern,linear)):null,
    timed('forestRenderer',()=>forest?nursery(device,module,[{buffer:plantCamera},...resources.slice(1)],buffers,hdr,depthStencil,earth,ridgeView,planet,routes,field):emptyForest(device)),
    atmosphere(device,module,resources,format,ridgeView,planet),
    makeTemporal(device,module,camera),makeUpscaler(device,module,format,camera)]))
  if(structure)await structure.prepare({device,module,camera,hdr,depthStencil,shadow:resources[3],compare,ridgeView})
  const mirrorGroup=group(mirror,1)
  stage('Preparing terrain streaming')
  const wildlife=wildlifeRenderer(device,camera,hdr,depthStencil,earth)
  let drawRide
  const deer=deerRenderer(device,camera,hdr,depthStencil,earth)
  const offset=earth.riverAtlas()
  const words=new Int32Array(mem,offset+260*260*4,1)[0]
  const drainage=buf(words*4,GPUBufferUsage.STORAGE)
  device.queue.writeBuffer(drainage,0,new Int32Array(mem,offset,words))
  const portBytes=earth.portCount()*16
  const portBounds=buf(portBytes,GPUBufferUsage.STORAGE)
  let routeLon,routeLat
  const mirrorCamera=buf(320,GPUBufferUsage.UNIFORM)
  // The lens and cloud samplers stay independent of surface filtering.
  const impacts=buf(25*16,GPUBufferUsage.UNIFORM)
  const impulseData=new Float32Array(100)
  let hadWaves=false
  const brush=brushedMetal(device)
  const surfaceSet=sampler=>device.createBindGroup({layout:land.getBindGroupLayout(0),entries:[
    {binding:56,resource:{buffer:field}},
    {binding:5,resource:grove.leafView},
    {binding:48,resource:{buffer:impacts}},
    {binding:49,resource:brush},
    {binding:33,resource:{buffer:mirrorCamera}},
    {binding:26,resource:{buffer:routes}},
    {binding:23,resource:{buffer:portBounds}},
    {binding:22,resource:{buffer:drainage}},
    {binding:20,resource:pages.view},{binding:21,resource:{buffer:pages.table}},
    {binding:19,resource:stone},{binding:17,resource:ridgeView},{binding:18,resource:grove.coverView},{binding:15,resource:ground},{binding:14,resource:seaView},...[0,1,2,3,4,6,7].map(binding=>({binding,resource:binding===1?sampler:resources[binding]}))]})
  const surfaceGroup=surfaceSet(linear)
  const anisotropic=n=>surfaceSet(device.createSampler({addressModeU:'repeat',addressModeV:'repeat',addressModeW:'repeat',
    minFilter:'linear',magFilter:'linear',mipmapFilter:'linear',maxAnisotropy:n}))
  const filters=new Map([[1,surfaceGroup],...[2,4,8,16].map(n=>[n,anisotropic(n)])])
  const landWeather=device.createBindGroup({layout:land.getBindGroupLayout(1),
    entries:planet.entries.filter(({binding})=>[0,1,2,3,4,6,18].includes(binding))})
  const skyGroup=group(sky,3),shadowGroup=group(cast,1),ridgeGroup=group(castRidges,1)
  const error=await device.popErrorScope()
  if(error)throw Error(error.message)
  // Only compact worker messages after the compute pipeline is ready.
  const [rings,fit,match]=await timed('terrainPipelines',()=>Promise.all([
    makeRingMesh(device,index).catch(error=>{
      console.warn('Using WASM terrain indices',error)
      return null
    }),
    earth.fineTerrainPtr?makeTerrainMorph(device,vertex).catch(error=>{
      console.warn('Using WASM terrain vertices',error)
      return null
    }):null,
    makeApproachMatch(device,vertex).catch(error=>{
      console.warn('Using independent approach surfaces',error)
      return null
    })]))
  const morph=rings?fit:null
  const adaptive=!!(morph&&earth.useGpuFit)
  earth.useGpuFit?.(+adaptive)
  let inspection,loading,inspectionError
  function loadInspection(){
    loading=import('./debug-pass.mjs').then(({makeInspectionPass})=>
      makeInspectionPass(device,code,hdr,camera,linear,seaView,vertex,index,visible)
    ).then(pass=>{inspection=pass}).catch(e=>{
      inspectionError='Overlay unavailable'
      console.warn('Terrain inspection',e)
    })
  }
  let localMorph=null,residentRing=null
  let plan=renderPlan(),lastMaterials,lastSpacing
  const profile=profiler(device),stream=flightStream()
  const mirrorZ=mirrorDepth.createView()
  let sceneView,depthView
  let previous,localPose,waitingSince
  let depth,priorRidge,disc
  const project=cubeView(),vegetationLOD=flightVegetation()
  const clarity=clarityFrame()
  function render(target,s,capture=false,isolated=null){
    const lod=vegetationLOD(s,capture||!!isolated)
    s.cruiseLOD=lod.fast
    s.foliagePressure=lod.pressure
    s.foliageRecovery=lod.recovery
    const debug=!capture&&!isolated&&render.inspection
    if(debug){
      if(!loading)loadInspection()
      debug.status=inspectionError??(inspection?'Live':'Preparing overlay…')
    }
    const overlay=debug&&inspection
    const clip=s.cockpitClip=cockpitLimit(s,capture||!!isolated||!!debug)
    const start=performance.now()
    // HQ construction borrows the WASM scratch mesh once. Invalidate
    // only the local copy, never the independent worker revision.
    if(hq?.prepare(s)){world.key=null;localPose=null}
    const projected=isolated||capture?s:project(s)
    const original=projected===s?null:{lon:s.lon,lat:s.lat,x:s.x,z:s.z,yaw:s.yaw}
    if(original)Object.assign(s,projected)
    let restore=false
    try{
      const frame=isolated??stream(s,capture,localPose,s.agl>=24000?null:earth.elevation,previous?.revision,!!rings,adaptive?'adaptive':!!morph,recenter)
      restore=!!original&&!frame
      if(restore)world.lon=null
      return drawFrame(target,s,capture,isolated,frame,start,debug,overlay,clip)
    }finally{
      if(original)Object.assign(s,original)
      if(restore){
        setAnchor(earth,s.lon,s.lat)
        world.lon=world.key=null
      }
    }
  }
  function drawFrame(target,s,capture,isolated,frame,start,debug,overlay,clip){
    // Defer swap-chain acquisition on a worker miss. The last presented
    // image remains visible and the UI stays responsive during a cold build.
    const lazy=typeof target==='function'
    if(lazy&&!frame&&s.terrainPending&&previous){
      waitingSince??=start
      if(start-waitingSince<500)return null
    }
    s.terrainDelayMs=waitingSince==null?0:start-waitingSince
    waitingSince=undefined
    if(lazy)target=target()
    const [w,h]=renderSize(target.width,target.height,s,capture)
    const upscale=w!==target.width||h!==target.height
    s.sourceWidth=w;s.sourceHeight=h
    const returning=!frame&&!!previous
    if(returning)world.key=null
    const reuse=!frame&&!returning&&!capture&&s.streamTerrain&&nearGround(localPose,s)
    // The local studio can hold one mesh while the view moves. Keep all
    // ring offsets, morph inputs and inspection coordinates in that frame.
    const grid=s.studioSurface??s
    const dirty=frame?frame!==previous:!reuse&&getMesh(world,grid,false)
    if(!frame&&dirty){
      const {x,z,lon,lat,agl,vegetation,terrainFlags,time,floor}=grid
      localPose={x,z,lon,lat,agl,vegetation,terrainFlags,time,floor,smartSpacing:s.smartSpacing,cruiseLOD:s.cruiseLOD,flightTrees:s.flightTrees}
    }else if(frame)localPose=null
    const newTopology=frame&&previous?.revision!==frame.revision
    previous=frame
    const first=frame?.first??earth.firstDetailIndex()
    const total=frame?.indexCount??world.indexCount
    s.meshPath=frame?'Worker':'Local'
    s.meshChanged=dirty
    s.meshWaitMs=performance.now()-start
    s.snapshotKind=(frame?.shared?'Shared ':'')+(frame?.partial?'Refit':'Full')
    s.snapshotBytes=frame?.packedBytes??0
    s.meshMs=frame?.ms??(performance.now()-start)
    s.uploadBytes=0
    s.drawCalls=0
    if(routeLon!==s.lon||routeLat!==s.lat){
      device.queue.writeBuffer(routes,0,mem,earth.routeTable(),earth.routeRows()*16)
      routeLon=s.lon;routeLat=s.lat
    }
    const transferStart=frame?.handoff?performance.now():0
    if(dirty&&frame){
      if(frame.handoff){
        seedChart(world,s,frame)
        s.handoffMs={seed:performance.now()-transferStart}
      }
      if(newTopology)device.queue.writeBuffer(portBounds,0,frame.probes)
      const fineBytes=frame.morph?morph.prepare(frame.morph,frame.s,frame.samples,frame.summits):0
      const skipRing=frame.vertices.byteLength>=ringBytes&&frame.vertexOffset===frame.morph?.outputBytes&&
        sameTerminalRing(residentRing,frame.morph)?ringBytes:0
      if((hq||!structure||newTopology)&&frame.vertices.byteLength>skipRing)device.queue.writeBuffer(vertex,(frame.vertexOffset??0)+skipRing,frame.vertices.subarray(skipRing))
      residentRing=frame.morph
      if(frame.rocks?.byteLength)device.queue.writeBuffer(vertex,frame.tail,frame.rocks)
      if(newTopology){
        const offset=rings?.prepare(frame.rings??null)??0
        if(frame.indices.byteLength)device.queue.writeBuffer(index,offset,frame.indices)
      }
      s.uploadBytes=frame.vertices.byteLength-skipRing+fineBytes+(frame.rocks?.byteLength??0)
      frame.release?.()
      if(frame.handoff)s.handoffMs.upload=performance.now()-transferStart-s.handoffMs.seed
    }else if(dirty){
      if(world.topologyChanged)device.queue.writeBuffer(portBounds,0,mem,earth.portProbes(),portBytes)
      if(world.topologyChanged&&morph){
        const levels=chooseLevels(grid,false)
        localMorph=adaptive?adaptivePlan(grid,levels,earth):morphPlan(grid,ringPlan(grid,levels,first),levels[0])
      }
      if(localMorph){
        const bytes=localMorph.outputBytes??localMorph.count*ringBytes
        const samples=world.topologyChanged?new Uint8Array(mem,earth.fineTerrainPtr(),localMorph.count*ringBytes):null
        const heights=samples?summitSamples(earth,localMorph,changedSamples(residentRing,localMorph)):null
        const fineBytes=morph.prepare(localMorph,grid,samples,heights)
        const end=(world.topologyChanged?world.vertexCount:earth.morphEnd())*48
        const tail=(world.topologyChanged?world.vertexCount:earth.rockStart())*48
        const rockBytes=world.vertexCount*48-tail
        const offset=bytes+(end>=bytes+ringBytes&&sameTerminalRing(residentRing,localMorph)?ringBytes:0)
        if(end>offset)device.queue.writeBuffer(vertex,offset,mem,earth.meshPtr()+offset,end-offset)
        if(rockBytes)device.queue.writeBuffer(vertex,tail,mem,earth.meshPtr()+tail,rockBytes)
        s.uploadBytes=end-offset+rockBytes+fineBytes
      }else s.uploadBytes=uploadMesh(device.queue,vertex,world)
      residentRing=localMorph
      if(world.topologyChanged){
        const skip=rings?.prepare(ringPlan(grid,chooseLevels(grid,false),first))??0
        const bytes=(returning?first:earth.changedIndices())*4,offset=first*4
        if(bytes>skip)device.queue.writeBuffer(index,skip,mem,earth.indexPtr()+skip,bytes-skip)
        if(world.indexCount*4>offset)device.queue.writeBuffer(index,offset,mem,earth.indexPtr()+offset,world.indexCount*4-offset)
      }
    }
    // A stationary pilot can pan and watch the weather without
    // tracing the same solar silhouette again on every frame.
    // A stationary camera can retain tree shadows and reflections across
    // many frames. Discard those decisions when the layout changes.
    const spacing=s.smartSpacing!==false
    const detail=detailMask(s)&(typeof OffscreenCanvas==="undefined"?~1:1023)
    const materials=materialOptions(s),layoutKey=materials+detail*2
    if(lastSpacing!==undefined&&(lastSpacing!==spacing||lastMaterials!==layoutKey))plan=renderPlan()
    lastMaterials=layoutKey
    lastSpacing=spacing
    const refresh=plan.sun(s,dirty)
    const p=new Float32Array(80)
    p[76]=s.sunSize??.012
    p[72]=s.aa==="off"?0:s.aa==="fxaa"?1:2
    p[73]=Number(s.waterAA!==false)
    p.set(graphicsOptions(s),68)
    p[69]+=materials
    if(s.rockLayers)p[68]+=1048576
    if(s.rockDetail)p[68]+=2097152
    if(s.terrainFlags&0x100000)p[68]+=4194304
    // Keep saved quality settings intact. No blade, shoot or colony work
    // should run for an empty ground-cover stream.
    if(s.cruiseLOD){
      p[70]=(p[70]&~(2|4|8|16|32|64|128|256))|1048576
      // Include the card tier in the cached canopy and plant draw keys.
      if(flightTreeMode(s)===2)p[70]|=4194304
    }
    p.set(optics(s),64)
    p[67]=(s.adaptiveClouds||((s.cinematicMask&131072)&&s.cruiseLOD))?1:0
    p.set(lensOptions(s),60)
    p.set(uniforms(s,w,h,frame?.center??world.center,refresh&&!frame?earth:null,priorRidge))
    // Compose only the render camera, after chart transport, in local metres.
    if(s.vrEye)applyEye(p,4,s.vrEye,0)
    p[77]=overlay||isolated?detail:clarity(s,p,detail)
    // A negative pressure selects the lean canopy without changing the saved density.
    p[74]=s.flightTrees===false?-s.foliagePressure:s.foliagePressure
    p[75]=s.foliageRecovery
    p[56]=s.softShadows?1:0
    p[59]=1-(s.vegetation??100)/100
    p[57]=s.stableTrees||s.cruiseLOD||s.foliagePressure>0?1:0
    p[58]=grove.depthReady()?Number(!!s.depthTrees):-1
    if(frame?.disc!=null)p[51]=disc=frame.disc
    else if(refresh)disc=p[51]
    else p[51]=disc
    const gpu=grove.ready(s.gpuPlants),gpuView=gpu&&grove.gpu
    const passes=plan.update(s,p,w,h,chooseLevels(grid,false)[0],dirty,gpu,grove.gpu,capture,isolated)
    const redrawShadow=!!(passes&SHADOW),rebuildCover=!!(passes&COVER)
    s.shadowStatus=s.agl>=160?'off':redrawShadow?'draw':'reuse'
    if(passes&PLANTS){
      grove.update(p,rebuildCover,gpu,redrawShadow,frame?.plants,s.clusterPlants,isolated?.pairedTrees,dirty)
      s.clusterCount=grove.hiz.clusters
      s.plantPath=(s.cruiseLOD?(s.flightTrees===false?'Fast LOD · ':'Fast LOD + trees · '):'')+(grove.gpuGrass?'GPU sort + grass':grove.gpu?'GPU sort':'CPU sort')
      s.vegetationCount=grove.submitted()
      plan.plantsSubmitted(!!(grove.gpu||gpuView))
    }
    if(dirty&&frame?.handoff){
      const startHQ=performance.now()
      campus?.update(s)
      s.handoffMs.headquarters=performance.now()-startHQ
    }else campus?.update(s)
    structure?.update?.(s,p)
    if(!isolated)wildlife.update(s,p)
    const trout=isolated?null:wildlife.fish()
    const n=Math.min(24,trout?.events.length??0)
    if(n||hadWaves){
      impulseData[0]=n
      for(let j=0;j<n;j++){
        const e=trout.events[trout.events.length-1-j]
        impulseData.set([e.x,e.z,trout.now()-e.start,e.scale*(e.entry?1.18:.82)],4*j+4)
      }
      device.queue.writeBuffer(impacts,0,impulseData,0,4*(n+1))
      hadWaves=n>0
    }
    if(!isolated)deer.update(s,p,frame?.plants,rebuildCover)
    { // The weather texture and longitude drift are used at every altitude.
      const [lon,lat]=localToGlobal(s.lon,s.lat,s.x,s.z)
      const distance=1+(s.floor+s.agl)/R
      const apparent=h/(2*(s.tan??.638)*Math.sqrt(distance*distance-1))
      planet.selectSurface()
      device.queue.writeBuffer(planet.camera,0,cameraData([
        w,h,apparent,lon,lat,orbit.angle,orbit.weather,Number(s.clouds),...eyeOrbit(spaceCamera(s),s.vrEye)],undefined,s.replaySource))
    }
    if(!depth||depth.width!==w||depth.height!==h){
      depth?.destroy()
      depth=device.createTexture({size:[w,h],format:'depth32float',usage:GPUTextureUsage.RENDER_ATTACHMENT|textures})
      air.resize(w,h,depth)
      sceneView=renderView(air.scene)
      depthView=renderView(depth)
    }
    // Offline captures have their own shutter sampling. Keep diagnostic
    // views and isolated snapshots independent of the last live frame.
    temporal.prepare(air.scene,depth,p,s,!upscale&&p[72]===2,!capture&&(!isolated||isolated.temporal===true)&&!overlay)
    if(grove.canopy&&useCanopyWeather(p))p[71]=2
    // Reserve bits above the material flags for diagnostic views.
    if(overlay)p[70]+=debug.mode===1?8192:debug.mode===2?16384:debug.mode===4?32768:0
    // Only the main view receives the two glass bits. Preserve material
    // and shadow cache keys and the mirror camera's original flags.
    const materialFlags=p[70]
    if(clip<1)p[70]|=2097152
    if(!overlay&&!isolated&&s.deckLight)p[70]+=65536*s.deckLight
    if(s.cabinBounce&&!overlay&&!isolated&&(p[64]>0||p[65]>0))p[70]+=262144
    device.queue.writeBuffer(camera,0,p)
    if(plantCamera)device.queue.writeBuffer(plantCamera,0,p)
    p[70]=materialFlags
    if((p[70]&2)!==0)device.queue.writeBuffer(field,0,grassFrame(s,p,riders.get(s)))
    const timer=profile(s),enc=timer.enc
    if(rings?.count){
      rings.run(enc)
      s.meshPath+=' + GPU rings '+rings.count
    }
    morph?.run(enc)
    const matchingPose=frame?.s??s
    if(dirty&&match&&(matchingPose.terrainFlags&65536)&&matchingPose.agl>12000&&matchingPose.agl<22000){
      const layout=frame?frame.layout:approachLayout(earth,s,chooseLevels(s,false),null)
      if(layout&&match(enc,matchingPose,layout))s.meshPath+=' + aligned'
    }
    if(frame?frame.morph:localMorph)s.meshPath+=' + morph'
    if(p[71]===2)grove.canopy.run(enc)
    grove.placeGrass?.(enc)
    if(rebuildCover){
      timer.section?.('Forest cover')
      s.drawCalls+=grove.shadows(enc)
    }
    const draw=(pass,pipeline,g,count=total)=>{
      pass.setPipeline(pipeline);pass.setBindGroup(0,g)
      pass.setVertexBuffer(0,vertex)
      pass.setIndexBuffer(index,'uint32')
      pass.drawIndexed(count);s.drawCalls++
    }
    const z=(view,depthStoreOp='store')=>({view,depthClearValue:0,depthLoadOp:'clear',depthStoreOp})
    // A terrain-only cascade carries the same shadow across the valley
    // without re-rendering trees or adding a second tap to every beam step.
    if(s.agl<3200){
      if(passes&RIDGE){
        const pass=enc.beginRenderPass({label:'Ridge shadow',colorAttachments:[],depthStencilAttachment:z(ridgeView)})
        if(first)draw(pass,castRidges,ridgeGroup,first)
        pass.end()
        priorRidge=p.slice(48,51)
      }
    }
    if(redrawShadow){
      let shade=enc.beginRenderPass({label:'Local shadow',colorAttachments:[],depthStencilAttachment:z(resources[3])})
      if(s.agl<160){draw(shade,cast,shadowGroup)
        if(campus)s.drawCalls+=campus.draw(shade)
        if(structure)s.drawCalls+=structure.draw(shade,'shadow')
        if(timer.measuring){
          shade.end()
          shade=enc.beginRenderPass({label:'Plant shadows',colorAttachments:[],
            depthStencilAttachment:{view:resources[3],depthLoadOp:'load',depthStoreOp:'store'}})
        }
        s.drawCalls+=grove.draw(shade,1)
      }
      shade.end()
    }
    const mirrorCandidate=!!(passes&WATER_VISIBLE),redraw=!!(passes&REFLECT)
    timer.section?.('Culling')
    if(!isolated)visible.update(enc,first,dirty,p,total,mirrorCandidate,s.fineTerrain,clip)
    if(overlay)overlay.measure(enc,debug,first)
    s.waterPath=!mirrorCandidate?'off':redraw?'draw':'reuse'
    if(redraw){
      timer.section?.('Reflection')
      device.queue.writeBuffer(mirrorCamera,0,p)
      const refl=enc.beginRenderPass({colorAttachments:[{view:resources[6],
        loadOp:'clear',storeOp:'store',clearValue:[0,0,0,0]}],depthStencilAttachment:z(mirrorZ,'discard')})
      if(mirrorCandidate){
        refl.setPipeline(mirror);refl.setBindGroup(0,mirrorGroup)
        refl.setVertexBuffer(0,vertex)
        if(isolated){
          refl.setIndexBuffer(index,'uint32')
          refl.drawIndexed(total)
        }else visible.mirror(refl)
        if(campus)s.drawCalls+=campus.draw(refl)
        if(hq&&structure)s.drawCalls+=structure.draw(refl,"reflection")
        s.drawCalls++
      }
      refl.end()
    }
    timer.section?.('Terrain pages')
    if(!isolated)pages.update(enc,p,s)
    timer.section?.('Terrain')
    temporal.beginScene(enc)
    let pass=enc.beginRenderPass({colorAttachments:[{view:sceneView,loadOp:'clear',storeOp:'store',clearValue:[0,0,0,1]}],depthStencilAttachment:z(depthView)})
    // Camera passes only. Shadows and reflected water still see the full world.
    const scissor=pass=>{if(clip<1)pass.setScissorRect(0,0,w,Math.ceil(h*clip))}
    scissor(pass)
    pass.setPipeline(land)
    pass.setBindGroup(0,filters.get(s.anisotropy)??filters.get(8))
    pass.setBindGroup(1,landWeather)
    pass.setVertexBuffer(0,vertex)
    if(isolated){pass.setIndexBuffer(index,"uint32");pass.drawIndexed(total)}
    else visible.draw(pass,first,total)
    if(!isolated){drawGravel(pass,s);if(s.gravelCount)pass.setVertexBuffer(0,vertex)}
    if(campus){
      s.drawCalls+=campus.draw(pass)
      s.drawCalls+=campus.robot(pass,s,drawPip)
      s.drawCalls+=campus.people(pass)
    }else if(drawPip)s.drawCalls+=drawPip(pass,s,isolated)
    // Campus reuses the terrain pipeline and its 48-byte layout. Switch
    // to the tower's 32-byte layout only after the campus draw.
    if(structure)s.drawCalls+=structure.draw(pass,'opaque')
    if(overlay){
      const pose=frame?.s??localPose??s
      s.drawCalls+=overlay.draw(pass,debug,earth,pose,chooseLevels(pose,false),frame,
        frame?frame.morph:localMorph,first,total)
    }
    s.drawCalls+=!isolated&&total>first?2:1
    if(grove.hiz.active){
      pass.end()
      timer.section?.('Depth + sort')
      grove.hiz.run(enc,depth)
      grove.sort(enc,s.indirectCrowns)
      timer.section?.('Tree transitions')
      s.drawCalls+=grove.overlap(enc,depth)
      timer.vegetation?.(grove.hiz)
      pass=null
    }
    const resume=label=>{
      pass?.end()
      pass=enc.beginRenderPass({label,colorAttachments:[{view:sceneView,loadOp:'load',storeOp:'store'}],
        depthStencilAttachment:{view:depthView,depthLoadOp:'load',depthStoreOp:'store'}})
      scissor(pass)
      return pass
    }
    if(timer.measuring)resume('Wildlife')
    else if(!pass)resume('Plants + sky')
    if(!isolated)s.drawCalls+=deer.draw(pass)+wildlife.draw(pass)
    const rider=riders.get(s)
    if(rider){
      drawRide??=cycleRenderer(device,camera,hdr,depthStencil)
      drawRide(pass,rider)
      s.drawCalls++
    }
    const hidePlants=overlay&&debug.hidePlants
    if(!hidePlants)s.drawCalls+=(timer.measuring||timer.grassOnly)?grove.profileOpaque(resume):grove.draw(pass,0)
    if(timer.measuring||timer.grassOnly)resume('Sky')
    pass.setPipeline(sky);pass.setBindGroup(0,skyGroup);pass.draw(3)
    if(!hidePlants&&grove.hiz.active){
      if(timer.measuring)resume('Tree cards')
      s.drawCalls+=grove.draw(pass,2)
      if(s.clouds||s.stableTrees||s.cruiseLOD||s.foliagePressure>0){
        if(timer.measuring)resume('Card depth')
        s.drawCalls+=grove.draw(pass,3)
      }
    }
    if(structure)s.drawCalls+=structure.draw(pass,'glass')
    pass.end()
    timer.section?.('Port AA')
    const history=temporal.resolve(enc)
    timer.section?.('Clouds + mist')
    s.drawCalls+=1+(history?1:0) // sky and optional temporal resolve
    const lensTarget=upscaler.prepare(target,depth)
    s.drawCalls+=air.finish(enc,lensTarget,history,p[64]>0||p[65]>0,p,s,lensTarget!==target)
    upscaler.draw(enc,target,p,s)
    if(!upscale&&structure?.composite)structure.composite(enc,target,depthView)
    if(upscale)s.drawCalls++
    timer.submit()
    return p[51]
  }
  return render
}
export async function initEarth(shared=false){
  async function instantiate(){
    const binary=await (await fetch('land.wasm')).arrayBuffer()
    if(shared){
      try{return (await WebAssembly.instantiate(sharedLand(binary))).instance.exports}
      catch{ /* Fall back to an unshared module. */ }
    }
    return (await WebAssembly.instantiate(binary)).instance.exports
  }
  const [earth,image]=await Promise.all([timed('terrainWasm',instantiate),
    timed('heightMap',async()=>createImageBitmap(await (await fetch('land.jpg')).blob()))])
  const tmp=new OffscreenCanvas(image.width,image.height)
  const ctx=tmp.getContext('2d',{alpha:false,willReadFrequently:true})
  ctx.drawImage(image,0,0)
  image.close()
  const pixels=ctx.getImageData(0,0,tmp.width,tmp.height)
  new Uint8Array(earth.memory.buffer,earth.mapPtr(),pixels.data.length).set(pixels.data)
  tmp.width=1
  return earth
}
