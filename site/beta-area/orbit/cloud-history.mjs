import {continuous} from './temporal.mjs'

// A fixed lattice avoids fractional pixel cycling at grazing angles.
export function cloudGrid(w,h){
  const divisor=w*h>2600000?3:2
  const full=[Math.ceil(w/divisor),Math.ceil(h/divisor)]
  return {full,low:full.map(n=>Math.ceil(n*4/5))}
}
export function reuseClouds(last,current){
  if(!continuous(last,current))return false
  const p=last.frame,q=current.frame
  return q[11]>p[11]&&q[11]-p[11]<=.2&&Math.abs(q[34]-p[34])<.01&&
    Math.hypot(q[52]-p[52],q[54]-p[54])<5&&p[67]===q[67]&&p[66]===q[66]&&p[59]===q[59]&&
    Math.abs(q[51]-p[51])<.08
}

export async function makeCloudHistory(device,module,camera,planet){
  const pipeline=entryPoint=>device.createRenderPipelineAsync({
    label:'Nerea • '+entryPoint,layout:'auto',vertex:{module,entryPoint:'sensor'},
    fragment:{module,entryPoint,targets:[{format:'rgba16float'},{format:'rg16float'}]}
  })
  const [trace,resolve]=await Promise.all([pipeline('cloudTrace'),pipeline('cloudResolve')])
  const coverage=[trace,resolve].map(pass=>device.createBindGroup({layout:pass.getBindGroupLayout(1),
    entries:planet.entries.filter(({binding})=>[0,1,3,4].includes(binding))}))
  const previous=new Float32Array(320/4)
  const prior=device.createBuffer({size:320,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST})
  const U=GPUTextureUsage
  let textures=[],last,depth,traceSet,sets,raw,meta,slot=0
  function reset(){
    if(!textures.length)return
    for(const t of textures)t.destroy()
    textures=[];depth=last=null;slot=0
  }
  function allocate(z,table,air){
    reset()
    depth=z
    const {full,low}=cloudGrid(z.width,z.height)
    function texture(size,format){
      const t=device.createTexture({size,format,usage:U.RENDER_ATTACHMENT|U.TEXTURE_BINDING})
      textures.push(t)
      return t
    }
    raw=[texture(low,'rgba16float'),texture(low,'rg16float')].map(t=>t.createView())
    meta=[0,1].map(()=>texture(full,'rg16float').createView())
    const group=(pass,bindings,overrides)=>device.createBindGroup({layout:pass.getBindGroupLayout(0),
      entries:bindings.map(binding=>({binding,resource:overrides[binding]??table[binding]}))})
    traceSet=group(trace,[0,1,3,4,7,8,16,17],{})
    sets=meta.map((_,i)=>group(resolve,[0,1,3,4,7,8,10,16,17,24,30,31,32],{
      0:camera,10:raw[0],24:{buffer:prior},30:raw[1],31:air[1-i],32:meta[1-i]
    }))
  }
  function draw(encoder,z,table,air,current){
    if(depth!==z)allocate(z,table,air)
    const valid=reuseClouds(last,current)
    previous.set((valid?last:current).frame)
    previous[67]=valid?1:0
    device.queue.writeBuffer(prior,0,previous)
    function render(pipeline,group,views){
      const pass=encoder.beginRenderPass({label:pipeline===trace?'Clouds + mist':'Cloud resolve',colorAttachments:views.map(view=>({
        view,loadOp:'clear',storeOp:'store',clearValue:[0,0,0,0]}))})
      pass.setPipeline(pipeline);pass.setBindGroup(0,group)
      pass.setBindGroup(1,coverage[pipeline===trace?0:1])
      pass.draw(3);pass.end()
    }
    render(trace,traceSet,raw)
    const output=slot
    render(resolve,sets[slot],[air[slot],meta[slot]])
    slot=1-slot;last=current
    return output
  }
  return {draw,reset}
}
