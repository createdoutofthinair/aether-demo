// Tangent frame uses east, radial up, north. Velocities are metres/second.
// Terrain never supplies a flight path. Only contact limits downward travel.
export const radius=1650000
export const maxHeight=radius*40
export function axes(yaw,pitch,bank=0){
  const a=Math.sin(yaw),b=Math.cos(yaw),c=Math.cos(pitch),d=Math.sin(pitch)
  const r=[b,0,-a],u=[-a*d,c,-b*d],ca=Math.cos(bank),sa=Math.sin(bank)
  return [r.map((v,i)=>ca*v-sa*u[i]),u.map((v,i)=>ca*v+sa*r[i]),[a*c,d,b*c]]
}
export {fly,cruiseSpeed} from "./flight-runtime.mjs"
// The flight yaw is parallel-transported from the chart origin. The
// orbital shader uses geographical north at the eye. Resolve the angle
// between those bases before projecting rays, including near the poles.
export function meridianTurn({x,z,lat}){
  if(!(x||z)||!Number.isFinite(lat))return 0
  const c=Math.cos(lat),b=Math.sin(lat),k=x*c/(radius+Math.hypot(radius,x,z))
  return Math.atan2(x*b+z*k,radius*c-z*b+x*k)
}
// Orbital fragment shader uses east, north, radial up.
export function spaceCamera(s){
  const [r,u,f]=axes(s.yaw+meridianTurn(s),s.pitch,s.bank)
  return [r[0],r[2],r[1],1+(s.floor+s.agl)/radius,
    u[0],u[2],u[1],s.tan??.638,f[0],f[2],f[1],s.cinematicMask??0]
}

// Integrate a smooth thrust ramp in logarithmic height. The offset keeps
// final approach practical at walking height. Each leg starts and ends at rest.
const offset=4.27
function leg(start,end,reduced){
  const span=Math.log((end+offset)/(start+offset))
  const cruise=Math.abs(span)/(span>0 ? .18 : .16)
  const ramp=Math.min(3.5,Math.max(.7,cruise))
  const duration=reduced ? .1 : Math.max(1.4,cruise+ramp)
  return {start,end,span,duration,ramp:Math.min(ramp,duration/2)}
}
export function flightPlan(start,end,reduced=false,river=false){
  const pause=river&&!reduced&&start>120&&end<120
  const first=leg(start,pause?120:end,reduced)
  const last=pause?leg(120,end,false):null
  return {first,last,river,elapsed:0,duration:first.duration+(last?3+last.duration:0)}
}
export function sampleFlight(plan,time){
  const final=!!plan.last&&time>=plan.first.duration+3
  const {start,end,span,duration,ramp}=final?plan.last:plan.first
  const t=final?time-plan.first.duration-3:time
  const holding=!!plan.last&&!final&&t>=duration
  const remaining=Math.max(0,Math.min(t,duration-t))
  const x=Math.min(1,remaining/ramp)
  const area=duration-ramp
  const distance=remaining>=ramp?remaining-ramp/2:ramp*x*x*x*(1-x/2)
  const progress=t<duration/2?distance/area:1-distance/area
  const height=t<=0?start:t>=duration||time>=plan.duration?end:(start+offset)*Math.exp(span*progress)-offset
  const speed=(height+offset)*span*x*x*(3-2*x)/area
  return {height,speed,progress,holding,final}
}
