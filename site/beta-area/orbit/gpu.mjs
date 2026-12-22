import {assetFetch as fetch} from './encrypted-assets.mjs'
import {lunarAir} from './lunar-air.mjs'
import {makePlanetMap} from './planet-map.mjs'
import {makeRocky} from './rocky.mjs'
import {impactRelief} from './impact-relief.mjs'
import {field,prepare} from './profiles.mjs'
import {cameraData,satellite} from './bodies.mjs'
// The same pipeline draws the interactive view and the full-resolution stills.
export async function makeRenderer(device, format, images, shaderSource) {
  device.pushErrorScope('validation')
  const shader=device.createShaderModule({code:shaderSource,label:'Nerea • ocean, lithosphere and air'})
  const result=await shader.getCompilationInfo()
  const errors=result.messages.filter(m=>m.type==='error')
  if(errors.length) throw Error(errors.map(e=>e.lineNum+' '+e.message).join('\n'))
  const pipeline=await device.createRenderPipelineAsync({
    label:'Orbital view',layout:'auto',
    vertex:{module:shader,entryPoint:'vertex'},
    fragment:{module:shader,entryPoint:'fragment',targets:[{format}]}
  })
  const sampler=device.createSampler({addressModeU:'repeat',addressModeV:'clamp-to-edge',
    magFilter:'linear', minFilter:'linear', mipmapFilter:'linear'})
  const downsample=device.createShaderModule({code:`
    @group(0) @binding(0) var source: texture_2d<f32>;
    @group(0) @binding(1) var linearSampler: sampler;
    @vertex fn vs(@builtin(vertex_index) i:u32) -> @builtin(position) vec4f {
      return vec4f(array(vec2f(-1,-1),vec2f(3,-1),vec2f(-1,3))[i],0,1);
    }
    @fragment fn fs(@builtin(position) p:vec4f) -> @location(0) vec4f {
      let st=p.xy*2./vec2f(textureDimensions(source,0));
      return textureSampleLevel(source,linearSampler,st,0.);
    }`})
  const mipPipeline=device.createRenderPipeline({layout:'auto',vertex:{module:downsample,entryPoint:'vs'},
    fragment:{module:downsample,entryPoint:'fs',targets:[{format:'rgba8unorm'}]}})
  // The offline DEM bake is shared by orbit and the flight surface.
  // Never block the original renderer if an optional asset is unavailable.
  let atlas
  try{
    const response=await fetch(new URL('formations.jpg',import.meta.url))
    if(!response.ok)throw Error('Missing formation atlas')
    const bitmap=await createImageBitmap(await response.blob(),{colorSpaceConversion:'none'})
    const canvas=new OffscreenCanvas(bitmap.width,bitmap.height)
    const ctx=canvas.getContext("2d")
    ctx.drawImage(bitmap,0,0)
    atlas=ctx.getImageData(0,0,bitmap.width,bitmap.height)
    bitmap.close()
    // Reuse the unused alpha channel and its mip chain. No extra GPU binding.
    try{
      const mineral=await createImageBitmap(await (await fetch(new URL('mineral.jpg',import.meta.url))).blob())
      ctx.drawImage(mineral,0,0,canvas.width,canvas.height)
      mineral.close()
      const lum=ctx.getImageData(0,0,canvas.width,canvas.height).data
      for(let i=0;i<lum.length;i+=4)atlas.data[i+3]=lum[i]
    }catch{
      for(let i=3;i<atlas.data.length;i+=4)atlas.data[i]=128
    }
  }catch(error){
    console.warn('Geological formations unavailable',error)
    atlas={data:new Uint8Array([128,128,128,255]),width:1,height:1}
  }
  const textures=[...images,atlas].map(({width,height,data,bitmap},index)=>{
    const mipLevelCount=index===3||width===1?1:7
    const tex=device.createTexture({label:['Albedo','Elevation, land, light','Cloud deck','Stars','Eroded mountain relief'][index],
      size:[width,height,index===4?2:1],format:'rgba8unorm',mipLevelCount,usage:GPUTextureUsage.TEXTURE_BINDING |
      GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT})
    if(data) device.queue.writeTexture({texture:tex},data,{bytesPerRow:4*width},[width,height])
    else device.queue.copyExternalImageToTexture({source:bitmap},{texture:tex},[width,height])
    bitmap?.close()
    const command=device.createCommandEncoder()
    if(index===4)device.queue.writeTexture({texture:tex,origin:[0,0,1]},impactRelief(width,height),{bytesPerRow:4*width},[width,height])
    for(let layer=0;layer<(index===4?2:1);layer++)for(let i=1;i<mipLevelCount;i++) {
      const group=device.createBindGroup({layout:mipPipeline.getBindGroupLayout(0),entries:[
        {binding:0,resource:tex.createView({dimension:'2d',baseArrayLayer:layer,arrayLayerCount:1,baseMipLevel:i-1,mipLevelCount:1})},{binding:1,resource:sampler}]})
      const pass=command.beginRenderPass({colorAttachments:[{view:tex.createView({dimension:'2d',baseArrayLayer:layer,arrayLayerCount:1,baseMipLevel:i,mipLevelCount:1}),
        loadOp:'clear',storeOp:'store',clearValue:[0,0,0,1]}]})
      pass.setPipeline(mipPipeline)
      pass.setBindGroup(0,group)
      pass.draw(3)
      pass.end()
    }
    device.queue.submit([command.finish()])
    return tex
  })
  await prepare(satellite)
  const planetary=await makePlanetMap(device,shaderSource,images[0].width,textures[4],mipPipeline,sampler)
  let last
  function selectSurface(body=satellite){
    if(body.i===6)return
    const map=field(body)
    if(last===map)return
    planetary.generate(body,map)
    last=map
  }
  selectSurface()
  const camera=device.createBuffer({size:576,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST})
  const entries=[
    {binding:0,resource:{buffer:camera}},{binding:1,resource:sampler},
    ...textures.map((t,i)=>({binding:i+2,resource:t.createView(i===4?{dimension:'2d-array'}:{})})),...planetary.entries,{binding:21,resource:lunarAir(device)}]
  const bind=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries})
  const terrain=await makeRocky(device,format,shaderSource,entries)
  const failure=await device.popErrorScope()
  if(failure) throw Error(failure.message)
  const draw=(target,params)=>{
    selectSurface(params.relative?.body)
    const data=cameraData(params.length===20?params:[...params,...Array(12).fill(0)],params.relative,params.replaySource)
    device.queue.writeBuffer(camera,0,data)
    const enc=device.createCommandEncoder()
    if(!terrain(enc,target,params.relative,data)){
      const pass=enc.beginRenderPass({colorAttachments:[{view:target.createView(),loadOp:'clear',
        storeOp:'store',clearValue:[0,0,0,1]}]})
      pass.setPipeline(pipeline)
      pass.setBindGroup(0,bind)
      pass.draw(3)
      pass.end()
    }
    device.queue.submit([enc.finish()])
  }
  // Both pipelines share GPU textures. The composite owns a separate
  // bind group because WebGPU infers layouts per entry point.
  draw.planet={entries,camera,selectSurface,shader:shaderSource.replaceAll('@group(0)','@group(1)')
    .replace(/\bcam\b/g,'orbitalCamera')}
  return draw
}

async function load(url){
  const r=await fetch(url)
  if(!r.ok)throw Error('Unable to load '+url)
  return r
}
export async function planetAssets(adapter){
  const small=innerWidth<740 || navigator.deviceMemory<=4 || adapter.limits.maxTextureDimension2D<6144
  const [images,code]=await Promise.all([
    Promise.all(['color','relief','weather','stars'].map(async name=>{
      const response=await load((small&&name!=='stars'?'lite-':'')+name+'.jpg')
      const bitmap=await createImageBitmap(await response.blob(),{colorSpaceConversion:'none'})
      return {bitmap,width:bitmap.width,height:bitmap.height}
    })),load('nerea.wgsl').then(r=>r.text())])
  return [images,code]
}
