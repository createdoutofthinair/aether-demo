import {assetFetch as fetch} from './encrypted-assets.mjs'
import {terrainGrid} from './rock-grid.mjs'
import {makeRingMesh} from './terrain-rings.mjs'
import {loadStone,loadGround} from './soil.mjs'
import {profile} from './profiles.mjs'
import {bands,lattice,rockPhase,localRelief} from './rock-relief.mjs'
import {satellite,geo,frame,elevation} from './bodies.mjs'

// Adjacent corners in RGBA allow analytic derivatives from two loads.
// Fixed-point texture filtering would otherwise step on kilometre octaves.
function noiseView(device){
  const packed=new Uint8Array(4*lattice.length)
  for(let i=0;i<lattice.length;i++){
    const x=(i&~63)|((i+1)&63),dy=(i&4032)===4032?-4032:64
    packed[4*i]=lattice[i];packed[4*i+1]=lattice[x]
    packed[4*i+2]=lattice[i+dy];packed[4*i+3]=lattice[x+dy]
  }
  const map=device.createTexture({label:'Terrain lattice',size:[64,64,64],dimension:'3d',format:'rgba8unorm',
    usage:GPUTextureUsage.COPY_DST|GPUTextureUsage.TEXTURE_BINDING})
  device.queue.writeTexture({texture:map},packed,{bytesPerRow:256,rowsPerImage:64},[64,64,64])
  return map.createView()
}
const count=n=>6*(9216+6912*(n-1))
export async function makeRocky(device,format,shaderSource,entries){
  const index=device.createBuffer({size:count(17)*4,usage:GPUBufferUsage.INDEX|GPUBufferUsage.STORAGE})
  const [rings,ground,stone,extra]=await Promise.all([makeRingMesh(device,index),loadGround(device),loadStone(null,device),
    fetch(new URL('rocky.wgsl',import.meta.url)).then(r=>r.text())])
  const grid=terrainGrid()
  const module=device.createShaderModule({label:'Planetary terrain',code:shaderSource+'\n'+extra})
  const errors=(await module.getCompilationInfo()).messages.filter(m=>m.type==='error')
  if(errors.length)throw Error(errors.map(e=>e.lineNum+' '+e.message).join('\n'))
  const pipeline=await device.createRenderPipelineAsync({
    label:'Rocky world clipmap',layout:'auto',
    vertex:{module,entryPoint:'rockVertex'},
    fragment:{module,entryPoint:'rockPixel',targets:[{format}]},
    depthStencil:{format:'depth32float',depthWriteEnabled:true,depthCompare:'greater'}
  })
  const uniforms=device.createBuffer({size:35*16,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST})
  const wrap=device.createSampler({addressModeU:'repeat',addressModeV:'repeat',minFilter:'linear',magFilter:'linear',
    mipmapFilter:'linear',maxAnisotropy:4})
  const stones=device.createBuffer({label:'Surface fragments',size:2304*64,usage:GPUBufferUsage.STORAGE})
  const shadows=device.createTexture({label:'Loose stone shadows',size:[1024,1024],format:'depth32float',
    usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.TEXTURE_BINDING}).createView()
  const resources=[...entries.slice(0,8).map(e=>e.resource),{buffer:uniforms},noiseView(device),ground,stone,wrap,
    {buffer:stones},{buffer:stones},shadows,device.createSampler({compare:'less-equal',minFilter:'linear',magFilter:'linear'})]
  for(const {binding,resource} of entries)resources[binding]=resource
  const groupFor=(pass,slots)=>device.createBindGroup({layout:pass.getBindGroupLayout(0),
    entries:slots.map(binding=>({binding,resource:resources[binding]}))})
  const group=groupFor(pipeline,[0,1,4,6,7,8,9,10,11,12,15,16,17,18])
  const [place,scatter,cast,background]=await Promise.all([
    device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'placeStones'}}),
    device.createRenderPipelineAsync({layout:'auto',vertex:{module,entryPoint:'stoneVertex'},
      fragment:{module,entryPoint:'stonePixel',targets:[{format}]},
      depthStencil:{format:'depth32float',depthWriteEnabled:true,depthCompare:'greater'}}),
    device.createRenderPipelineAsync({layout:'auto',vertex:{module,entryPoint:'stoneShadow'},
      depthStencil:{format:'depth32float',depthWriteEnabled:true,depthCompare:'less'}}),
    device.createRenderPipelineAsync({layout:'auto',vertex:{module,entryPoint:'vertex'},
      fragment:{module,entryPoint:'fragment',targets:[{format}]},
      depthStencil:{format:'depth32float',depthWriteEnabled:false,depthCompare:'equal'}})
  ])
  const placement=groupFor(place,[0,8,9,13,17])
  const pebbles=groupFor(scatter,[0,8,10,11,12,14])
  const casting=groupFor(cast,[0,14])
  const sky=groupFor(background,[0,1,2,3,4,5,6,7,17,18,21])
  let depth
  const u=new Float32Array(35*4)
  return function terrain(enc,target,relative,data){
    if(!relative||data[27]>48000||relative.body?.i===6)return
    const body=relative.body??satellite,p=profile(body)
    const [east,,n]=frame(...geo(relative))
    const floor=elevation(n,body),agl=Math.max(0,data[27]-floor)
    u.set(n);u[3]=body.radius;u[7]=data[27];u[11]=agl
    const plan=grid(body,n,east,agl,data[84],u)
    rings.prepare(plan)
    rings.run(enc)
    u.set([...n.map(x=>(x*body.radius)%4096),floor],12)
    u.set(rockPhase(n,body,p),16)
    u.set(bands(body,p).map(b=>b.amplitude),60)
    u[71]=floor-localRelief(n,body,p)
    device.queue.writeBuffer(uniforms,0,u)
    const details=agl<384&&data[90]>.5
    if(details){
      const compute=enc.beginComputePass({label:'Place surface fragments'})
      compute.setPipeline(place);compute.setBindGroup(0,placement);compute.dispatchWorkgroups(36);compute.end()
    }
    const shade=enc.beginRenderPass({label:'Stone shadows',colorAttachments:[],
      depthStencilAttachment:{view:shadows,depthLoadOp:'clear',depthClearValue:1,depthStoreOp:'store'}})
    if(details&&data[87]>.5){
      shade.setPipeline(cast);shade.setBindGroup(0,casting);shade.draw(126,1728)
    }
    shade.end()
    if(depth?.width!==target.width||depth?.height!==target.height){
      depth?.destroy()
      depth=device.createTexture({label:'Rocky world depth',size:[target.width,target.height],format:'depth32float',usage:GPUTextureUsage.RENDER_ATTACHMENT})
    }
    const pass=enc.beginRenderPass({label:'Planetary terrain',colorAttachments:[{view:target.createView(),loadOp:'clear',clearValue:[0,0,0,1],storeOp:'store'}],
      depthStencilAttachment:{view:depth.createView(),depthLoadOp:'clear',depthClearValue:0,depthStoreOp:'discard'}})
    pass.setPipeline(pipeline);pass.setBindGroup(0,group);pass.setIndexBuffer(index,'uint32')
    pass.drawIndexed(plan.indices)
    if(details){pass.setPipeline(scatter);pass.setBindGroup(0,pebbles);pass.draw(126,2304)}
    // The orbital shader only fills pixels that passed the reversed-Z test.
    pass.setPipeline(background);pass.setBindGroup(0,sky);pass.draw(3)
    pass.end()
    return true
  }
}
