// Index-only LOD packs share the original vertices. The first index range
// stays untouched for picking, exact silhouettes and close inspection.
export function meshLevels(api,draws,base,pack){
 const n=new DataView(pack).getUint32(0,true)
 const meta=JSON.parse(new TextDecoder().decode(new Uint8Array(pack,4,n)))
 const offset=4+Math.ceil(n/4)*4
 if(meta.version!==1||meta.base*4!==base.byteLength||meta.levels.length!==draws.length)
   throw Error('Mesh LOD pack does not match the scene')
 let extra=new Uint8Array(pack,offset)
 const size=base.byteLength+extra.byteLength
 for(const levels of meta.levels)for(const range of levels){
   if(range&&(range[0]<meta.base||range[1]%3||range[1]<=0||(range[0]+range[1])*4>size))
     throw Error('Invalid LOD index range')
 }
 const previous=new Int8Array(draws.length).fill(-1)
 function upload(device){
   const buffer=device.createBuffer({size,usage:GPUBufferUsage.INDEX|GPUBufferUsage.COPY_DST})
   device.queue.writeBuffer(buffer,0,base)
   device.queue.writeBuffer(buffer,base.byteLength,extra)
   extra=base=pack=null
   return buffer
 }
 function level(i,depth,radius,focal,tier){
   const ranges=meta.levels[i]
   if(!ranges.length)return 0
   return previous[i]=api.meshLevel(focal,depth,radius,ranges[0]?.[2]??-1,ranges[1]?.[2]??-1,ranges[2]?.[2]??-1,tier,previous[i])
 }
 // Shadow choice is independent of the viewer, so cached directional maps
 // don't become stale and shadows never pop as the viewer walks.
 function shadow(i,texel){
   const ranges=meta.levels[i]
   for(let j=ranges.length-1;j>=0;j--)if(ranges[j]&&ranges[j][2]<=texel*1.5)return j+1
   return 0
 }
 return {upload,level,shadow,reset:()=>previous.fill(-1),range:(i,l)=>meta.levels[i][l-1]}
}
