import {assetFetch as fetch} from './encrypted-assets.mjs'
// The studio and the planet share one local, versioned profile per species.
export const defaults = {veyrak:1,korradon:1,lyrath:1,wolf:5,deer:36,fox:3,bear:2,rabbit:12,bird:9,fish:18}
const key=id=>'nerea.wildlife.v1.'+id
function number(n,a,b,fallback){return Number.isFinite(n)?Math.min(b,Math.max(a,n)):fallback}
function read(id){
  try{return JSON.parse(localStorage.getItem(key(id)))||{}}catch{return {}}
}
export function settings(id){
  const cfg=read(id)
  return {count:Math.round(number(cfg.count,1,36,defaults[id])),response:number(cfg.response,.5,2,1),speed:number(cfg.speed,.5,1.5,1),size:number(cfg.size,.75,1.25,1)}
}
export function corrections(id){
  const a=read(id).edits
  return Array.isArray(a)?a.slice(0,64).map(e=>({angle:number(e?.angle,-45,45,0),weight:number(e?.weight,0,2,1)})):[]
}
export function save(id,cfg,edits){
  try{localStorage.setItem(key(id),JSON.stringify({...cfg,edits}));return true}catch{return false}
}
// Operate on a fresh binary only, before immutable GPU uploads. An angle
// rotates the selected joint's entire subtree around its animated pivot.
export async function applyEdits(id,raw,meta,edits=corrections(id)){
  if(!edits?.length||edits.length!==meta.bones)return
  if(edits.some(e=>e.weight!==1)){
    const v=new Float32Array(raw,512+meta.matrixBytes,meta.vertices*16)
    for(let i=0;i<v.length;i+=16){
      let sum=0
      for(let j=0;j<4;j++)sum+=v[i+12+j]*edits[v[i+8+j]].weight
      if(sum>1e-8)for(let j=0;j<4;j++)v[i+12+j]*=edits[v[i+8+j]].weight/sum
    }
  }
  if(!edits.some(e=>e.angle))return
  const [{Matrix4},rig]=await Promise.all([import('./wildlife-three.mjs'),fetch(id+'.rig.json').then(r=>r.json())])
  const M=()=>new Matrix4(),delta=rig.map(M)
  const pivot=rig.map(({p},k)=>M().makeTranslation(...p).multiply(M().makeRotationZ(edits[k].angle*Math.PI/180)).multiply(M().makeTranslation(...p.map(v=>-v))))
  const frames=new Float32Array(raw,512,meta.matrixBytes/4),m=M(),inv=M()
  for(let f=0;f<frames.length;f+=meta.bones*16){
    for(let i=0;i<rig.length;i++){
      const index=f+i*16,parent=rig[i].parent
      m.fromArray(frames,index)
      if(parent<0)delta[i].identity()
      else delta[i].copy(delta[parent])
      if(edits[i].angle)delta[i].multiply(m).multiply(pivot[i]).multiply(inv.copy(m).invert())
      m.premultiply(delta[i]).toArray(frames,index)
    }
  }
}
