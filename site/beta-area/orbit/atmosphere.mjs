import {assetFetch as fetch} from './encrypted-assets.mjs'
import {renderView} from './render-views.mjs'
// The cloud filter shares the four taps used for upsampling.
// The scene and the flight instruments never go through the spatial filter.
import {makeCloudHistory} from './cloud-history.mjs'
export const hdr='rgba16float'
async function jitterTile(device){
  const url=new URL('cloud-jitter.bin',import.meta.url)
  const data=url.protocol==='file:'&&typeof process!=='undefined'
    ?new Uint8Array(await (await import('node:fs/promises')).readFile(url))
    :new Uint8Array(await (await fetch(url)).arrayBuffer())
  if(data.length!==128*128)throw Error('Invalid cloud dither tile')
  const texture=device.createTexture({size:[128,128],format:'r8unorm',
    usage:GPUTextureUsage.COPY_DST|GPUTextureUsage.TEXTURE_BINDING})
  device.queue.writeTexture({texture},data,{bytesPerRow:128},[128,128])
  return texture.createView()
}
export async function atmosphere(device,module,globals,format,ridgeView,planet){
  const sampler=device.createSampler({minFilter:'linear',magFilter:'linear'})
  const passes=await Promise.all(['integrate','softenCloud','bright','spread','finish'].map((entryPoint,i)=>
    device.createRenderPipelineAsync({
      label:'Nerea • '+entryPoint,layout:'auto',
      vertex:{module,entryPoint:'sensor'},
      fragment:{module,entryPoint,targets:[{format:i===4?format:hdr}]}
    })))
  const globe=device.createBindGroup({layout:passes[4].getBindGroupLayout(1),entries:planet.entries})
  const coverage=device.createBindGroup({layout:passes[0].getBindGroupLayout(1),
    entries:planet.entries.filter(({binding})=>[0,1,3,4].includes(binding))})
  const meter=await device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'meterScene'}})
  // Exposure data plus filtered upper and lower scene colors.
  const reading={buffer:device.createBuffer({size:48,usage:GPUBufferUsage.STORAGE})}
  let clouds,variants,neutralReady=false,bloomCleared=false
  const ranks=await jitterTile(device)
  const inputs=[[0,1,3,4,7,8,16,17],[0,8,10],[0,8,9,10,13],[11,13],[0,1,3,4,7,8,9,10,11,12,13,16,17,29,35]]
  let levels=[],views=[],zBuffer,table
  function resize(w,h,z){
    if(z===zBuffer)return
    zBuffer=z
    neutralReady=false;bloomCleared=false
    for(const level of levels)level.destroy()
    const divisor=w*h>2600000?3:2
    levels=[1,divisor,divisor,4,12].map(q=>device.createTexture({size:[Math.ceil(w/q),Math.ceil(h/q)],format:hdr,
      usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.TEXTURE_BINDING}))
    views=levels.map(renderView)
    const [scene,rawAir,air,tight,wide]=views
    table=[...globals,renderView(z),scene,air,tight,wide,sampler,null,null,ranks,ridgeView]
    table[28]=table[29]=reading
    table[35]=scene
    // Spatial filtering and temporal resolve are mutually exclusive. In temporal
    // mode alternate the two equal-sized HDR targets, keeping metadata in step.
    clouds=[air,rawAir]
    variants=[bindings(air)]
  }
  function bindings(cloud){
    const resources=table.slice()
    resources[10]=cloud
    const metering=device.createBindGroup({layout:meter.getBindGroupLayout(0),
      entries:[0,8,9,10,13,28].map(binding=>({binding,resource:resources[binding]}))})
    const sets=passes.map((pass,i)=>device.createBindGroup({layout:pass.getBindGroupLayout(0),
      entries:inputs[i].map(binding=>({binding,resource:i===1&&binding===10?clouds[1]:resources[binding]}))}))
    return {resources,metering,sets,resolved:new WeakMap()}
  }
  let temporal,started=false
  function finish(encoder,target,history,useMeter,frame,s,offscreen=false){
    // Use the rounded uniform altitude for the same boundaries as WGSL.
    const altitude=frame?.[15]??s?.agl??0
    const off=s?.clouds===false||s?.clouds===0
    const neutral=altitude>=190000||(off&&(altitude>=74||frame?.[34]<=0))
    const direct=!neutral&&(off||altitude>=38000)
    const want=s?.temporalClouds&&s.clouds&&altitude<38000
    if(want&&!started){
      started=true
      makeCloudHistory(device,module,globals[0],planet).then(value=>{temporal=value})
        .catch(error=>console.warn('Using spatial clouds',error))
    }
    const active=want&&temporal
    let slot=direct?1:0
    if(active)slot=temporal.draw(encoder,zBuffer,table,clouds,{frame,lon:s.lon,lat:s.lat})
    else temporal?.reset()
    if(s)s.cloudPath=active?'temporal':neutral?'clear':direct?'direct':'spatial'
    // Keep the original lattice for bloom depth rejection. Clear once
    // per transition or resize, never sample an old temporal frame.
    if(neutral&&!neutralReady){
      encoder.beginRenderPass({label:'Clear atmosphere',colorAttachments:[{
        view:clouds[0],loadOp:'clear',storeOp:'store',clearValue:[0,0,0,1]}]}).end()
    }
    neutralReady=neutral

    variants[slot]??=bindings(clouds[slot])
    const {resources,metering,sets,resolved}=variants[slot]
    let activeSets=sets
    if(history){
      if(!resolved.has(history)){
        const view=renderView(history)
        resolved.set(history,sets.map((original,i)=>!inputs[i].includes(9)?original:
          device.createBindGroup({layout:passes[i].getBindGroupLayout(0),
            entries:inputs[i].map(binding=>({binding,resource:binding===9?view:resources[binding]}))})))
      }
      activeSets=resolved.get(history)
    }
    const skipBloom=s?.cinematic&&s.bloom===false
    if(skipBloom&&!bloomCleared){
      for(const view of [views[3],views[4]])encoder.beginRenderPass({label:'Reset bloom',colorAttachments:[
        {view,loadOp:'clear',storeOp:'store',clearValue:[0,0,0,0]}]}).end()
    }
    bloomCleared=skipBloom
    for(let i=(active||neutral)?2:0;i<passes.length;i++){
      if(skipBloom&&(i===2||i===3))continue
      if(direct&&i===1)continue
      if(i===4&&useMeter){
        const compute=encoder.beginComputePass({label:'Exposure'})
        compute.setPipeline(meter)
        compute.setBindGroup(0,metering)
        compute.dispatchWorkgroups(1)
        compute.end()
      }
      const pass=encoder.beginRenderPass({label:['Clouds + mist','Cloud filter','Bloom','Bloom','Composite'][i],colorAttachments:[{view:views[i+1]??(offscreen?renderView(target):target.createView()),
        loadOp:'clear',storeOp:'store',clearValue:[0,0,0,1]}]})
      pass.setPipeline(passes[i])
      pass.setBindGroup(0,activeSets[i])
      if(i===0)pass.setBindGroup(1,coverage)
      if(i===4)pass.setBindGroup(1,globe)
      pass.draw(3)
      pass.end()
    }
    return (neutral?3:direct?4:5)-(skipBloom?2:0)
  }
  return {resize,finish,get scene(){return levels[0]}}
}
