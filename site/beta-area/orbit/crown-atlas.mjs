import binary from './crown-core.mjs'
import {coefficients,grid} from './crown-calibration.mjs'
export const directions=49, layers=4*directions, dimension=160, levels=6
// This is an asset bake on the vegetation worker. Copy only the geometry
// and the five material pages it needs into a private, short-lived heap.
export function bakeCrowns(data){
  const table=new Uint32Array(data,0,28)
  const length=112+48*(table[26]+table[27])+5*256**2*4
  const code=Uint8Array.from(atob(binary),c=>c.charCodeAt(0))
  const {memory,__heap_base,bake,bytes}=new WebAssembly.Instance(new WebAssembly.Module(code)).exports
  const first=Number(__heap_base),output=first+length,end=output+bytes()
  memory.grow(Math.ceil((end-memory.buffer.byteLength)/65536))
  new Uint8Array(memory.buffer,first,length).set(new Uint8Array(data,0,length))
  bake(first,output)
  return memory.buffer.slice(output,end)
}
// Cutout pages are already premultiplied. Change their alpha and colour
// together and never feed a corrected mip back into the next box filter.
export function matchCoverage(pixels,target){
  const bins=new Uint32Array(256)
  for(let i=3;i<pixels.length;i+=4)bins[pixels[i]]++
  if(target===undefined){
    let count=0
    for(let i=82;i<256;i++)count+=bins[i]
    return 4*count/pixels.length
  }
  if(!target||target===1)return
  let t=255,count=0
  for(;t>1;t--)if((count+=bins[t])>=Math.round(target*pixels.length/4))break
  const factor=Math.max(.56,Math.min(1.85,81.6/t))
  for(let i=3;i<pixels.length;i+=4){
    const a=pixels[i]
    if(a===255||!a)continue
    const alpha=Math.min(255,Math.round(a*factor))
    for(let c=i-3;c<i;c++)pixels[c]=Math.round(pixels[c]*alpha/a)
    pixels[i]=alpha
  }
}
export function uploadCrowns(device,data,resources,neutral=false){
  const usage=GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST
  const pages=['Crown pigment and coverage','Crown depth and normals'].map(label=>
    device.createTexture({label,size:[dimension,dimension,layers],format:'rgba8unorm',mipLevelCount:levels,usage}))
  let offset=0
  for(let mipLevel=0;mipLevel<levels;mipLevel++){
    const n=dimension>>mipLevel
    for(const texture of pages){
      const size=n*n*4*layers
      device.queue.writeTexture({texture,mipLevel},new Uint8Array(data,offset,size),
        {bytesPerRow:n*4,rowsPerImage:n},[n,n,layers])
      offset+=size
    }
  }
  if(offset!==data.byteLength)throw Error('Incorrect crown atlas dimensions')
  resources[54]=pages[0].createView({dimension:'2d-array'})
  resources[27]=pages[1].createView({dimension:'2d-array'})
  const [yaw,sun,view,range]=grid
  const size=[yaw,sun,view*range*4]
  const lut=device.createTexture({label:'Crown response',size,dimension:'3d',format:'rgba8unorm',usage})
  const bytes=neutral?new Uint8Array(coefficients.length).fill(128):coefficients
  device.queue.writeTexture({texture:lut},bytes,{bytesPerRow:4*yaw,rowsPerImage:sun},size)
  resources[55]=lut.createView()
}
