import wasm from './stellar-core.mjs'
const core=new WebAssembly.Instance(new WebAssembly.Module(Uint8Array.from(atob(wasm),x=>x.charCodeAt(0))),{env:Math}).exports
export const AU=149597870700
const names=['Cinder','Veyra','Nerea','Selene','Tharsen','Shattered Belt','Orvantis','Cryon']
const types=['Scorched rock','Volcanic world','Ocean world','Rocky moon','Cold desert','Asteroid field','Ringed gas giant','Frozen world']
const ores=['Tungsten','Sulfur','Biomass','Titanium','Iron','Platinum','Hydrogen','Water ice']
const prices=[94,60,30,78,42,160,20,50]
const palette=['#d58b69','#ff643a','#54bde7','#c2c6d1','#edb276','#b6a48e','#dfbf94','#94ddef']
const suffix=['b','c','d','d I','e','F','g','h']
export const systemName=seed=>seed?'AX '+String(seed).padStart(6,'0'):'Helion'
export function clock(){return (Date.now()-Date.UTC(2026,0,1))/1000}
function read(seed,i,time){
  const ptr=core.sample(seed,i,time)
  if(!ptr)throw Error('Invalid stellar record')
  return new Float64Array(core.memory.buffer,ptr,27)
}
export function catalog(seed=0,t=clock()){
  if(!Number.isInteger(seed)||seed<0||seed>999999)throw RangeError('Sector index')
  const name=systemName(seed)
  const bodies=names.map((label,i)=>{
    const [solarMass,luminosity,starRadius,temperature,hzMin,hzMax,axis,period,e,tilt,x,y,z,radius,density,g,flux,kelvin,bar,albedo,richness,age,key,mass,gx,gy,gz]=read(seed,i,t)
    const type=i===2&&seed?(kelvin<273?'Ice shelf':kelvin>313?'Hot shallows':'Ocean archipelago'):types[i]
    return {i,seed,id:seed+':'+i,name:seed?name+' '+suffix[i]:label,type,axis,period,e,tilt,pos:[x,z,y],
      radius,density,g,flux,kelvin,bar,albedo,richness,key,mass,resource:ores[i],value:prices[i],
      color:palette[i],landable:i!==6,life:i===2&&kelvin>263&&kelvin<335,
      star:{name,position:[gx,gy,gz],solarMass,luminosity,radius:starRadius,temperature,hzMin,hzMax,age}}
  })
  bodies[3].parent=bodies[2]
  bodies[3].pos=bodies[3].pos.map((v,j)=>v+bodies[2].pos[j])
  return {seed,name,bodies,star:bodies[0].star}
}
export const homeSystem=catalog(0)
export function sourceAt(body,t=clock()){
  const position=(i)=>{
    const p=read(body.seed,i,t)
    return [p[10],p[12],p[11]]
  }
  const pos=position(body.i),parent=body.i===3?position(2):[0,0,0]
  return pos.map((v,i)=>-v-parent[i])
}
// Persist only player changes. Prospecting is limited by local deposit and hold.
export function trade(save,body,lon,lat,now=Date.now()){
  const key=body.id+':'+Math.round(lon*400)+':'+Math.round(lat*400)
  const cargo=save.cargo,used=cargo.reduce((a,b)=>a+b,0)
  if(!body.seed&&body.i===2){
    const sale=cargo.reduce((sum,n,i)=>sum+n*prices[i],0)
    if(!sale)return 'Cargo hold empty'
    save.credits+=sale;cargo.fill(0)
    return 'Sold cargo · +'+sale+' cr'
  }
  if(!body.landable)return 'No solid surface'
  if(used>=40)return 'Hold full · Sell on Nerea'
  if(save.deposits[key]>now)return 'Depleted · Move to another deposit'
  const tons=Math.min(40-used,2+Math.floor(body.richness*6))
  cargo[body.i]+=tons
  save.deposits[key]=now+3600000
  for(const k in save.deposits)if(save.deposits[k]<=now)delete save.deposits[k]
  return '+'+tons+' t · '+body.resource
}

// Resolve the one nearby companion in a generated planet/moon pair.
// Keep this relative instead of subtracting AU-size floats on the GPU.
export function companion(body,time=clock()){
  if(body.i!==2&&body.i!==3)return
  const p=read(body.seed,3,time)
  const v=[p[10],p[12],p[11]]
  if(body.i===2)return [...v,p[13]]
  return [...v.map(x=>-x),read(body.seed,2,time)[13]]
}
