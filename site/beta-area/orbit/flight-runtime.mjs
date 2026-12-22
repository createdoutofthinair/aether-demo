import binary from './flight-core.mjs'
const bytes=Uint8Array.from(atob(binary),c=>c.charCodeAt(0))
let ship,move
function sync(){
  ship.velocity[0]=state[0]
  ship.velocity[1]=state[1]
  ship.velocity[2]=state[2]
  ship.bank=state[3]
  ship.agl=state[4]
}
function translate(x,z){
  sync()
  move(x,z,false)
  // Recentring rotates velocity into the new tangent frame.
  state[0]=ship.velocity[0]
  state[2]=ship.velocity[2]
  return ship.floor
}
const env={translate,expMinusOne:Math.expm1,sine:Math.sin,cosine:Math.cos,exponential:Math.exp}
export const core=new WebAssembly.Instance(new WebAssembly.Module(bytes),{env}).exports
export const cruiseSpeed=core.cruiseSpeed
const state=new Float64Array(core.memory.buffer,core.motionPtr(),5)
const releaseLimit=new WeakMap()
export function fly(s,dt,input,translate){
  // Do not preserve boost momentum when the pilot releases Shift.
  const incoming=s.velocity[1]<0 ? Math.hypot(...s.velocity) : 0
  let limit=releaseLimit.get(s)??Infinity
  if(input.boost)limit=Infinity
  else if(limit===-1)limit=incoming/3.2
  if(incoming<=limit)limit=Infinity
  const carry=Math.min(incoming,limit)
  if(input.boost||limit<Infinity)releaseLimit.set(s,input.boost?-1:limit)
  else releaseLimit.delete(s)
  if(ship)throw new Error('Recursive flight update')
  ship=s
  move=translate
  try{
    state.set(s.velocity)
    const previousBank=s.bank
    state[3]=previousBank
    state[4]=s.agl
    const changed=core.advance(dt,s.floor,s.yaw,s.pitch,input.forward,input.side,
      input.lift,input.spin,!!input.boost,!!input.brake,!!input.still,carry)
    sync()
    // A reference-frame change can leave us inverted. Limit automatic
    // levelling to 45 degrees per second outside normal steering banks.
    if(Math.abs(previousBank)>.25){
      const step=dt*Math.PI/4
      s.bank=previousBank+Math.max(-step,Math.min(step,s.bank-previousBank))
    }
    return !!changed||s.bank!==previousBank
  }finally{ship=move=null}
}
