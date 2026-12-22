import {assetFetch as fetch} from './encrypted-assets.mjs'
// Each material contains two RGBA planes per mip, largest level first.
async function surfaceData(file,size,layers=2){
  const url=new URL(file,import.meta.url)
  const response=url.protocol==='file:'&&typeof process!=='undefined'
    ?new Response(await (await import('node:fs/promises')).readFile(url))
    :await fetch(url)
  const data=await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
  if(data.byteLength!==4*layers*(4*size**2-1)/3)throw Error('Incomplete mip chain for '+file)
  return data
}
export const groundData=()=>surfaceData('ground.bin',1024)
export const stoneData=()=>surfaceData('stone.bin',512)
function upload(device,size,data,scree=null){
  const map=device.createTexture({size:[size,size,scree?3:2],format:'rgba8unorm',mipLevelCount:1+Math.log2(size),
    usage:GPUTextureUsage.COPY_DST|GPUTextureUsage.TEXTURE_BINDING})
  for(let n=size,offset=0,mipLevel=0;n>=1;n>>=1,mipLevel++){
    device.queue.writeTexture({texture:map,mipLevel},data,{offset,bytesPerRow:4*n,rowsPerImage:n},[n,n,2])
    if(scree)device.queue.writeTexture({texture:map,mipLevel,origin:[0,0,2]},scree,
      {offset:offset/2,bytesPerRow:4*n,rowsPerImage:n},[n,n,1])
    offset+=8*n*n
  }
  return map.createView({dimension:'2d-array'})
}
// Both planetary renderers share the same GPU views on a device.
const surfaces=new WeakMap()
function cached(device,name,build){
  if(!surfaces.has(device))surfaces.set(device,{})
  const maps=surfaces.get(device)
  return maps[name]??=build().catch(e=>{delete maps[name];throw e})
}
export function loadGround(device){
  return cached(device,'ground',async()=>upload(device,1024,await groundData()))
}
export async function loadStone(earth,device){
  if(device){
    return cached(device,'stone',async()=>{
      const [stone,scree]=await Promise.all([stoneData(),surfaceData('scree.bin',512,1)])
      return upload(device,512,stone,scree)
    })
  }
  const data=await stoneData()
  new Uint8Array(earth.memory.buffer,earth.stonePtr(),data.byteLength).set(new Uint8Array(data))
}
