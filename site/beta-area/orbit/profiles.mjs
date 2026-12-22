import {bake} from './morph.mjs'
export const controls=['Uplift','Volcanism','Runoff','Wind erosion','Sediment','Slope erosion','Ice cover','Fractures','Ocean cover','Impact retention','Iron oxides','Relief','Humidity','Folding','Fault density','Storm strength']
const base=[
 [.42,.17,0,0,.14,.67,0,.84,0,.86,.54,.56,0,.64,.59,0],
 [.83,.98,0,.16,.13,.69,0,.8,0,.08,.51,.89,.23,.65,.63,.79],
 [.89,.25,.94,.46,.74,.72,.24,.52,.71,.03,.24,.92,.78,.8,.44,.74],
 [.19,.07,0,0,.06,.37,0,.5,0,1,.12,.43,0,.5,.5,0],
 [.63,.12,.68,.99,.96,.58,.11,.48,0,.27,.87,.75,.09,.83,.63,.42],
 [.07,0,0,0,.27,.51,0,.8,0,.99,.51,.24,0,.43,.83,0],
 [0,0,0,1,0,0,0,0,0,0,.21,0,.91,.94,.61,.96],
 [.38,.16,.06,.08,.18,.43,.98,1,0,.25,.05,.57,.07,.63,.67,.29]]
const clamps=x=>Math.min(1,Math.max(0,x))
const library=new Map(),pending=new Map()
let worker
function stored(key){try{return JSON.parse(localStorage.getItem(key))}catch{return null}}
export const settings=Object.assign({quality:1,storms:true,shadows:true,aurora:true,micro:true,layers:2,predict:true,pbr:true},stored('planet.settings.v1'))
export function saveSettings(){try{localStorage.setItem('planet.settings.v1',JSON.stringify(settings))}catch{}}
export function generateProfile(b,seed=b.key){
  let x=seed>>>0
  const rand=()=>{x=(Math.imul(x,1664525)+1013904223)>>>0;return x/4294967296}
  const values=base[b.i].map(v=>clamps(v*(.78+.44*rand())))
  const age=clamps(b.star.age/9)
  values[9]*=.68+.48*age
  values[1]*=1-.29*age
  values[6]*=clamps((330-b.kelvin)/55)
  values[3]*=clamps(b.bar*40)
  values[11]*=Math.min(1.25,Math.sqrt(3/Math.max(.5,b.g)))
  values[11]=clamps(values[11])
  return {seed:seed>>>0,values:values.map(clamps)}
}
export function profile(b){
  if(!library.has(b.id)){
    const saved=stored('planet.v1.'+b.id)
    library.set(b.id,saved?.values?.length===16?saved:generateProfile(b))
  }
  return library.get(b.id)
}
export function commit(b,p,save=false){
  if(save)localStorage.setItem('planet.v1.'+b.id,JSON.stringify(p))
  library.set(b.id,p)
}
const atlas=new Map()
function input(b,p){
  const values=p.values.slice()
  values[11]*=Math.min(1750,b.radius*.00145)
  for(let i=0;i<5;i++)values.push(.56*(.49+.12*values[10])**i)
  const id=[b.id,p.seed,...values].join(',')
  return {id,seed:p.seed,values}
}
function retain(id,result){
  atlas.set(id,result)
  if(atlas.size>5)atlas.delete(atlas.keys().next().value)
  return result
}
export function prepare(b,p=profile(b)){
  if(b.id==='0:2'||b.i===6)return Promise.resolve()
  const spec=input(b,p)
  if(atlas.has(spec.id))return Promise.resolve(atlas.get(spec.id))
  if(pending.has(spec.id))return pending.get(spec.id).promise
  if(typeof Worker==='undefined')return Promise.resolve(field(b,p))
  if(!worker){
    worker=new Worker(new URL('./morph.mjs',import.meta.url),{type:'module'})
    worker.onmessage=({data})=>{
      pending.get(data.id)?.resolve(retain(data.id,data))
      pending.delete(data.id)
    }
    worker.onerror=()=>{
      worker.terminate();worker=null
      for(const {resolve,spec} of pending.values())resolve(retain(spec.id,bake(spec)))
      pending.clear()
    }
  }
  const promise=new Promise(resolve=>{
    pending.set(spec.id,{resolve,spec})
    worker.postMessage(spec)
  })
  pending.get(spec.id).promise=promise
  return promise
}
export function field(b,p=profile(b)){
  const spec=input(b,p)
  return atlas.get(spec.id)??retain(spec.id,bake(spec))
}
export function terrainHeight(b,[x,y,z]){
  const h=field(b).heights
  const u=(.5+Math.atan2(x,z)/(2*Math.PI))*512,v=(.5-Math.asin(Math.min(1,Math.max(-1,y)))/Math.PI)*256
  const i=Math.floor(u),j=Math.min(255,Math.floor(v)),fx=u-i,fy=v-j
  const row=k=>h[k*512+(i&511)]*(1-fx)+h[k*512+((i+1)&511)]*fx
  return row(j)*(1-fy)+row(j+1)*fy
}
export function pack(data,body,air){
  const p=profile(body),v=p.values,a=profile(air)
  data.set(v,68)
  data.set([settings.quality,settings.layers,Number(settings.storms),Number(settings.shadows)],84)
  data.set([performance.now()*.001,Number(settings.aurora),Number(settings.micro),Number(settings.pbr)],88)
  data.set([a.values[12],a.values[15],a.seed%1009,p.seed%997],92)
  // Cloud base, thickness, detail orientation, shear, drift, coverage, opacity, reserved.
  const layers=[[1150,940,1.4,.15,.7,.36,.48,1],[2350,2650,1,.1,1,.47,.77,1],
    [4900,1450,1.9,.26,1.24,.39,.39,1.6],[8350,980,2.4,.35,1.75,.34,.28,3.8],
    [11000,1300,2.7,.48,1.88,.27,.22,4.7],[14200,1750,1.2,.64,1.5,.24,.16,2.3]]
  for(let i=0;i<6;i++)data.set(layers[i],96+i*8)
}
