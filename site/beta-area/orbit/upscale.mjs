import {renderView} from './render-views.mjs'
import {continuous} from './temporal.mjs'

export function renderSize(width,height,s,capture){
  const scale=s.superResolution&&!capture?Math.min(.8,s.sceneScale??1):1
  return [Math.max(1,Math.round(width*scale)),Math.max(1,Math.round(height*scale))]
}

export function acceptsHistory(last,current){
  if(!continuous(last,current))return false
  const p=last.frame,q=current.frame
  return q[11]>p[11]&&q[11]-p[11]<.15&&
    [34,35,58,59,60,61,62,63,67].every(i=>p[i]===q[i])&&
    Math.abs(q[51]-p[51])<.08&&last.cloudPath===current.cloudPath
}

export async function makeUpscaler(device,module,format,camera){
  const pipeline=await device.createRenderPipelineAsync({
    label:'Flight temporal reconstruction',layout:'auto',
    vertex:{module,entryPoint:'sensor'},
    fragment:{module,entryPoint:'reconstruct',targets:[{format},{format:'rgba16float'}]}
  })
  const previous=new Float32Array(320/4)
  const prior=device.createBuffer({size:320,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST})
  let source,depth,history=[],views=[],sets=[],last,slot=0
  function reset(){
    source?.destroy()
    for(const t of history)t.destroy()
    source=depth=last=null;slot=0;history=[];views=[];sets=[]
  }
  function prepare(target,z){
    if(z.width===target.width&&z.height===target.height){
      if(source)reset()
      return target
    }
    if(depth!==z||history[0]?.width!==target.width||history[0]?.height!==target.height){
      reset()
      depth=z
      const usage=GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.TEXTURE_BINDING
      source=device.createTexture({size:[z.width,z.height],format,usage})
      history=[0,1].map(()=>device.createTexture({size:[target.width,target.height],format:'rgba16float',usage}))
      views=history.map(t=>t.createView())
      sets=history.map((_,i)=>device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:[
        {binding:0,resource:{buffer:camera}},{binding:8,resource:renderView(z)},
        {binding:9,resource:renderView(source)},{binding:24,resource:{buffer:prior}},
        {binding:25,resource:views[1-i]}
      ]}))
    }
    return source
  }
  function draw(enc,target,frame,s){
    if(!source)return
    const current={frame,lon:s.lon,lat:s.lat,cloudPath:s.cloudPath}
    const valid=acceptsHistory(last,current)
    previous.set((valid?last:current).frame)
    previous[67]=+valid
    device.queue.writeBuffer(prior,0,previous)
    const pass=enc.beginRenderPass({label:'Temporal upscale',colorAttachments:[target.createView(),views[slot]].map(view=>({
      view,loadOp:'clear',storeOp:'store',clearValue:[0,0,0,0]}))})
    pass.setPipeline(pipeline);pass.setBindGroup(0,sets[slot]);pass.draw(3);pass.end()
    slot=1-slot;last=current
  }
  return {prepare,draw}
}
