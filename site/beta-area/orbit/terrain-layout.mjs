// Vertex offsets are not a fixed stride after the first adaptive split.
// Use the producing WASM instance, never the main thread's previous chart.
export function terrainLayout(earth,s,[base,last],morph){
  const count=s.agl>=22000?0:last-base+1
  const offsets=morph?.table?.subarray(0,count)??Uint32Array.from({length:count},(_,i)=>earth.ringStart(base+i))
  const cube=s.agl>=12000?earth.cubeCount():0
  let levels=null
  if(cube){
    const keys=new Int32Array(earth.memory.buffer,earth.cubeKeys(),cube*4)
    // Each face spans 131072 integer units. Root Q0, then four children.
    levels=Uint8Array.from({length:cube},(_,i)=>17-Math.log2(keys[4*i+3]))
  }
  return {base,offsets,levels,start:cube?earth.cubeStart():0}
}
