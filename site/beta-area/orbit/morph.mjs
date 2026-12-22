import binary from './geomorph-core.mjs'
let core
export function bake({seed,values}){
  core??=new WebAssembly.Instance(new WebAssembly.Module(Uint8Array.from(atob(binary),c=>c.charCodeAt(0))),{env:Math}).exports
  new Float32Array(core.memory.buffer,core.controls(),32).set(values)
  const data=new Float32Array(core.memory.buffer,core.generate(seed),512*257*4)
  // Store signed metres as fixed point plus three normalized channels.
  // Use IEEE binary16 on the GPU and exactly its decoded heights for contact.
  const bits=new Uint32Array(data.buffer,data.byteOffset,data.length),tex=new Uint16Array(data.length)
  const heights=new Float32Array(data.length/4)
  for(let i=0;i<bits.length;i++){
    const u=bits[i],e=((u>>>23)&255)-112
    const v=e<=0?0:((u>>>16)&32768)|((e<<10)+(((u&8388607)+4096)>>>13))
    tex[i]=v
    if(!(i&3))heights[i/4]=v?(v&32768?-1:1)*(1024+(v&1023))*2**(((v>>10)&31)-25):0
  }
  return {tex,heights}
}
if(typeof WorkerGlobalScope!=='undefined'&&self instanceof WorkerGlobalScope&&/morph\.mjs$/.test(location.pathname)){
  self.onmessage=({data})=>{
    const {tex,heights}=bake(data)
    postMessage({id:data.id,tex,heights},[tex.buffer,heights.buffer])
  }
}
