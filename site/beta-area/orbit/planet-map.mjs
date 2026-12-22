import {assetFetch as fetch} from './encrypted-assets.mjs'
import {pack} from './profiles.mjs'
import {lattice} from './rock-relief.mjs'

// Single resident map for the active solid world, including Selene when
// viewed from Nerea. Colour and relief occupy RGB and A respectively.
// Generate on selection/profile edit, never on a camera or lighting update.
export async function makePlanetMap(device,source,width,formations,downsample,sampler){
  const n=Math.min(width,6144),mips=Math.max(1,Math.min(10,Math.floor(Math.log2(n/2))))
  const grid=device.createBuffer({label:'Regional heights and sediment',size:512*257*8,
    usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST})
  const map=device.createTexture({label:'Planetary albedo + relief',size:[n,n/2],mipLevelCount:mips,
    format:'rgba8unorm',usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.STORAGE_BINDING|GPUTextureUsage.RENDER_ATTACHMENT})
  const seed=device.createTexture({label:'Spherical geology noise',size:[64,64,64],dimension:'3d',format:'r8unorm',
    usage:GPUTextureUsage.COPY_DST|GPUTextureUsage.TEXTURE_BINDING})
  device.queue.writeTexture({texture:seed},lattice,{bytesPerRow:64,rowsPerImage:64},[64,64,64])
  const profile=device.createBuffer({size:576,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST})
  const wrap=device.createSampler({addressModeU:'repeat',addressModeV:'repeat',addressModeW:'repeat',
    minFilter:'linear',magFilter:'linear',mipmapFilter:'linear'})
  const bakeSource=await (await fetch(new URL('planet-map.wgsl',import.meta.url))).text()
  const module=device.createShaderModule({label:'Spherical geology bake',code:source+'\n'+bakeSource})
  const errors=(await module.getCompilationInfo()).messages.filter(m=>m.type==='error')
  if(errors.length)throw Error(errors.map(e=>e.lineNum+' '+e.message).join('\n'))
  const pipeline=await device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'bakeGlobe'}})
  const mip=i=>map.createView({baseMipLevel:i,mipLevelCount:1})
  const resource={buffer:grid}
  const group=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:[
    {binding:0,resource:{buffer:profile}},{binding:6,resource:formations.createView({dimension:'2d-array'})},
    {binding:17,resource},{binding:18,resource:wrap},{binding:19,resource:seed.createView()},{binding:20,resource:mip(0)}]})
  const levels=Array.from({length:mips-1},(_,i)=>({view:mip(i+1),bind:device.createBindGroup({
    layout:downsample.getBindGroupLayout(0),entries:[{binding:0,resource:mip(i)},{binding:1,resource:sampler}]})}))
  function generate(body,field){
    device.queue.writeBuffer(grid,0,field.tex)
    const p=new Float32Array(144)
    pack(p,body,body)
    p[23]=body.radius;p[56]=body.i+1;p[63]=body.kelvin
    device.queue.writeBuffer(profile,0,p)
    const encoder=device.createCommandEncoder()
    const pass=encoder.beginComputePass({label:'Bake '+body.name})
    pass.setPipeline(pipeline);pass.setBindGroup(0,group)
    pass.dispatchWorkgroups(Math.ceil(n/8),Math.ceil(n/16))
    pass.end()
    for(const {view,bind} of levels){
      const step=encoder.beginRenderPass({colorAttachments:[{view,loadOp:'clear',storeOp:'store',clearValue:[0,0,0,0]}]})
      step.setPipeline(downsample);step.setBindGroup(0,bind);step.draw(3);step.end()
    }
    device.queue.submit([encoder.finish()])
  }
  return {generate,entries:[{binding:7,resource:map.createView()},{binding:17,resource},{binding:18,resource:wrap}]}
}
