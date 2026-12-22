import {assetFetch as fetch} from './encrypted-assets.mjs'
// The same prefiltered spectrum feeds vertex displacement, surface shading
// and the software rasterizer. The ten levels are stored largest first.
export async function loadSea(earth,device){
  const url=new URL('spectrum.bin',import.meta.url)
  const data=url.protocol==='file:'&&typeof process!=='undefined'
    ?new Uint8Array(await (await import('node:fs/promises')).readFile(url))
    :new Uint8Array(await (await fetch(url)).arrayBuffer())
  if(data.length!==1398100)throw Error('Invalid sea spectrum')
  if(!device){
    new Uint8Array(earth.memory.buffer,earth.seaPtr(),data.length).set(data)
    return
  }
  const sea=device.createTexture({size:[512,512],format:'rgba8unorm',mipLevelCount:10,
    usage:GPUTextureUsage.COPY_DST|GPUTextureUsage.TEXTURE_BINDING})
  let offset=0
  for(let m=0;m<10;m++){
    const n=512>>m
    device.queue.writeTexture({texture:sea,mipLevel:m},data,{offset,bytesPerRow:4*n,rowsPerImage:n},[n,n])
    offset+=n*n*4
  }
  return sea.createView()
}
