// The same periodic lattice is sampled by the contact solver and by every
// vertex of the flight clipmap. Reduce phase in f64 before sending it to WGSL.
export const lattice=new Uint8Array(64**3)
let state=0x5c829cb7
for(let i=0;i<lattice.length;i++){
  state=(Math.imul(state,1664525)+1013904223)>>>0
  lattice[i]=state>>>24
}
const wavelengths=[7800,2740,970,355,122,41,14,4.7,1.58,.53,.18]
const cache=new WeakMap()
export function bands(body,p){
  let levels=cache.get(p)
  if(levels)return levels
  const v=p.values
  const relief=(.48+.65*v[0]+.43*v[7]+.23*v[1]+.28*v[9])*(.27+.94*v[11])*(1-.38*v[8])
  const shift=p.seed>>>0
  levels=wavelengths.map((w,i)=>{
    const period=w*Math.min(1,body.radius/310000+7/w)
    const amplitude=period*(.083+.012*v[13]+.012*v[1])*(i<6?relief:.52+.48*relief)
    return {period,amplitude,offset:[(shift&1023)/16+i*13,((shift>>>10)&1023)/16+i*19,(shift>>>20)/64+i*23]}
  })
  cache.set(p,levels)
  return levels
}
const ease=t=>t*t*(3-2*t)
const mix=(a,b,t)=>a+(b-a)*t
const at=(x,y,z)=>lattice[(x&63)+64*(y&63)+4096*(z&63)]
export function latticeSample(x,y,z){
  const a=Math.floor(x),b=Math.floor(y),c=Math.floor(z)
  const dx=ease(x-a),dy=ease(y-b),dz=ease(z-c)
  const line=(i,j)=>mix(at(a,i,j),at(a+1,i,j),dx)
  const plane=j=>mix(line(b,j),line(b+1,j),dy)
  return mix(plane(c),plane(c+1),dz)*(2/255)-1
}
export function localRelief(axis,body,p){
  let h=0
  const levels=bands(body,p)
  for(let i=0;i<levels.length;i++){
    const {period,amplitude,offset}=levels[i],k=body.radius/period
    const a=latticeSample(axis[0]*k+offset[0],axis[1]*k+offset[1],axis[2]*k+offset[2])
    const ridge=.36-Math.abs(a)
    h+=amplitude*(i%3===0?a:mix(a,ridge,.53+.4*p.values[13]))
  }
  return h
}
export function rockPhase(axis,body,p){
  const data=new Float32Array(11*4)
  bands(body,p).forEach(({period,offset},i)=>{
    for(let j=0;j<3;j++)data[4*i+j]=(axis[j]*body.radius/period+offset[j])%64
    data[i*4+3]=1/period
  })
  return data
}
