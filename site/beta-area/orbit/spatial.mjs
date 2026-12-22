import binary from './spatial-core.mjs'
let module
const zero=()=>0, noDeck=()=>NaN
function instance(env){
  module??=new WebAssembly.Module(Uint8Array.from(atob(binary),c=>c.charCodeAt(0)))
  return new WebAssembly.Instance(module,{env:{sine:Math.sin,cosine:Math.cos,angleOf:Math.atan2,elevation:zero,blocked:zero,deck:noDeck,obstacle:zero,...env}}).exports
}

// Bind terrain exports directly, so the step loop stays inside WebAssembly.
export function terrainMotion(earth,s,deck){
  const core=instance({elevation:earth.elevation,blocked:earth.blocked,deck:deck??noDeck})
  const pose=new Float64Array(core.memory.buffer,core.posePtr(),3)
  return function move(dx,dz,walk,interior=!!deck){
    const crossed=core.sweep(s.x,s.z,s.floor,dx,dz,!!walk,!!interior)
    s.x=pose[0];s.z=pose[1];s.floor=pose[2]
    return crossed
  }
}

const storage=Symbol()
  function accessors(){
  const fields={}
  for(const [k,name] of ['heading','goal','scale','phase','state','timer','panic','delay','order','speed'].entries()){
    fields[name]={enumerable:true,configurable:true,
      get(){
        const v=this[storage].data[this.id*10+k]
        return k===4?this[storage].actions[v]:k===8&&v<0?null:v
      },
      set(v){this[storage].data[this.id*10+k]=k===4?this[storage].actions.indexOf(v):k===8?v??-1:v}
    }
  }
  for(const [k,name] of ['x','z'].entries()){
    fields[name]={enumerable:true,configurable:true,
      get(){return this[storage].points[this.id*2+k]},
      set(v){this[storage].points[this.id*2+k]=v}
    }
  }
  return fields
}
const fields=accessors()
export function spatialHerd(layout,capacity){
  const direct=layout.terrainBlocked
  const core=instance(direct?{blocked:direct}:{obstacle:(x,z)=>!!layout.blocked?.(x,z)})
  const base=core.__heap_base.value
  const state=base+capacity*16
  let points,view,result,data
  const store={}
  function setTrees(items){
    const trees=state+capacity*80,links=trees+items.length*16
    const extra=links+items.length*4-core.memory.buffer.byteLength
    if(extra>0)core.memory.grow(Math.ceil(extra/65536))
    // memory.grow invalidates every typed view, including the camera scratch.
    points=new Float64Array(core.memory.buffer,base,capacity*2)
    data=new Float64Array(core.memory.buffer,state,capacity*10)
    store.points=points;store.data=data
    view=new Float64Array(core.memory.buffer,core.viewPtr(),16)
    result=new Float64Array(core.memory.buffer,core.visiblePtr(),2)
    const coords=new Float64Array(core.memory.buffer,trees,items.length*2)
    let i=0
    for(const tree of items){coords[i++]=tree.x;coords[i++]=tree.z}
    core.indexTrees(trees,items.length,base,links,!!direct,layout.originX??0,layout.originZ??0)
  }
  setTrees(layout.trees)
  function track(d){points[d.id*2]=d.x;points[d.id*2+1]=d.z}
  function camera(p){view.set(p.subarray(0,16))}
  function visible(d,x,y,z,pixel,scale=d.scale){
    const state=core.classify(x,y,z,scale,pixel)
    if(state){d.distance=result[0];d.pixels=result[1]}
    return state===2
  }
  // Keep the public script API while simulation state stays in WASM.
  // Resolve the views on access because setTrees can grow linear memory.
  function bindAnimals(animals,actions){
    store.actions=actions
    for(let i=0;i<animals.length;i++){
      const d=Object.defineProperties(Object.defineProperty({id:i},storage,{value:store}),fields)
      animals[i]=Object.assign(d,animals[i])
    }
  }
  function tick(n,seed,dt,player,limit){
    if(n>capacity)throw RangeError('Herd exceeds spatial capacity')
    return core.tickHerd(state,n,seed,dt,player.x,player.z,limit,layout.response??1)>>>0
  }
  return {renderState:store,setTrees,track,bindAnimals,tick,canEnter:core.canEnter,camera,visible}
}
