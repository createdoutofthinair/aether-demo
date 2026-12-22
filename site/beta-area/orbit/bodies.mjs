import {localRelief} from './rock-relief.mjs'
import {terrainHeight,pack,profile} from './profiles.mjs'
import {homeSystem,sourceAt,AU,companion} from './stellar.mjs'
import {radius,spaceCamera,meridianTurn} from './flight.mjs'
export const primary={...homeSystem.bodies[2],radius}
export const satellite={...homeSystem.bodies[3],parent:primary,orbit:homeSystem.bodies[3].axis,inclination:.18,phase:3.58}
const dot=(a,b)=>a.reduce((v,x,i)=>v+x*b[i],0)
const add=(a,b,k=1)=>a.map((v,i)=>v+k*b[i])
const scale=(a,k)=>a.map(v=>v*k)
const norm=a=>scale(a,1/Math.hypot(...a))
export const geo=p=>[Math.atan2(p[0],p[2]),Math.atan2(p[1],Math.hypot(p[0],p[2]))]
export function frame(l,b){
  const c=Math.cos(l),s=Math.sin(l),x=Math.cos(b),y=Math.sin(b)
  return [[c,0,-s],[-s*y,x,-c*y],[s*x,y,c*x]]
}
const world=([e,n,u],v)=>add(add(scale(e,v[0]),n,v[1]),u,v[2])
const local=(f,p)=>f.map(a=>dot(a,p))
// Metres in the Nerea-centred frame. The star is outside the flight envelope.
// The phase control changes the system light, never the observer's orientation.
export const star={...homeSystem.star,distance:AU}
export function phaseSun(l,b,phase){
  return scale(norm(world(frame(l,b),[-.8799*Math.sin(phase),.47516*Math.sin(phase),Math.cos(phase)])),star.distance)
}
export let sunPosition=phaseSun(2.6380152471590153,-.11206666665365028,1.18)
export function setPhase(l,b,phase){sunPosition=phaseSun(l,b,phase)}
export function aimSun(l,b,bearing,height){
  sunPosition=recordedSource(l,b,bearing,height)
}
export function recordedSource(l,b,bearing,height){
  const f=frame(l,b),c=Math.cos(height)
  const dir=world(f,[Math.sin(bearing)*c,Math.cos(bearing)*c,Math.sin(height)])
  const q=radius*Math.sin(height)
  const d=Math.sqrt(star.distance**2-radius**2+q*q)-q
  return add(scale(f[2],radius),dir,d)
}
export function illumination(l,b,body=primary,altitude=0){
  const f=frame(l,b)
  if(body!==primary&&body!==satellite){
    const v=add(sourceAt(body),f[2],-body.radius-altitude)
    const [east,north,up]=local(f,v)
    return {bearing:Math.atan2(east,north),height:Math.atan2(up,Math.hypot(east,north)),size:body.star.radius/Math.hypot(...v)}
  }
  const origin=body===primary?[0,0,0]:center(body)
  const eye=add(origin,f[2],body.radius+altitude)
  const toSun=add(sunPosition,eye,-1)
  const [east,north,up]=local(f,toSun)
  return {bearing:Math.atan2(east,north),height:Math.atan2(up,Math.hypot(east,north)),size:star.radius/Math.hypot(...toSun)}
}
export function center(body= satellite,t=performance.now()/1000){
  const a=body.phase+t*2*Math.PI/body.period
  return scale([Math.sin(a),Math.sin(body.inclination)*Math.cos(a),Math.cos(body.inclination)*Math.cos(a)],body.orbit)
}
// Same spherical height field as lunarHeight in nerea.wgsl. Each impact
// fades to zero before its cell edge, including across chart boundaries.
export function elevation(p,body=satellite){
  const v=profile(body).values
  let h=460+terrainHeight(body,p)+localRelief(p,body,profile(body))
  for(const k of [9,37,151,617]){
    const cell=p.map(v=>Math.floor(v*k))
    const seed=cell[0]*73+cell[1]*151+cell[2]*211
    const random=n=>((seed*n%257+257)%257)/257
    const d=Math.hypot(...p.map((v,i)=>v*k-cell[i]-.5-.32*(random([17,47,83][i])-.5)))/(.32+.45*random(107))
    const bowl=Math.max(0,1-7*d*d)
    const rim=Math.max(0,1-120*(d-.35)**2)
    h+=v[9]*(.32*rim*rim-bowl*bowl)*3200/k
  }
  const scale=Math.min(8,body.radius/420000)
  const [x,y,z]=p.map(q=>q*scale)
  const drift=4*v[3]*Math.sin(1820*x+730*z+2*Math.sin(218*y))
  const crack=3*v[7]*Math.exp(-16*Math.abs(Math.sin(730*x-525*y+Math.cos(94*z))))
  return h+drift-crack+1.6*Math.sin(x*4900+z*3100)*Math.cos(7200*y-3900*z)+
    .23*Math.cos(39000*x-22000*y)*Math.sin(53000*z+37000*y)
}
export function cameraData(params,relative,sourceOverride){
  const [l,b]=params.slice(3,5)
  const eye=scale(frame(l,b)[2],params[11]*radius)
  const o=relative??add(eye,center(),-1)
  const body=relative?.body??satellite
  const remote=body!==satellite
  const source=remote?sourceAt(body):(sourceOverride??sunPosition)
  const data=new Float32Array(144)
  pack(data,body,remote?body:primary)
  if(remote){
    data.set([body.i+1,body.key%997,body.bar,body.flux],56)
    data.set(body.color.slice(1).match(/../g).map(x=>parseInt(x,16)/255),60)
    data[63]=body.kelvin
    const partner=companion(body)
    if(partner)data.set(partner,64)
  }
  data.set(params)
  data.set(source,48)
  data[51]=body.star.radius
  data.set(local(frame(l,b),add(source,remote?o:eye,-1)),52)
  data[55]=radius
  data.set(o,20)
  data[23]=body.radius
  // Keep the low metres and noise phases in double precision until after
  // reduction. Subtracting two f32 planet-scale lengths loses centimetres.
  const length=Math.hypot(...o)
  data[27]=length-body.radius
  if(data[27]<100000){
    const [x,y,z]=scale(o,1/length)
    data.set(o.map((v,i)=>v-data[20+i]),24)
    const localScale=Math.min(8,body.radius/420000)
    data.set([4900*x+3100*z,7200*y-3900*z,39000*x-22000*y,53000*z+37000*y]
      .map(v=>(v*localScale)%(2*Math.PI)),28)
    for(const [i,k] of [9,37,151,617].entries()){
      // Exact residual relative to the GPU's rounded base coordinates.
      data.set([x,y,z].map(v=>v*k-Math.fround(Math.fround(v)*k)),32+4*i)
    }
    data[35]=x
    data[39]=y
    data[43]=z
  }
  return data
}
// Express both cameras in the primary's orbital frame. Preserve the small
// satellite-relative eye separately so ground precision survives the trip.
export function project(s,body=satellite){
  const f=frame(s.lon,s.lat),rel=scale(f[2],body.radius+s.agl+s.floor)
  if(body!==satellite){
    const cam=spaceCamera(s)
    cam[3]=2
    rel.body=body
    cam.relative=rel
    return {lon:s.lon,lat:s.lat,cam,height:s.agl+s.floor}
  }
  const p=add(center(),rel),[lon,lat]=geo(p),g=frame(lon,lat)
  const cam=spaceCamera(s)
  for(const i of [0,4,8])cam.splice(i,3,...local(g,world(f,cam.slice(i,i+3))))
  cam[3]=Math.hypot(...p)/radius
  cam.relative=rel
  return {lon,lat,cam,height:Math.hypot(...p)-radius}
}
export function moveLocal(s,dx,dz,body=satellite){
  const f=frame(s.lon,s.lat)
  const p=norm(world(f,[dx,dz,body.radius+s.floor+s.agl]))
  const [lon,lat]=geo(p),g=frame(lon,lat)
  const turn=Math.atan2(dot(f[1],g[0]),dot(f[1],g[1]))
  const [x,,z]=s.velocity
  s.velocity[0]=x*Math.cos(turn)+z*Math.sin(turn)
  s.velocity[2]=z*Math.cos(turn)-x*Math.sin(turn)
  Object.assign(s,{lon,lat,yaw:s.yaw+turn,floor:elevation(p,body)})
}
export function boundary(s,lon,lat,lunar){
  const f=frame(lon,lat)
  const p=add(scale(f[2],(lunar?satellite.radius:radius)+s.floor+s.agl),center(),lunar?1:-1)
  const d=Math.hypot(...p)
  if(lunar?s.agl<1850000:d>satellite.radius+1600000)return
  const [l,b]=geo(p),g=frame(l,b),cam=spaceCamera(s)
  // Transport the whole camera. At nadir the forward vector has no
  // meaningful azimuth, so recover heading from screen right instead.
  const transform=v=>local(g,world(f,v))
  const forward=transform(cam.slice(8,11)),right=transform(cam.slice(0,3)),up=transform(cam.slice(4,7))
  const horizontal=Math.hypot(forward[0],forward[1])
  const vertical=horizontal<1e-6
  const yaw=vertical?Math.atan2(-right[1],right[0]):Math.atan2(forward[0],forward[1])
  const pitch=Math.atan2(forward[2],horizontal)
  const level=[Math.cos(yaw),-Math.sin(yaw),0]
  const bank=vertical?0:Math.atan2(dot(up,level),dot(right,level))
  const turn=meridianTurn(s),c=Math.cos(turn),a=Math.sin(turn)
  const [x,y,z]=s.velocity
  const v=transform([c*x+a*z,c*z-a*x,y])
  return {lon:l,lat:b,x:0,z:0,yaw,pitch,bank,
    velocity:[v[0],v[2],v[1]],height:d-(lunar?radius:satellite.radius)}
}
const smooth=t=>t*t*(3-2*t)
const mix=(a,b,t)=>a+(b-a)*t
// Climb clear of terrain before following a great circle into the transfer
// corridor. End above the near hemisphere with manual control restored.
export function route(s,lunar,lon,lat){
  const start=frame(lon,lat)[2],h=s.agl,pitch=s.pitch
  const safe=Math.max(600000,Math.min(h,2200000))
  const duration=28
  return dt=>{
    const t=Math.min(1,dt/duration),a=smooth(Math.min(1,t*3)),b=smooth(Math.min(1,Math.max(0,t*3-1))),c=smooth(Math.max(0,t*3-2))
    const end=scale(norm(center()),lunar?-1:1)
    const cos=Math.max(-1,Math.min(1,dot(start,end))),angle=Math.acos(cos)*b
    const tangent=Math.abs(cos)>.999999999?frame(lon,lat)[0]:norm(add(end,start,-cos))
    const pos=b===1?end:add(scale(start,Math.cos(angle)),tangent,Math.sin(angle))
    const distance=mix(safe,satellite.orbit-radius-satellite.radius-100000,c)
    return {coords:geo(pos),height:t<1/3?Math.exp(mix(Math.log(h+4),Math.log(safe+4),a))-4:distance,
      pitch:mix(pitch,Math.PI/2,a),done:t===1}
  }
}

// Capture after steering so the pilot can change heading on every frame.
// Only compensate for the rotation of the local horizon during translation.
export function inertialNose(s,point){
  if(s.agl<=100000)return null
  const f=frame(...point())
  const direction=world(f,spaceCamera(s).slice(8,11))
  const weight=smooth(Math.min(1,(s.agl-100000)/90000))
  return ()=>{
    const g=frame(...point())
    const target=local(g,direction)
    const actual=spaceCamera(s).slice(8,11)
    const [east,north,up]=target.map((v,i)=>mix(actual[i],v,weight))
    const horizontal=Math.hypot(east,north)
    s.pitch=Math.atan2(up,horizontal)
    if(horizontal>1e-10){
      const delta=Math.atan2(east,north)-meridianTurn(s)-s.yaw
      s.yaw+=Math.atan2(Math.sin(delta),Math.cos(delta))
    }
  }
}
